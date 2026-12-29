import type { Size } from '@xpen/vector/types'
import { rotate, type Vec3 } from '../mesh3d'
import { geodesicMesh } from './geodesic'
import { packBlobs, roughFit, type PackOptions } from './pack'
import { random } from '../random'

/** The points of each skin: a geodesic mesh, so they are about evenly spread. */
export const SKIN = geodesicMesh(5)
const N = SKIN.vertices.length
/** The numbers per skin in the lists of points. */
const SIZE = N * 3

/** A soft body at rest, in mm (x and y in the frame, y down; z toward the viewer). */
export interface Body {
    center: Vec3
    /** The radius of the sphere it is without contact. */
    radius: number
    /** The turn from the frame of `SKIN` to the page, as the pages axes of the three skin axes (3 columns). */
    turn: Float64Array
    /** Per point of `SKIN`: how far it is moved from its place on that sphere. */
    shift: Float64Array
}

export interface Pile {
    bodies: Body[]
    /** The mean radius. */
    unit: number
    /** The mean height of the empty space above the pile. */
    empty: number
}

/** Time is in units where a blob falls half a mean radius in the first unit. */
const DT = 0.04
const STEPS = 420
/** Enough to see how high a pile gets, not to draw it. */
const QUICK_STEPS = 260
/** The skins start small, clear of each other, and are blown up in the first part of the steps. */
const BLOW_UP = 0.35
const START_SIZE = 0.3
/** In the last part of the steps, air and contacts are worked out several times per step, for an exact end result. */
const EXACT_FROM = 0.6 * STEPS
const EXACT_PASSES = 3
/** Points this close to another skin (in mean radii) are tested for contact, until one of them can have moved that far. */
const CLOSE = 0.25
/** The part of that distance that is left for the moves within a step. */
const SPARE = 0.1
const DRAG = 1.2
/** Piles of more layers than this weigh no more on the lowest blobs. */
const MOST_LAYERS = 5
const FRICTION = 0.3

/** The neighbours of each point, 6 slots each; where a point has only 5, the last slot is the point itself. */
const NEAR = Int32Array.from({ length: N * 6 }, (_, s) => Math.floor(s / 6))
{
    const used = new Uint8Array(N)
    for (const [a, b] of SKIN.edges) {
        NEAR[a * 6 + used[a]++] = b
        NEAR[b * 6 + used[b]++] = a
    }
}
/** The neighbours of each point in order around it, 6 slots each; where a point has only 5, the first one comes twice. */
const RING = new Int32Array(N * 6)
{
    const next = SKIN.vertices.map(() => new Map<number, number>())
    for (const [a, b, c] of SKIN.triangles) {
        next[a].set(b, c)
        next[b].set(c, a)
        next[c].set(a, b)
    }
    next.forEach((after, i) => {
        let j = NEAR[i * 6]
        for (let s = i * 6; s < i * 6 + 6; s++) {
            RING[s] = j
            j = after.get(j)!
        }
    })
}
const DIRECTIONS = Float64Array.from(SKIN.vertices.flat())

/** The volume of the skin mesh at radius 1. */
const UNIT_VOLUME = SKIN.triangles.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [SKIN.vertices[a], SKIN.vertices[b], SKIN.vertices[c]]
    return (
        sum +
        (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) /
            6
    )
}, 0)

/** The point of `SKIN` near a direction, by cell of a cube around the origin. */
const CELLS = 10
function cellOf(x: number, y: number, z: number): number {
    const ax = Math.abs(x)
    const ay = Math.abs(y)
    const az = Math.abs(z)
    let face = z > 0 ? 4 : 5
    let m = az
    let u = x
    let v = y
    if (ax >= ay && ax >= az) {
        face = x > 0 ? 0 : 1
        m = ax
        u = y
        v = z
    } else if (ay >= az) {
        face = y > 0 ? 2 : 3
        m = ay
        v = z
    }
    const scale = CELLS / 2 / Math.max(m, 1e-12)
    const i = Math.min(CELLS - 1, Math.floor(u * scale + CELLS / 2))
    const j = Math.min(CELLS - 1, Math.floor(v * scale + CELLS / 2))
    return (face * CELLS + i) * CELLS + j
}
const NEAREST = new Int32Array(6 * CELLS * CELLS)
for (let face = 0; face < 6; face++) {
    for (let i = 0; i < CELLS; i++) {
        for (let j = 0; j < CELLS; j++) {
            const u = (2 * (i + 0.5)) / CELLS - 1
            const v = (2 * (j + 0.5)) / CELLS - 1
            const s = face % 2 === 0 ? 1 : -1
            const d = face < 2 ? [s, u, v] : face < 4 ? [u, s, v] : [u, v, s]
            let best = 0
            let most = -Infinity
            SKIN.vertices.forEach((p, k) => {
                const c = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]
                if (c > most) {
                    most = c
                    best = k
                }
            })
            NEAREST[cellOf(d[0], d[1], d[2])] = best
        }
    }
}

/** A simulation of soft bodies: `run` moves it on to a step, and it can be read or copied at any time. */
interface Simulation {
    run(to: number, exactFrom?: number): void
    /** A copy of the state, for a second run from here. */
    save(): () => void
    pile(): Pile
}

/**
 * Simulates the blobs as soft bodies until they rest. Each one is a closed elastic skin filled with air:
 * - the body pulls back to a sphere, and the skin resists differences between neighbouring points, so dents are smooth,
 * - the air keeps the volume, so a skin pressed in at one side bulges at another,
 * - skins push each other away where they touch, with friction, and the page edges stop them,
 * - with `gravity` they have weight.
 * Position-based dynamics: each step moves the points, corrects the positions, and takes the speed from the result.
 */
export function pileBlobs(o: PackOptions, frame: Size, rand: () => number): Pile {
    const simulation = simulate(o, frame, rand)
    simulation.run(EXACT_FROM)
    simulation.run(STEPS)
    return simulation.pile()
}

/**
 * The simulation of `pileBlobs`. The loops over the points run many million times for one pile: they work on plain
 * numbers and typed arrays only, without small arrays, closures or `Math.hypot`, which are many times slower.
 */
function simulate(o: PackOptions, frame: Size, rand: () => number): Simulation {
    const { centers, radii, box, unit } = packBlobs(o, frame, rand)
    const n = centers.length
    // from here all lengths are in mean radii
    const rest = Float64Array.from(radii, (r) => r / unit)
    const gap = o.gap / unit
    const wall = [box[0] / unit, box[1] / unit, box[2] / unit]
    const x = new Float64Array(n * SIZE)
    const before = new Float64Array(n * SIZE)
    const normal = new Float64Array(n * SIZE)
    const shift = new Float64Array(n * SIZE)
    /** Per point of one skin: the part of its shift it gives up in this step. */
    const back = new Float64Array(N)
    const middle = new Float64Array(n * 3)
    const turn = new Float64Array(n * 9)
    /** The largest distance of a point from the middle. */
    const reach = new Float64Array(n)
    /** Per body: how far it moved as a whole so far (3 values), and how far its points moved from that at most. */
    const moved = new Float64Array(n * 4)
    /** Per body: how far its middle moved in the last step. */
    const lastMove = new Float64Array(n * 3)
    /** The pairs of bodies that can touch in this step, as a * n + b. */
    const pairs = new Int32Array(n * n)
    let pairCount = 0
    /** Per pair: the points of a that are close to b, each with the closest point of b. */
    const close: Int32Array[] = []
    const closeCount = new Int32Array(n * n)
    /** Per pair: how far each of these points was from the skin of b when it was listed. */
    const closeOut: Float64Array[] = []
    /** Per pair: how far these points can have moved since they were listed. */
    const drift = new Float64Array(n * n)
    /** Per pair: the difference of `moved` (the last value: the sum) when these points were listed. */
    const listed = new Float64Array(n * n * 4)

    for (let b = 0; b < n; b++) {
        for (let a = 0; a < 3; a++) middle[b * 3 + a] = centers[b][a] / unit
        const pose = { yaw: rand() * 360, pitch: rand() * 360, roll: rand() * 360, perspective: 0, scale: 1 }
        turn.set([...rotate([1, 0, 0], pose), ...rotate([0, 1, 0], pose), ...rotate([0, 0, 1], pose)], b * 9)
        for (let i = 0; i < N; i++) {
            for (let a = 0; a < 3; a++) {
                before[(b * N + i) * 3 + a] = x[(b * N + i) * 3 + a] =
                    middle[b * 3 + a] + START_SIZE * rest[b] * along(turn, b, i, a)
            }
        }
    }

    // per step: the part of its shift a point gives up, and the part of the difference to its neighbours' shifts
    const spring = 0.1 * 0.2 ** o.softness
    const stretch = 0.4
    // small blobs are light for their stiffness: without this the lowest ones of a deep pile are crushed
    const heavy = Math.min(1, MOST_LAYERS / (wall[1] / 2))
    const keep = 1 / (1 + DRAG * DT)
    let step = 0

    return {
        run(to, exactFrom = EXACT_FROM) {
            // no list of close points is valid any more: so a run gives the same result after `save` as without it
            listed.fill(-Infinity)
            for (; step < to; step++) {
                const size = Math.min(1, START_SIZE + ((1 - START_SIZE) * step) / (BLOW_UP * STEPS))
                // the weight grows with the size, so the small skins do not fall out of the pile
                const fall = o.gravity ? heavy * size ** 3 * DT * DT : 0
                for (let b = 0; b < n; b++) {
                    move(b, fall)
                    compare(b, size * rest[b])
                    relax(b, size * rest[b])
                    inflate(b, (size * rest[b]) ** 3 * UNIT_VOLUME)
                }
                findPairs()
                for (let pass = 0; pass < (step < exactFrom ? 1 : EXACT_PASSES); pass++) {
                    if (pass > 0) for (let b = 0; b < n; b++) inflate(b, (size * rest[b]) ** 3 * UNIT_VOLUME)
                    for (let i = 0; i < pairCount; i++) touch(pairs[i])
                    for (let b = 0; b < n; b++) edges(b)
                }
            }
        },
        save() {
            const all = [x, before, turn, middle, lastMove]
            const state = all.map((v) => v.slice())
            const at = step
            return () => {
                all.forEach((v, i) => v.set(state[i]))
                step = at
            }
        },
        pile() {
            // without speed a move only finds the middles and the turns
            before.set(x)
            const bodies = Array.from(rest, (r, b): Body => {
                move(b, 0)
                compare(b, r)
                const at = b * SIZE
                return {
                    center: [middle[b * 3] * unit, middle[b * 3 + 1] * unit, middle[b * 3 + 2] * unit],
                    radius: r * unit,
                    turn: turn.slice(b * 9, b * 9 + 9),
                    shift: shift.slice(at, at + SIZE).map((v) => v * unit),
                }
            })
            return { bodies, unit, empty: emptyAbove() * unit }
        },
    }

    /** The mean over the page width of the highest skin point there. */
    function emptyAbove(): number {
        const columns = Math.max(1, Math.round(2 * wall[0]))
        const top = new Float64Array(columns).fill(wall[1])
        for (let k = 0; k < x.length; k += 3) {
            const c = Math.max(0, Math.min(columns - 1, Math.floor((x[k] / wall[0]) * columns)))
            top[c] = Math.min(top[c], Math.max(0, x[k + 1]))
        }
        return top.reduce((s, y) => s + y, 0) / columns
    }

    /**
     * The points go on with the speed of the last step, less the drag, and fall by `fall`. Then finds the middle and the
     * turn of the sphere that fits the skin best.
     */
    function move(b: number, fall: number): void {
        const from = b * SIZE
        const m = b * 4
        // the last move of the body as a whole: the points are compared with it
        const gx = lastMove[b * 3]
        const gy = lastMove[b * 3 + 1]
        const gz = lastMove[b * 3 + 2]
        let most = 0
        let cx = 0
        let cy = 0
        let cz = 0
        // the sums of point times direction: ab is coordinate a of the point times b of the direction. The directions add
        // up to 0, so it does not matter that the points are not relative to the middle
        let xx = 0
        let yx = 0
        let zx = 0
        let xy = 0
        let yy = 0
        let zy = 0
        let xz = 0
        let yz = 0
        let zz = 0
        for (let i = 0; i < SIZE; i += 3) {
            const k = from + i
            const ox = x[k]
            const oy = x[k + 1]
            const oz = x[k + 2]
            const mx = ox - before[k]
            const my = oy - before[k + 1]
            const mz = oz - before[k + 2]
            before[k] = ox
            before[k + 1] = oy
            before[k + 2] = oz
            const px = ox + mx * keep
            const py = oy + my * keep + fall
            const pz = oz + mz * keep
            x[k] = px
            x[k + 1] = py
            x[k + 2] = pz
            const square = (mx - gx) ** 2 + (my - gy) ** 2 + (mz - gz) ** 2
            if (square > most) most = square
            cx += px
            cy += py
            cz += pz
            const dx = DIRECTIONS[i]
            const dy = DIRECTIONS[i + 1]
            const dz = DIRECTIONS[i + 2]
            xx += px * dx
            yx += py * dx
            zx += pz * dx
            xy += px * dy
            yy += py * dy
            zy += pz * dy
            xz += px * dz
            yz += py * dz
            zz += pz * dz
        }
        moved[m] += gx
        moved[m + 1] += gy
        moved[m + 2] += gz
        moved[m + 3] += Math.sqrt(most)
        cx /= N
        cy /= N
        cz /= N
        lastMove[b * 3] = cx - middle[b * 3]
        lastMove[b * 3 + 1] = cy - middle[b * 3 + 1]
        lastMove[b * 3 + 2] = cz - middle[b * 3 + 2]
        middle[b * 3] = cx
        middle[b * 3 + 1] = cy
        middle[b * 3 + 2] = cz
        turnToward(b * 9, xx, yx, zx, xy, yy, zy, xz, yz, zz)
    }

    /** Moves the turn at `t` one step toward the closest one to these sums; it starts from the last step's, so it stays close. */
    function turnToward(t: number, ...m: number[]): void {
        let wx = 0
        let wy = 0
        let wz = 0
        let w = 1e-9
        for (let a = 0; a < 9; a += 3) {
            const rx = turn[t + a]
            const ry = turn[t + a + 1]
            const rz = turn[t + a + 2]
            wx += ry * m[a + 2] - rz * m[a + 1]
            wy += rz * m[a] - rx * m[a + 2]
            wz += rx * m[a + 1] - ry * m[a]
            w += rx * m[a] + ry * m[a + 1] + rz * m[a + 2]
        }
        wx /= Math.abs(w)
        wy /= Math.abs(w)
        wz /= Math.abs(w)
        const angle = Math.sqrt(wx * wx + wy * wy + wz * wz)
        if (angle <= 1e-12) return
        const c = Math.cos(angle)
        const s = Math.sin(angle) / angle
        for (let a = t; a < t + 9; a += 3) {
            const rx = turn[a]
            const ry = turn[a + 1]
            const rz = turn[a + 2]
            const k = ((wx * rx + wy * ry + wz * rz) * (1 - c)) / (angle * angle)
            turn[a] = rx * c + (wy * rz - wz * ry) * s + wx * k
            turn[a + 1] = ry * c + (wz * rx - wx * rz) * s + wy * k
            turn[a + 2] = rz * c + (wx * ry - wy * rx) * s + wz * k
        }
    }

    /** Finds the shifts of the points from the sphere of radius `r`. */
    function compare(b: number, r: number): void {
        const from = b * SIZE
        const t = b * 9
        const cx = middle[b * 3]
        const cy = middle[b * 3 + 1]
        const cz = middle[b * 3 + 2]
        const xx = r * turn[t]
        const yx = r * turn[t + 1]
        const zx = r * turn[t + 2]
        const xy = r * turn[t + 3]
        const yy = r * turn[t + 4]
        const zy = r * turn[t + 5]
        const xz = r * turn[t + 6]
        const yz = r * turn[t + 7]
        const zz = r * turn[t + 8]
        let far = 0
        for (let i = 0; i < SIZE; i += 3) {
            const k = from + i
            const px = x[k] - cx
            const py = x[k + 1] - cy
            const pz = x[k + 2] - cz
            const square = px * px + py * py + pz * pz
            if (square > far) far = square
            const dx = DIRECTIONS[i]
            const dy = DIRECTIONS[i + 1]
            const dz = DIRECTIONS[i + 2]
            shift[k] = px - (xx * dx + xy * dy + xz * dz)
            shift[k + 1] = py - (yx * dx + yy * dy + yz * dz)
            shift[k + 2] = pz - (zx * dx + zy * dy + zz * dz)
        }
        reach[b] = Math.sqrt(far)
    }

    /** The body: each point moves back toward the sphere, and toward the mean shift of its neighbours. */
    function relax(b: number, r: number): void {
        const from = b * SIZE
        const most = 1 / (0.3 * r) ** 2
        // the pull is inside the body, so it must not move the body as a whole: the mean of it goes back to all points
        let mx = 0
        let my = 0
        let mz = 0
        for (let i = 0, k = from; i < N; i++, k += 3) {
            const sx = shift[k]
            const sy = shift[k + 1]
            const sz = shift[k + 2]
            // the more it is stretched, the harder it pulls: a skin has an end to its give
            const strain = (sx * sx + sy * sy + sz * sz) * most
            const part = Math.min(0.5, spring * (1 + strain * strain))
            back[i] = part
            mx += part * sx
            my += part * sy
            mz += part * sz
        }
        mx /= N
        my /= N
        mz /= N
        const share = stretch / 6
        for (let i = 0, k = from, s = 0; i < N; i++, k += 3, s += 6) {
            const c = from + NEAR[s] * 3
            const d = from + NEAR[s + 1] * 3
            const e = from + NEAR[s + 2] * 3
            const f = from + NEAR[s + 3] * 3
            const g = from + NEAR[s + 4] * 3
            const h = from + NEAR[s + 5] * 3
            const own = back[i] + stretch
            const sx = shift[c] + shift[d] + shift[e] + shift[f] + shift[g] + shift[h]
            const sy = shift[c + 1] + shift[d + 1] + shift[e + 1] + shift[f + 1] + shift[g + 1] + shift[h + 1]
            const sz = shift[c + 2] + shift[d + 2] + shift[e + 2] + shift[f + 2] + shift[g + 2] + shift[h + 2]
            x[k] += sx * share - own * shift[k] + mx
            x[k + 1] += sy * share - own * shift[k + 1] + my
            x[k + 2] += sz * share - own * shift[k + 2] + mz
        }
    }

    /** The air: moves the points along their normals until the skin holds `volume`. */
    function inflate(b: number, volume: number): void {
        const from = b * SIZE
        const cx = middle[b * 3]
        const cy = middle[b * 3 + 1]
        const cz = middle[b * 3 + 2]
        let held = 0
        let squares = 0
        for (let k = from, s = 0; k < from + SIZE; k += 3, s += 6) {
            // the sum over the triangles around the point, twice their area: the cross products around the ring
            const c = from + RING[s] * 3
            const d = from + RING[s + 1] * 3
            const e = from + RING[s + 2] * 3
            const f = from + RING[s + 3] * 3
            const g = from + RING[s + 4] * 3
            const h = from + RING[s + 5] * 3
            const x0 = x[c]
            const y0 = x[c + 1]
            const z0 = x[c + 2]
            const x1 = x[d]
            const y1 = x[d + 1]
            const z1 = x[d + 2]
            const x2 = x[e]
            const y2 = x[e + 1]
            const z2 = x[e + 2]
            const x3 = x[f]
            const y3 = x[f + 1]
            const z3 = x[f + 2]
            const x4 = x[g]
            const y4 = x[g + 1]
            const z4 = x[g + 2]
            const x5 = x[h]
            const y5 = x[h + 1]
            const z5 = x[h + 2]
            // each point times the difference of the points on its two sides
            const nx =
                y0 * (z1 - z5) + y1 * (z2 - z0) + y2 * (z3 - z1) + y3 * (z4 - z2) + y4 * (z5 - z3) + y5 * (z0 - z4)
            const ny =
                z0 * (x1 - x5) + z1 * (x2 - x0) + z2 * (x3 - x1) + z3 * (x4 - x2) + z4 * (x5 - x3) + z5 * (x0 - x4)
            const nz =
                x0 * (y1 - y5) + x1 * (y2 - y0) + x2 * (y3 - y1) + x3 * (y4 - y2) + x4 * (y5 - y3) + x5 * (y0 - y4)
            normal[k] = nx
            normal[k + 1] = ny
            normal[k + 2] = nz
            held += (x[k] - cx) * nx + (x[k + 1] - cy) * ny + (x[k + 2] - cz) * nz
            squares += nx * nx + ny * ny + nz * nz
        }
        // the normals so far are 6 times the change of the volume, and each triangle is in them 3 times
        const push = ((volume - held / 18) * 6) / Math.max(1e-12, squares)
        for (let k = from; k < from + SIZE; k += 3) {
            const nx = normal[k]
            const ny = normal[k + 1]
            const nz = normal[k + 2]
            const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
            // at most a twentieth of a mean radius per step
            const by = Math.max(-0.05, Math.min(0.05, push * l)) / l
            normal[k] = nx / l
            normal[k + 1] = ny / l
            normal[k + 2] = nz / l
            x[k] += by * nx
            x[k + 1] += by * ny
            x[k + 2] += by * nz
        }
    }

    /** Finds the pairs of bodies that can touch in this step, and brings their lists of close points up to date. */
    function findPairs(): void {
        pairCount = 0
        for (let a = 0; a < n; a++) {
            for (let b = 0; b < n; b++) {
                if (a === b) continue
                const ux = middle[a * 3] - middle[b * 3]
                const uy = middle[a * 3 + 1] - middle[b * 3 + 1]
                const uz = middle[a * 3 + 2] - middle[b * 3 + 2]
                if (ux * ux + uy * uy + uz * uz > (reach[a] + reach[b] + gap) ** 2) continue
                const pair = a * n + b
                pairs[pairCount++] = pair
                const l = pair * 4
                const dx = moved[a * 4] - moved[b * 4] - listed[l]
                const dy = moved[a * 4 + 1] - moved[b * 4 + 1] - listed[l + 1]
                const dz = moved[a * 4 + 2] - moved[b * 4 + 2] - listed[l + 2]
                const parts = moved[a * 4 + 3] + moved[b * 4 + 3] - listed[l + 3]
                drift[pair] = Math.sqrt(dx * dx + dy * dy + dz * dz) + parts
                if (drift[pair] < CLOSE - SPARE) continue
                listClose(a, b)
                drift[pair] = 0
            }
        }
    }

    /** Pushes the points of skin `a` that are inside skin `b` (or closer than the gap) out of it, and `b` back. */
    function touch(pair: number): void {
        const b = pair % n
        const a = (pair - b) / n
        const cx = middle[b * 3]
        const cy = middle[b * 3 + 1]
        const cz = middle[b * 3 + 2]
        const ux = middle[a * 3] - cx
        const uy = middle[a * 3 + 1] - cy
        const uz = middle[a * 3 + 2] - cz
        const apart = ux * ux + uy * uy + uz * uz
        const near = (reach[b] + gap) ** 2
        const from = b * SIZE
        const list = close[pair]
        const outs = closeOut[pair]
        // points that were further out than this when they were listed can not have come close enough yet
        const most = gap + SPARE + drift[pair]
        for (let e = 0; e < closeCount[pair]; e++) {
            if (outs[e] > most) continue
            const k = list[e * 2]
            const px = x[k] - cx
            const py = x[k + 1] - cy
            const pz = x[k + 2] - cz
            // the points behind the middle of a, as seen from b, do not reach b
            if (px * ux + py * uy + pz * uz > apart) continue
            if (px * px + py * py + pz * pz > near) continue
            const j = closest(from, k, list[e * 2 + 1])
            list[e * 2 + 1] = j
            push(a, b, k, from + j * 3)
        }
    }

    /** Lists the points of skin `a` that are close to skin `b`. */
    function listClose(a: number, b: number): void {
        const pair = a * n + b
        for (let i = 0; i < 3; i++) listed[pair * 4 + i] = moved[a * 4 + i] - moved[b * 4 + i]
        listed[pair * 4 + 3] = moved[a * 4 + 3] + moved[b * 4 + 3]
        const list = (close[pair] ??= new Int32Array(2 * N))
        const outs = (closeOut[pair] ??= new Float64Array(N))
        let count = 0
        const cx = middle[b * 3]
        const cy = middle[b * 3 + 1]
        const cz = middle[b * 3 + 2]
        const ux = middle[a * 3] - cx
        const uy = middle[a * 3 + 1] - cy
        const uz = middle[a * 3 + 2] - cz
        const apart = ux * ux + uy * uy + uz * uz
        const near = (reach[b] + gap + CLOSE) ** 2
        const from = b * SIZE
        const t = b * 9
        for (let k = a * SIZE; k < (a + 1) * SIZE; k += 3) {
            const px = x[k] - cx
            const py = x[k + 1] - cy
            const pz = x[k + 2] - cz
            if (px * ux + py * uy + pz * uz > apart * 1.2) continue
            if (px * px + py * py + pz * pz > near) continue
            // the closest point of skin b: start at the one in that direction
            const cell = cellOf(
                px * turn[t] + py * turn[t + 1] + pz * turn[t + 2],
                px * turn[t + 3] + py * turn[t + 4] + pz * turn[t + 5],
                px * turn[t + 6] + py * turn[t + 7] + pz * turn[t + 8]
            )
            // most points are so far out that the exact distance does not matter
            const start = NEAREST[cell]
            if (outside(k, from + start * 3) > gap + 2 * CLOSE) continue
            const j = closest(from, k, start)
            const out = outside(k, from + j * 3)
            if (out > gap + CLOSE) continue
            list[count * 2] = k
            list[count * 2 + 1] = j
            outs[count++] = out
        }
        closeCount[pair] = count
    }

    /** How far point `k` is outside of the plane of a skin at its point `q`. */
    function outside(k: number, q: number): number {
        return (x[k] - x[q]) * normal[q] + (x[k + 1] - x[q + 1]) * normal[q + 1] + (x[k + 2] - x[q + 2]) * normal[q + 2]
    }

    /** The point of the skin at `from` that is closest to point `k`: walks from point `j` while it gets closer. */
    function closest(from: number, k: number, j: number): number {
        const px = x[k]
        const py = x[k + 1]
        const pz = x[k + 2]
        const q = from + j * 3
        let least = (px - x[q]) ** 2 + (py - x[q + 1]) ** 2 + (pz - x[q + 2]) ** 2
        for (let at = -1; at !== j;) {
            at = j
            for (let s = at * 6; s < at * 6 + 6; s++) {
                const r = from + NEAR[s] * 3
                const d = (px - x[r]) ** 2 + (py - x[r + 1]) ** 2 + (pz - x[r + 2]) ** 2
                if (d < least) {
                    least = d
                    j = NEAR[s]
                }
            }
        }
        return j
    }

    /** Pushes point `k` of skin `a` out of skin `b`, whose closest point is `q`, and that one back. */
    function push(a: number, b: number, k: number, q: number): void {
        let nx = normal[q]
        let ny = normal[q + 1]
        let nz = normal[q + 2]
        const dx = x[k] - x[q]
        const dy = x[k + 1] - x[q + 1]
        const dz = x[k + 2] - x[q + 2]
        const deep = gap - (dx * nx + dy * ny + dz * nz)
        if (deep <= 0) return
        if (deep > gap + 0.3 * rest[b]) {
            // far inside, the nearest side can be the wrong one: go back the way to the other middle
            nx = middle[a * 3] - middle[b * 3]
            ny = middle[a * 3 + 1] - middle[b * 3 + 1]
            nz = middle[a * 3 + 2] - middle[b * 3 + 2]
            const d = Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9
            nx /= d
            ny /= d
            nz /= d
        }
        const by = Math.min(deep, 0.1)
        // friction: takes back a part of the sliding of this step
        let sx = dx - before[k] + before[q]
        let sy = dy - before[k + 1] + before[q + 1]
        let sz = dz - before[k + 2] + before[q + 2]
        const along = sx * nx + sy * ny + sz * nz
        sx -= along * nx
        sy -= along * ny
        sz -= along * nz
        const grip = Math.min(1, (FRICTION * by) / (Math.sqrt(sx * sx + sy * sy + sz * sz) + 1e-12))
        const mx = by * nx - grip * sx
        const my = by * ny - grip * sy
        const mz = by * nz - grip * sz
        // the smaller one moves more; by size and not by mass, or a large blob crushes a small one
        const share = rest[b] / (rest[a] + rest[b])
        x[k] += share * mx
        x[k + 1] += share * my
        x[k + 2] += share * mz
        x[q] -= (1 - share) * mx
        x[q + 1] -= (1 - share) * my
        x[q + 2] -= (1 - share) * mz
    }

    /** The page edges are hard. The front and back of the container give way, so blobs stay round toward the viewer. */
    function edges(b: number): void {
        const from = b * SIZE
        const low = gap / 2
        // most blobs are too far from most edges to reach them in this step
        const far = reach[b] + SPARE
        const isClear = (axis: number, from: number, to: number) =>
            middle[b * 3 + axis] - far > from && middle[b * 3 + axis] + far < to
        const right = Math.max(low, wall[0] - low)
        const bottom = Math.max(low, wall[1] - low)
        if (!isClear(0, low, right) || !isClear(1, low, bottom)) {
            for (let k = from; k < from + SIZE; k += 3) {
                const px = x[k]
                if (px < low || px > right) stop(k, px < low ? low : right, k + 1, k + 2)
                const py = x[k + 1]
                if (py < low || py > bottom) stop(k + 1, py < low ? low : bottom, k, k + 2)
            }
        }
        const front = wall[2]
        if (isClear(2, 0, front)) return
        for (let k = from + 2; k < from + SIZE; k += 3) {
            const z = x[k]
            if (z < 0) x[k] = z - 0.005 * z
            else if (z > front) x[k] = z - 0.005 * (z - front)
        }
    }

    /** Puts coordinate `k` back on the page edge at `to`; friction holds the coordinates `s` and `t` along the edge. */
    function stop(k: number, to: number, s: number, t: number): void {
        const most = FRICTION * Math.abs(to - x[k])
        x[k] = to
        x[s] -= Math.max(-most, Math.min(most, x[s] - before[s]))
        x[t] -= Math.max(-most, Math.min(most, x[t] - before[t]))
    }
}

/** The empty space above the pile on a full page, in mean radii: only the hollows between the topmost blobs. */
const FULL = 0.35
const MOST_TRIES = 6

/**
 * Up to `o.count` blobs, as many as the page holds. With gravity, quick simulations with more and more blobs find how
 * many fill the page. The same options always give the same pile.
 */
export function fillPage(o: PackOptions, frame: Size, seed: number): Pile {
    const most = Math.max(1, Math.round(o.count))
    let count = roughFit(o, frame, random(seed))
    // the last try: how many blobs, and how much of the height they left empty
    let before: { count: number; empty: number } | undefined
    for (let tries = 0; o.gravity && count < most && tries < MOST_TRIES; tries++) {
        const simulation = simulate({ ...o, count }, frame, random(seed))
        simulation.run(EXACT_FROM)
        const back = simulation.save()
        simulation.run(QUICK_STEPS, Infinity)
        const { empty, unit } = simulation.pile()
        const excess = empty - FULL * unit
        if (excess < 0.15 * unit) {
            // this many it is: go on from the last step that the quick simulation has in common with a full one
            back()
            simulation.run(STEPS)
            return simulation.pile()
        }
        // how much one more blob fills: from the last two tries, or as much as those in the pile do on average
        const mean = (frame.h - empty) / count
        const each = before ? (before.empty - empty) / (count - before.count) : mean
        before = { count, empty }
        // a pile under its own weight gives way, so one more blob fills less than the mean, but not much less
        count = Math.min(most, count + Math.max(1, Math.round(excess / Math.max(0.4 * mean, Math.min(mean, each)))))
    }
    return pileBlobs({ ...o, count }, frame, random(seed))
}

/** Coordinate `axis` of point `i` of the unit skin, turned like body `b`. */
function along(turn: Float64Array, b: number, i: number, axis: number): number {
    const t = b * 9 + axis
    return turn[t] * DIRECTIONS[i * 3] + turn[t + 3] * DIRECTIONS[i * 3 + 1] + turn[t + 6] * DIRECTIONS[i * 3 + 2]
}

import type { Size } from '@xpen/vector/types'
import { rotate, type Vec3 } from '../mesh3d'
import { geodesicMesh } from './geodesic'
import { packBlobs, roughFit, type PackOptions } from './pack'
import { random } from '../random'

/** The points of each skin: a geodesic mesh, so they are about evenly spread. */
export const SKIN = geodesicMesh(5)
const N = SKIN.vertices.length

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
/** Enough to see how high a pile gets. */
const QUICK_STEPS = 260
/** The skins start small, clear of each other, and are blown up in the first part of the steps. */
const BLOW_UP = 0.35
const START_SIZE = 0.3
/** In the last part of the steps, air and contacts are worked out several times per step, for an exact end result. */
const EXACT_FROM = 0.6
const EXACT_PASSES = 3
const DRAG = 1.2
/** Piles of more layers than this weigh no more on the lowest blobs. */
const MOST_LAYERS = 5
const FRICTION = 0.3

/** The neighbours of each point, 6 slots each; -1 where a point has only 5. */
const NEAR = new Int32Array(N * 6).fill(-1)
{
    const used = new Uint8Array(N)
    for (const [a, b] of SKIN.edges) {
        NEAR[a * 6 + used[a]++] = b
        NEAR[b * 6 + used[b]++] = a
    }
}
const TRIANGLES = Int32Array.from(SKIN.triangles.flat())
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
    const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)]
    const m = Math.max(ax, ay, az, 1e-12)
    const face = m === ax ? (x > 0 ? 0 : 1) : m === ay ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5
    const u = face < 2 ? y : x
    const v = face < 4 ? z : y
    const at = (t: number) => Math.min(CELLS - 1, Math.floor(((t / m + 1) / 2) * CELLS))
    return (face * CELLS + at(u)) * CELLS + at(v)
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

/**
 * Simulates the blobs as soft bodies until they rest. Each one is a closed elastic skin filled with air:
 * - the body pulls back to a sphere, and the skin resists differences between neighbouring points, so dents are smooth,
 * - the air keeps the volume, so a skin pressed in at one side bulges at another,
 * - skins push each other away where they touch, with friction, and the page edges stop them,
 * - with `gravity` they have weight.
 * With `quick` it stops early: good enough to see how high the pile is, not to draw it.
 * Position-based dynamics: each step moves the points, corrects the positions, and takes the speed from the result.
 */
export function pileBlobs(o: PackOptions, frame: Size, rand: () => number, quick = false): Pile {
    const { centers, radii, box, unit } = packBlobs(o, frame, rand)
    const n = centers.length
    // from here all lengths are in mean radii
    const rest = radii.map((r) => r / unit)
    const gap = o.gap / unit
    const wall = [box[0] / unit, box[1] / unit, box[2] / unit]
    const x = new Float64Array(n * N * 3)
    const before = new Float64Array(n * N * 3)
    const speed = new Float64Array(n * N * 3)
    const normal = new Float64Array(n * N * 3)
    const shift = new Float64Array(n * N * 3)
    const middle = new Float64Array(n * 3)
    const turn = new Float64Array(n * 9)
    /** The largest distance of a point from the middle. */
    const reach = new Float64Array(n)

    for (let b = 0; b < n; b++) {
        const pose = { yaw: rand() * 360, pitch: rand() * 360, roll: rand() * 360, perspective: 0, scale: 1 }
        turn.set([...rotate([1, 0, 0], pose), ...rotate([0, 1, 0], pose), ...rotate([0, 0, 1], pose)], b * 9)
        for (let i = 0; i < N; i++) {
            for (let a = 0; a < 3; a++) {
                x[(b * N + i) * 3 + a] = centers[b][a] / unit + START_SIZE * rest[b] * along(turn, b, i, a)
            }
        }
    }

    // per step: the part of its shift a point gives up, and the part of the difference to its neighbours' shifts
    const spring = 0.1 * 0.2 ** o.softness
    const stretch = 0.4
    // small blobs are light for their stiffness: without this the lowest ones of a deep pile are crushed
    const heavy = Math.min(1, MOST_LAYERS / (wall[1] / 2))
    const keep = 1 / (1 + DRAG * DT)
    const steps = quick ? QUICK_STEPS : STEPS
    for (let step = 0; step < steps; step++) {
        const size = Math.min(1, START_SIZE + ((1 - START_SIZE) * step) / (BLOW_UP * STEPS))
        before.set(x)
        for (let k = 0; k < x.length; k++) x[k] += speed[k] * DT
        // the weight grows with the size, so the small skins do not fall out of the pile
        const weight = heavy * size ** 3
        if (o.gravity) for (let k = 1; k < x.length; k += 3) x[k] += weight * DT * DT
        for (let b = 0; b < n; b++) {
            follow(b, size * rest[b])
            relax(b, size * rest[b])
            inflate(b, (size * rest[b]) ** 3 * UNIT_VOLUME)
        }
        const passes = quick || step < EXACT_FROM * STEPS ? 1 : EXACT_PASSES
        for (let pass = 0; pass < passes; pass++) {
            if (pass > 0) for (let b = 0; b < n; b++) inflate(b, (size * rest[b]) ** 3 * UNIT_VOLUME)
            for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b) touch(a, b)
            edges()
        }
        for (let k = 0; k < x.length; k++) speed[k] = ((x[k] - before[k]) / DT) * keep
    }

    const bodies = rest.map((r, b): Body => {
        follow(b, r)
        const at = b * N * 3
        return {
            center: [middle[b * 3] * unit, middle[b * 3 + 1] * unit, middle[b * 3 + 2] * unit],
            radius: r * unit,
            turn: turn.slice(b * 9, b * 9 + 9),
            shift: shift.slice(at, at + N * 3).map((v) => v * unit),
        }
    })
    return { bodies, unit, empty: emptyAbove() * unit }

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

    /** Finds the middle and the turn of the sphere of radius `r` that fits the skin best, and the shifts from it. */
    function follow(b: number, r: number): void {
        const from = b * N * 3
        let [cx, cy, cz] = [0, 0, 0]
        for (let k = from; k < from + N * 3; k += 3) {
            cx += x[k]
            cy += x[k + 1]
            cz += x[k + 2]
        }
        cx /= N
        cy /= N
        cz /= N
        middle[b * 3] = cx
        middle[b * 3 + 1] = cy
        middle[b * 3 + 2] = cz
        const m = [0, 0, 0, 0, 0, 0, 0, 0, 0]
        let far = 0
        for (let i = 0; i < N * 3; i += 3) {
            const px = x[from + i] - cx
            const py = x[from + i + 1] - cy
            const pz = x[from + i + 2] - cz
            far = Math.max(far, px * px + py * py + pz * pz)
            for (let a = 0; a < 3; a++) {
                const d = DIRECTIONS[i + a]
                m[a * 3] += px * d
                m[a * 3 + 1] += py * d
                m[a * 3 + 2] += pz * d
            }
        }
        reach[b] = Math.sqrt(far)
        // one step toward the closest turn; the last step's turn is the start, so it stays close
        const t = b * 9
        let [wx, wy, wz, w] = [0, 0, 0, 1e-9]
        for (let a = 0; a < 9; a += 3) {
            const [rx, ry, rz] = [turn[t + a], turn[t + a + 1], turn[t + a + 2]]
            wx += ry * m[a + 2] - rz * m[a + 1]
            wy += rz * m[a] - rx * m[a + 2]
            wz += rx * m[a + 1] - ry * m[a]
            w += rx * m[a] + ry * m[a + 1] + rz * m[a + 2]
        }
        wx /= Math.abs(w)
        wy /= Math.abs(w)
        wz /= Math.abs(w)
        const angle = Math.hypot(wx, wy, wz)
        if (angle > 1e-12) {
            const c = Math.cos(angle)
            const s = Math.sin(angle) / angle
            for (let a = t; a < t + 9; a += 3) {
                const [rx, ry, rz] = [turn[a], turn[a + 1], turn[a + 2]]
                const k = ((wx * rx + wy * ry + wz * rz) * (1 - c)) / (angle * angle)
                turn[a] = rx * c + (wy * rz - wz * ry) * s + wx * k
                turn[a + 1] = ry * c + (wz * rx - wx * rz) * s + wy * k
                turn[a + 2] = rz * c + (wx * ry - wy * rx) * s + wz * k
            }
        }
        for (let i = 0; i < N; i++) {
            const k = from + i * 3
            shift[k] = x[k] - cx - r * along(turn, b, i, 0)
            shift[k + 1] = x[k + 1] - cy - r * along(turn, b, i, 1)
            shift[k + 2] = x[k + 2] - cz - r * along(turn, b, i, 2)
        }
    }

    /** The body: each point moves back toward the sphere, and toward the mean shift of its neighbours. */
    function relax(b: number, r: number): void {
        const from = b * N * 3
        const moved = [0, 0, 0]
        for (let i = 0; i < N; i++) {
            const k = from + i * 3
            // the more it is stretched, the harder it pulls: a skin has an end to its give
            const strain = (shift[k] ** 2 + shift[k + 1] ** 2 + shift[k + 2] ** 2) / (0.3 * r) ** 2
            const back = Math.min(0.5, spring * (1 + strain * strain))
            for (let a = 0; a < 3; a++) {
                x[k + a] -= back * shift[k + a]
                moved[a] += (back * shift[k + a]) / N
            }
            for (let s = i * 6; s < i * 6 + 6; s++) {
                const j = NEAR[s]
                if (j < 0) continue
                const q = from + j * 3
                x[k] += ((shift[q] - shift[k]) * stretch) / 6
                x[k + 1] += ((shift[q + 1] - shift[k + 1]) * stretch) / 6
                x[k + 2] += ((shift[q + 2] - shift[k + 2]) * stretch) / 6
            }
        }
        // the pull is inside the body, so it must not move the body as a whole
        for (let i = 0; i < N * 3; i++) x[from + i] += moved[i % 3]
    }

    /** The air: moves the points along their normals until the skin holds `volume`. */
    function inflate(b: number, volume: number): void {
        const from = b * N * 3
        const [cx, cy, cz] = [middle[b * 3], middle[b * 3 + 1], middle[b * 3 + 2]]
        normal.fill(0, from, from + N * 3)
        let held = 0
        for (let t = 0; t < TRIANGLES.length; t += 3) {
            const i = from + TRIANGLES[t] * 3
            const j = from + TRIANGLES[t + 1] * 3
            const k = from + TRIANGLES[t + 2] * 3
            const [ux, uy, uz] = [x[j] - x[i], x[j + 1] - x[i + 1], x[j + 2] - x[i + 2]]
            const [vx, vy, vz] = [x[k] - x[i], x[k + 1] - x[i + 1], x[k + 2] - x[i + 2]]
            const nx = (uy * vz - uz * vy) / 6
            const ny = (uz * vx - ux * vz) / 6
            const nz = (ux * vy - uy * vx) / 6
            held += (x[i] - cx) * nx + (x[i + 1] - cy) * ny + (x[i + 2] - cz) * nz
            normal[i] += nx
            normal[i + 1] += ny
            normal[i + 2] += nz
            normal[j] += nx
            normal[j + 1] += ny
            normal[j + 2] += nz
            normal[k] += nx
            normal[k + 1] += ny
            normal[k + 2] += nz
        }
        let squares = 0
        for (let k = from; k < from + N * 3; k++) squares += normal[k] * normal[k]
        const push = (volume - held) / Math.max(1e-12, squares)
        for (let k = from; k < from + N * 3; k += 3) {
            const l = Math.hypot(normal[k], normal[k + 1], normal[k + 2]) || 1
            // at most a twentieth of a mean radius per step
            const by = Math.max(-0.05, Math.min(0.05, push * l))
            for (let a = k; a < k + 3; a++) {
                normal[a] /= l
                x[a] += by * normal[a]
            }
        }
    }

    /** Pushes the points of skin `a` that are inside skin `b` (or closer than the gap) out of it, and `b` back. */
    function touch(a: number, b: number): void {
        const [cx, cy, cz] = [middle[b * 3], middle[b * 3 + 1], middle[b * 3 + 2]]
        const far = reach[a] + reach[b] + gap
        const apart = (middle[a * 3] - cx) ** 2 + (middle[a * 3 + 1] - cy) ** 2 + (middle[a * 3 + 2] - cz) ** 2
        if (apart > far * far) return
        const near = (reach[b] + gap) ** 2
        const [ux, uy, uz] = [middle[a * 3] - cx, middle[a * 3 + 1] - cy, middle[a * 3 + 2] - cz]
        const from = b * N * 3
        const t = b * 9
        // the smaller one moves more; by size and not by mass, or a large blob crushes a small one
        const share = rest[b] / (rest[a] + rest[b])
        for (let k = a * N * 3; k < (a + 1) * N * 3; k += 3) {
            const px = x[k] - cx
            const py = x[k + 1] - cy
            const pz = x[k + 2] - cz
            // the points behind the middle of a, as seen from b, do not reach b
            if (px * ux + py * uy + pz * uz > apart) continue
            if (px * px + py * py + pz * pz > near) continue
            // the closest point of skin b: start at the one in that direction and walk while it gets closer
            let j =
                NEAREST[
                    cellOf(
                        px * turn[t] + py * turn[t + 1] + pz * turn[t + 2],
                        px * turn[t + 3] + py * turn[t + 4] + pz * turn[t + 5],
                        px * turn[t + 6] + py * turn[t + 7] + pz * turn[t + 8]
                    )
                ]
            const away = (i: number) => {
                const q = from + i * 3
                return (x[k] - x[q]) ** 2 + (x[k + 1] - x[q + 1]) ** 2 + (x[k + 2] - x[q + 2]) ** 2
            }
            let least = away(j)
            // far outside the skin in this direction
            if (least > (gap + 0.6 * rest[b]) ** 2) continue
            for (let moved = true; moved;) {
                moved = false
                for (let s = j * 6, end = s + 6; s < end; s++) {
                    if (NEAR[s] < 0) continue
                    const d = away(NEAR[s])
                    if (d < least) {
                        least = d
                        j = NEAR[s]
                        moved = true
                    }
                }
            }
            const q = from + j * 3
            let [nx, ny, nz] = [normal[q], normal[q + 1], normal[q + 2]]
            const deep = gap - ((x[k] - x[q]) * nx + (x[k + 1] - x[q + 1]) * ny + (x[k + 2] - x[q + 2]) * nz)
            if (deep <= 0) continue
            if (deep > gap + 0.3 * rest[b]) {
                // far inside, the nearest side can be the wrong one: go back the way to the other middle
                const d = Math.sqrt(apart) + 1e-9
                nx = (middle[a * 3] - cx) / d
                ny = (middle[a * 3 + 1] - cy) / d
                nz = (middle[a * 3 + 2] - cz) / d
            }
            const by = Math.min(deep, 0.1)
            // friction: takes back a part of the sliding of this step
            let sx = x[k] - before[k] - x[q] + before[q]
            let sy = x[k + 1] - before[k + 1] - x[q + 1] + before[q + 1]
            let sz = x[k + 2] - before[k + 2] - x[q + 2] + before[q + 2]
            const along = sx * nx + sy * ny + sz * nz
            sx -= along * nx
            sy -= along * ny
            sz -= along * nz
            const grip = Math.min(1, (FRICTION * by) / (Math.hypot(sx, sy, sz) + 1e-12))
            const mx = by * nx - grip * sx
            const my = by * ny - grip * sy
            const mz = by * nz - grip * sz
            x[k] += share * mx
            x[k + 1] += share * my
            x[k + 2] += share * mz
            x[q] -= (1 - share) * mx
            x[q + 1] -= (1 - share) * my
            x[q + 2] -= (1 - share) * mz
        }
    }

    /** The page edges are hard. The front and back of the container give way, so blobs stay round toward the viewer. */
    function edges(): void {
        for (let k = 0; k < x.length; k += 3) {
            for (let a = 0; a < 2; a++) {
                const to = Math.max(gap / 2, Math.min(wall[a] - gap / 2, x[k + a]))
                const by = Math.abs(to - x[k + a])
                if (by === 0) continue
                x[k + a] = to
                for (const s of a === 0 ? [k + 1, k + 2] : [k, k + 2]) {
                    const slide = x[s] - before[s]
                    x[s] -= Math.sign(slide) * Math.min(Math.abs(slide), FRICTION * by)
                }
            }
            const z = x[k + 2]
            if (z < 0) x[k + 2] -= 0.005 * z
            else if (z > wall[2]) x[k + 2] -= 0.005 * (z - wall[2])
        }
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
        const { empty, unit } = pileBlobs({ ...o, count }, frame, random(seed), true)
        const excess = empty - FULL * unit
        if (excess < 0.15 * unit) break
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

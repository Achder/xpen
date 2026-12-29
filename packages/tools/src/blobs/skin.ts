import { cross, dot, normalize, sub, type Vec3 } from '../mesh3d'
import { geodesicMesh } from './geodesic'
import { SKIN, type Body } from './soft'

/**
 * Directions on the unit sphere with the weights of the skin points around them, worked out once for all bodies. The
 * weights are smooth and add up to 1, so the surface between the points is smooth too.
 */
export interface Chart {
    directions: Vec3[]
    /** Two directions along the sphere, with cross(first, second) = direction. */
    tangents: [Vec3, Vec3][]
    /** The entries of direction i are from[i] .. from[i + 1]. */
    from: Uint32Array
    points: Uint16Array
    /** Per entry: the weight, and how it changes along both tangents. */
    weights: Float64Array
}

/** How far a skin point has influence on the unit sphere (the points are about 0.23 apart). */
const REACH = 0.4
/** The cosine of the angle at that distance. */
const NEAR_ENOUGH = 1 - (REACH * REACH) / 2

export function chartOf(directions: Vec3[]): Chart {
    const from = new Uint32Array(directions.length + 1)
    const points: number[] = []
    const weights: number[] = []
    const tangents = directions.map((d, i): [Vec3, Vec3] => {
        const first = normalize(cross(Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], d))
        const second = cross(d, first)
        const start = weights.length
        const sum = [0, 0, 0]
        SKIN.vertices.forEach((v, k) => {
            if (dot(d, v) < NEAR_ENOUGH) return
            const to = sub(d, v)
            const q = 1 - dot(to, to) / (REACH * REACH)
            if (q <= 0) return
            const slope = (-6 * q * q) / (REACH * REACH)
            const w = [q ** 3, slope * dot(to, first), slope * dot(to, second)]
            points.push(k)
            weights.push(...w)
            for (let a = 0; a < 3; a++) sum[a] += w[a]
        })
        for (let k = start; k < weights.length; k += 3) {
            weights[k] /= sum[0]
            weights[k + 1] = (weights[k + 1] - weights[k] * sum[1]) / sum[0]
            weights[k + 2] = (weights[k + 2] - weights[k] * sum[2]) / sum[0]
        }
        from[i + 1] = points.length
        return [first, second]
    })
    return { directions, tangents, from, points: Uint16Array.from(points), weights: Float64Array.from(weights) }
}

let points: Chart | undefined

/**
 * The weights blur the shifts a little, which would lift a flat contact off its plane. This gives the shifts that come
 * out right at the skin points after the blur.
 */
function sharpened(shift: Float64Array): Float64Array {
    const chart = (points ??= chartOf(SKIN.vertices))
    const out = shift.slice()
    for (let round = 0; round < 6; round++) {
        const now = out.slice()
        for (let i = 0; i < SKIN.vertices.length; i++) {
            for (let a = 0; a < 3; a++) {
                let blurred = 0
                for (let e = chart.from[i]; e < chart.from[i + 1]; e++)
                    blurred += chart.weights[e * 3] * now[chart.points[e] * 3 + a]
                out[i * 3 + a] += shift[i * 3 + a] - blurred
            }
        }
    }
    return out
}

/** The surface points of `body` in the chart's directions: x, y, z in mm, and the z of the outward normal (4 values each). */
export function surfaceOf(body: Body, chart: Chart): Float64Array {
    const { center, radius, turn } = body
    const shift = sharpened(body.shift)
    const out = new Float64Array(chart.directions.length * 4)
    const turned = (v: Vec3, a: number) => turn[a] * v[0] + turn[a + 3] * v[1] + turn[a + 6] * v[2]
    const p = [0, 0, 0]
    const s = [0, 0, 0]
    const t = [0, 0, 0]
    chart.directions.forEach((d, i) => {
        const [first, second] = chart.tangents[i]
        for (let a = 0; a < 3; a++) {
            p[a] = center[a] + radius * turned(d, a)
            s[a] = radius * turned(first, a)
            t[a] = radius * turned(second, a)
        }
        for (let e = chart.from[i]; e < chart.from[i + 1]; e++) {
            const k = chart.points[e] * 3
            for (let a = 0; a < 3; a++) {
                p[a] += chart.weights[e * 3] * shift[k + a]
                s[a] += chart.weights[e * 3 + 1] * shift[k + a]
                t[a] += chart.weights[e * 3 + 2] * shift[k + a]
            }
        }
        out.set(p, i * 4)
        out[i * 4 + 3] = s[0] * t[1] - s[1] * t[0]
    })
    return out
}

/** A fine mesh for the outline and the depth order. */
const FINE = geodesicMesh(16)
let fine: Chart | undefined
export const fineSurface = (body: Body): Float64Array => surfaceOf(body, (fine ??= chartOf(FINE.vertices)))

/** How far behind its own front a point must be to count as covered, in radii: more than the fine mesh is off. */
const BEHIND = 0.02

/**
 * Tells which points of the body's skin its own front covers: a pressed blob can bend over its contacts, and then a part
 * of the skin that faces the viewer lies behind another part. `surface` is the body's `fineSurface`.
 */
export function coveredBy(body: Body, surface: Float64Array): (x: number, y: number, z: number) => boolean {
    const cell = body.radius / 8
    const at = (v: number) => Math.floor(v / cell)
    /** The triangles that face the viewer, by the cells of the page they touch. */
    const cells = new Map<number, number[]>()
    FINE.triangles.forEach(([a, b, c], t) => {
        if (surface[a * 4 + 3] <= 0 && surface[b * 4 + 3] <= 0 && surface[c * 4 + 3] <= 0) return
        const xs = [surface[a * 4], surface[b * 4], surface[c * 4]]
        const ys = [surface[a * 4 + 1], surface[b * 4 + 1], surface[c * 4 + 1]]
        for (let i = at(Math.min(...xs)); i <= at(Math.max(...xs)); i++) {
            for (let j = at(Math.min(...ys)); j <= at(Math.max(...ys)); j++) {
                const list = cells.get(i * 65536 + j)
                if (list) list.push(t)
                else cells.set(i * 65536 + j, [t])
            }
        }
    })
    return (x, y, z) =>
        (cells.get(at(x) * 65536 + at(y)) ?? []).some((t) => {
            const [a, b, c] = FINE.triangles[t]
            const ax = surface[a * 4] - x
            const ay = surface[a * 4 + 1] - y
            const bx = surface[b * 4] - x
            const by = surface[b * 4 + 1] - y
            const cx = surface[c * 4] - x
            const cy = surface[c * 4 + 1] - y
            const u = bx * cy - by * cx
            const v = cx * ay - cy * ax
            const w = ax * by - ay * bx
            if (u + v + w === 0 || (Math.min(u, v, w) < 0 && Math.max(u, v, w) > 0)) return false
            const front = (u * surface[a * 4 + 2] + v * surface[b * 4 + 2] + w * surface[c * 4 + 2]) / (u + v + w)
            return front > z + BEHIND * body.radius
        })
}

/**
 * The closed outline as seen from the front, a flat list of x and y with `count` segments: in each direction from the
 * middle, the point of the surface that is furthest out.
 */
export function outlineOf(body: Body, surface: Float64Array, count: number): number[] {
    const [cx, cy] = body.center
    const far = new Float64Array(count)
    const step = (2 * Math.PI) / count
    for (const [i, j] of FINE.edges) {
        const ax = surface[i * 4] - cx
        const ay = surface[i * 4 + 1] - cy
        const bx = surface[j * 4] - cx
        const by = surface[j * 4 + 1] - cy
        const area = ax * by - ay * bx
        // the rays between the two ends, counterclockwise from the first to the last
        const start = area > 0 ? Math.atan2(ay, ax) : Math.atan2(by, bx)
        const sweep = Math.atan2(Math.abs(area), ax * bx + ay * by)
        for (let k = Math.ceil(start / step); k * step <= start + sweep; k++) {
            const c = Math.cos(k * step)
            const s = Math.sin(k * step)
            const across = c * (by - ay) - s * (bx - ax)
            if (Math.abs(across) < 1e-12) continue
            const slot = ((k % count) + count) % count
            far[slot] = Math.max(far[slot], area / across)
        }
    }
    const out: number[] = []
    for (let k = 0; k <= count; k++) {
        const r = far[k % count]
        out.push(cx + r * Math.cos(k * step), cy + r * Math.sin(k * step))
    }
    return out
}

/**
 * The order to paint the bodies in, far to near. Where two cover the same part of the page, their depths there decide:
 * the middle of a small body can be in front of a larger one that wraps around it.
 */
export function paintOrder(bodies: readonly Body[], surfaces: readonly Float64Array[], unit: number): number[] {
    const n = bodies.length
    const cell = unit / 5
    /** Per cell of the page: the bodies there, with the sum and the count of their depths. */
    const cells = new Map<number, Map<number, [number, number]>>()
    surfaces.forEach((surface, b) => {
        for (let k = 0; k < surface.length; k += 4) {
            const key = Math.floor(surface[k] / cell) * 65536 + Math.floor(surface[k + 1] / cell)
            let here = cells.get(key)
            if (!here) cells.set(key, (here = new Map()))
            const z = here.get(b)
            if (z) {
                z[0] += surface[k + 2]
                z[1]++
            } else here.set(b, [surface[k + 2], 1])
        }
    })
    // over[a * n + b] > 0: b is in front of a
    const over = new Float64Array(n * n)
    for (const here of cells.values()) {
        const list = [...here]
        for (const [a, za] of list) for (const [b, zb] of list) over[a * n + b] += zb[0] / zb[1] - za[0] / za[1]
    }
    const left = new Set(bodies.map((_, i) => i).sort((a, b) => bodies[a].center[2] - bodies[b].center[2]))
    const order: number[] = []
    while (left.size > 0) {
        const all = [...left]
        // three bodies can lie over each other in a ring; then the furthest one goes first
        const next = all.find((a) => all.every((b) => over[b * n + a] <= 0)) ?? all[0]
        left.delete(next)
        order.push(next)
    }
    return order
}

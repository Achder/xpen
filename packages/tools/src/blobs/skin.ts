import { cross, dot, normalize, type Vec3 } from '../mesh3d'
import { geodesicMesh } from './geodesic'
import { SKIN, type Body } from './soft'

/**
 * Directions on the unit sphere with the weights of the skin points around them, worked out once for all bodies. The
 * weights are smooth and add up to 1, so the surface between the points is smooth too.
 */
export interface Chart {
    /**
     * 9 values per direction: the direction, and two directions along the sphere, with cross(first, second) = direction.
     */
    axes: Float64Array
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

/** Candidate skin points for each 0.2-wide cube of directions. Keep their original order. */
const CELLS = 10
const cellOf = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor((v + 1) * (CELLS / 2))))
const candidates: number[][] = Array.from({ length: CELLS ** 3 }, () => [])
for (let x = 0; x < CELLS; x++) {
    for (let y = 0; y < CELLS; y++) {
        for (let z = 0; z < CELLS; z++) {
            const list = candidates[(x * CELLS + y) * CELLS + z]
            SKIN.vertices.forEach((v, k) => {
                // The largest possible dot product anywhere in this cube. A small margin retains boundary points.
                const upper = (axis: number, cell: number) =>
                    v[axis] * (-1 + ((cell + (v[axis] > 0 ? 1 : 0)) * 2) / CELLS)
                if (upper(0, x) + upper(1, y) + upper(2, z) >= NEAR_ENOUGH - 1e-12) list.push(k)
            })
        }
    }
}

export function chartOf(directions: Vec3[]): Chart {
    const axes = new Float64Array(directions.length * 9)
    const from = new Uint32Array(directions.length + 1)
    const points: number[] = []
    const weights: number[] = []
    directions.forEach((d, i) => {
        const first = normalize(cross(Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], d))
        const second = cross(d, first)
        axes.set(d, i * 9)
        axes.set(first, i * 9 + 3)
        axes.set(second, i * 9 + 6)
        const start = weights.length
        let sum = 0
        let sumFirst = 0
        let sumSecond = 0
        const near = candidates[(cellOf(d[0]) * CELLS + cellOf(d[1])) * CELLS + cellOf(d[2])]
        for (const k of near) {
            const v = SKIN.vertices[k]
            if (dot(d, v) < NEAR_ENOUGH) continue
            const x = d[0] - v[0]
            const y = d[1] - v[1]
            const z = d[2] - v[2]
            const q = 1 - (x * x + y * y + z * z) / (REACH * REACH)
            if (q <= 0) continue
            const slope = (-6 * q * q) / (REACH * REACH)
            const w = q ** 3
            const a = slope * (x * first[0] + y * first[1] + z * first[2])
            const b = slope * (x * second[0] + y * second[1] + z * second[2])
            points.push(k)
            weights.push(w, a, b)
            sum += w
            sumFirst += a
            sumSecond += b
        }
        for (let k = start; k < weights.length; k += 3) {
            weights[k] /= sum
            weights[k + 1] = (weights[k + 1] - weights[k] * sumFirst) / sum
            weights[k + 2] = (weights[k + 2] - weights[k] * sumSecond) / sum
        }
        from[i + 1] = points.length
    })
    return { axes, from, points: Uint16Array.from(points), weights: Float64Array.from(weights) }
}

let points: Chart | undefined

/**
 * The weights blur the shifts a little, which would lift a flat contact off its plane. This gives the shifts that come
 * out right at the skin points after the blur.
 */
function sharpened(shift: Float64Array): Float64Array {
    const { from, points: near, weights } = (points ??= chartOf(SKIN.vertices))
    const out = shift.slice()
    const now = new Float64Array(shift.length)
    for (let round = 0; round < 6; round++) {
        now.set(out)
        for (let i = 0; i < SKIN.vertices.length; i++) {
            let x = 0
            let y = 0
            let z = 0
            for (let e = from[i]; e < from[i + 1]; e++) {
                const w = weights[e * 3]
                const k = near[e] * 3
                x += w * now[k]
                y += w * now[k + 1]
                z += w * now[k + 2]
            }
            out[i * 3] += shift[i * 3] - x
            out[i * 3 + 1] += shift[i * 3 + 1] - y
            out[i * 3 + 2] += shift[i * 3 + 2] - z
        }
    }
    return out
}

/** The surface points of `body` in the chart's directions: x, y, z in mm, and the z of the outward normal (4 values each). */
export function surfaceOf(body: Body, chart: Chart): Float64Array {
    const { center, radius, turn } = body
    const { axes, from, points: near, weights } = chart
    const shift = sharpened(body.shift)
    const count = from.length - 1
    const out = new Float64Array(count * 4)
    const [cx, cy, cz] = center
    // the sphere: the turn and the radius in one
    const [xx, yx, zx, xy, yy, zy, xz, yz, zz] = turn.map((v) => v * radius)
    for (let i = 0; i < count; i++) {
        const d = i * 9
        let px = cx + xx * axes[d] + xy * axes[d + 1] + xz * axes[d + 2]
        let py = cy + yx * axes[d] + yy * axes[d + 1] + yz * axes[d + 2]
        let pz = cz + zx * axes[d] + zy * axes[d + 1] + zz * axes[d + 2]
        // how x and y change along the two tangents: that is all the z of the normal needs
        let sx = xx * axes[d + 3] + xy * axes[d + 4] + xz * axes[d + 5]
        let sy = yx * axes[d + 3] + yy * axes[d + 4] + yz * axes[d + 5]
        let tx = xx * axes[d + 6] + xy * axes[d + 7] + xz * axes[d + 8]
        let ty = yx * axes[d + 6] + yy * axes[d + 7] + yz * axes[d + 8]
        for (let e = from[i]; e < from[i + 1]; e++) {
            const k = near[e] * 3
            const x = shift[k]
            const y = shift[k + 1]
            const w = weights[e * 3]
            const s = weights[e * 3 + 1]
            const t = weights[e * 3 + 2]
            px += w * x
            py += w * y
            pz += w * shift[k + 2]
            sx += s * x
            sy += s * y
            tx += t * x
            ty += t * y
        }
        out[i * 4] = px
        out[i * 4 + 1] = py
        out[i * 4 + 2] = pz
        out[i * 4 + 3] = sx * ty - sy * tx
    }
    return out
}

/** A fine mesh for the outline and the depth order. */
const FINE = geodesicMesh(16)
const FINE_TRIANGLES = Uint16Array.from(FINE.triangles.flat())
const FINE_EDGES = Uint16Array.from(FINE.edges.flat())
let fine: Chart | undefined
export const fineSurface = (body: Body): Float64Array => surfaceOf(body, (fine ??= chartOf(FINE.vertices)))

/** How far behind its own front a point must be to count as covered, in radii: more than the fine mesh is off. */
const BEHIND = 0.02

/**
 * Tells which points of the body's skin its own front covers: a pressed blob can bend over its contacts, and then a part
 * of the skin that faces the viewer lies behind another part. `surface` is the body's `fineSurface`.
 */
export function coveredBy(body: Body, surface: Float64Array): (x: number, y: number, z: number) => boolean {
    const cell = body.radius / 14
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let k = 0; k < surface.length; k += 4) {
        x0 = Math.min(x0, surface[k])
        x1 = Math.max(x1, surface[k])
        y0 = Math.min(y0, surface[k + 1])
        y1 = Math.max(y1, surface[k + 1])
    }
    const columns = Math.floor((x1 - x0) / cell) + 1
    const rows = Math.floor((y1 - y0) / cell) + 1
    /** The triangles that face the viewer, by the cells of the page they touch, as chains: the first entry of each cell. */
    const first = new Int32Array(columns * rows).fill(-1)
    /** Per entry: the next one of its cell, and the triangle (its place in the list of corners). */
    const chain: number[] = []
    /** The highest z of each triangle. */
    const top = new Float64Array(FINE_TRIANGLES.length / 3)
    for (let t = 0; t < FINE_TRIANGLES.length; t += 3) {
        const a = FINE_TRIANGLES[t] * 4
        const b = FINE_TRIANGLES[t + 1] * 4
        const c = FINE_TRIANGLES[t + 2] * 4
        if (surface[a + 3] <= 0 && surface[b + 3] <= 0 && surface[c + 3] <= 0) continue
        top[t / 3] = Math.max(surface[a + 2], surface[b + 2], surface[c + 2])
        const right = Math.floor((Math.max(surface[a], surface[b], surface[c]) - x0) / cell)
        const bottom = Math.floor((Math.max(surface[a + 1], surface[b + 1], surface[c + 1]) - y0) / cell)
        for (let i = Math.floor((Math.min(surface[a], surface[b], surface[c]) - x0) / cell); i <= right; i++) {
            for (
                let j = Math.floor((Math.min(surface[a + 1], surface[b + 1], surface[c + 1]) - y0) / cell);
                j <= bottom;
                j++
            ) {
                chain.push(first[i * rows + j], t)
                first[i * rows + j] = chain.length - 2
            }
        }
    }
    const chains = Int32Array.from(chain)
    return (x, y, z) => {
        const i = Math.floor((x - x0) / cell)
        const j = Math.floor((y - y0) / cell)
        if (i < 0 || j < 0 || i >= columns || j >= rows) return false
        const least = z + BEHIND * body.radius
        for (let e = first[i * rows + j]; e >= 0; e = chains[e]) {
            const t = chains[e + 1]
            // most triangles are nowhere in front of the point
            if (top[t / 3] <= least) continue
            const a = FINE_TRIANGLES[t] * 4
            const b = FINE_TRIANGLES[t + 1] * 4
            const c = FINE_TRIANGLES[t + 2] * 4
            const ax = surface[a] - x
            const ay = surface[a + 1] - y
            const bx = surface[b] - x
            const by = surface[b + 1] - y
            const cx = surface[c] - x
            const cy = surface[c + 1] - y
            const u = bx * cy - by * cx
            const v = cx * ay - cy * ax
            const w = ax * by - ay * bx
            if (u + v + w === 0 || (Math.min(u, v, w) < 0 && Math.max(u, v, w) > 0)) continue
            if ((u * surface[a + 2] + v * surface[b + 2] + w * surface[c + 2]) / (u + v + w) > least) return true
        }
        return false
    }
}

/**
 * The closed outline as seen from the front, a flat list of x and y with `count` segments: in each direction from the
 * middle, the point of the surface that is furthest out.
 */
export function outlineOf(body: Body, surface: Float64Array, count: number): number[] {
    const [cx, cy] = body.center
    const far = new Float64Array(count)
    const step = (2 * Math.PI) / count
    const cos = Float64Array.from(far, (_, k) => Math.cos(k * step))
    const sin = Float64Array.from(far, (_, k) => Math.sin(k * step))
    /** The direction of each point from the middle, in steps from 0 to `count`. */
    const angles = new Float64Array(surface.length / 4)
    for (let i = 0; i < angles.length; i++) {
        const angle = Math.atan2(surface[i * 4 + 1] - cy, surface[i * 4] - cx) / step
        angles[i] = angle < 0 ? angle + count : angle
    }
    for (let e = 0; e < FINE_EDGES.length; e += 2) {
        const i = FINE_EDGES[e]
        const j = FINE_EDGES[e + 1]
        const ax = surface[i * 4] - cx
        const ay = surface[i * 4 + 1] - cy
        const bx = surface[j * 4] - cx
        const by = surface[j * 4 + 1] - cy
        const area = ax * by - ay * bx
        // the rays between the two ends, counterclockwise from the first to the last
        const start = area > 0 ? angles[i] : angles[j]
        let end = area > 0 ? angles[j] : angles[i]
        if (end < start) end += count
        for (let k = Math.ceil(start); k <= end; k++) {
            const slot = k % count
            const across = cos[slot] * (by - ay) - sin[slot] * (bx - ax)
            if (Math.abs(across) < 1e-12) continue
            far[slot] = Math.max(far[slot], area / across)
        }
    }
    const out: number[] = []
    for (let k = 0; k <= count; k++) {
        const r = far[k % count]
        out.push(cx + r * cos[k % count], cy + r * sin[k % count])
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

import type { Size } from '@xpen/vector/types'
import type { Vec3 } from '../mesh3d'
import { simplex3 } from '../noise'

/** The balls at rest in the container, and the container itself, in mm: x and y in the frame (y down), z toward the viewer. */
export interface Packing {
    centers: Vec3[]
    radii: number[]
    box: Vec3
    /** The mean radius. */
    unit: number
}

export interface PackOptions {
    /** How many blobs. */
    count: number
    /** The mean diameter of a blob at pressure 0, in mm. */
    size: number
    /** 0 = all blobs the same size, 1 = small and large ones mixed. */
    variety: number
    /** How many blobs lie behind each other. */
    depth: number
    /** 0..1: blows the blobs up, to twice their volume at 1. */
    pressure: number
    /** 0..1: how easily a blob gives way to weight, and how tightly it fits against its neighbours. */
    softness: number
    gravity: boolean
    gap: number
}

const RELAX_STEPS = 12
const SAMPLES_PER_BLOB = 60

/** The first `count` radii of the blobs, blown up, in mm. */
function radiiOf(o: PackOptions, frame: Size, count: number, random: () => number): number[] {
    const most = 0.55 * Math.min(frame.w, frame.h)
    const mean = (o.size / 2) * Math.cbrt(1 + o.pressure)
    return Array.from({ length: count }, () => Math.min(most, mean * (1 + 0.65 * o.variety * (2 * random() - 1))))
}

/**
 * About how many blobs fill the container, at least 1. Without weight they only press each other when they are blown up.
 * A pile sinks together, how far shows only in the simulation: this is a low start for `fillPage`.
 */
export function roughFit(o: PackOptions, frame: Size, random: () => number): number {
    const share = o.gravity ? 0.9 + 0.2 * o.pressure : 0.6 + 0.6 * o.pressure
    let room = share * frame.w * frame.h * o.depth * o.size
    const count = Math.max(1, Math.round(o.count))
    const over = radiiOf(o, frame, count, random).findIndex((r) => (room -= (4 / 3) * Math.PI * r ** 3) < 0)
    return over < 0 ? count : Math.max(1, over)
}

/**
 * Puts the blobs as balls in the page, a container `depth` blobs deep: they start spread out, then push each other and
 * the page edges away (and fall, with `gravity`) until they rest. A quick first pass: `soft.ts` then gives each ball a
 * skin.
 */
export function packBlobs(o: PackOptions, frame: Size, random: () => number): Packing {
    const box: Vec3 = [frame.w, frame.h, o.depth * o.size]
    const rest = radiiOf(o, frame, Math.max(1, Math.round(o.count)), random)
    const unit = rest.reduce((s, r) => s + r, 0) / rest.length

    const centers = spread(rest, box, random)
    settle(centers, rest, box, unit, o)
    return { centers, radii: rest, box, unit }
}

/** Centers spread out over the box: each one moves to the middle of its cell of the power diagram, step by step. */
function spread(rest: readonly number[], box: Vec3, random: () => number): Vec3[] {
    const n = rest.length
    const centers = Float64Array.from({ length: n * 3 }, (_, k) => random() * box[k % 3])
    const squares = Float64Array.from(rest, (r) => r ** 2)
    const sums = new Float64Array(n * 3)
    const counts = new Int32Array(n)
    for (let step = 0; step < RELAX_STEPS; step++) {
        sums.fill(0)
        counts.fill(0)
        for (let k = 0; k < Math.max(2000, n * SAMPLES_PER_BLOB); k++) {
            const x = random() * box[0]
            const y = random() * box[1]
            const z = random() * box[2]
            let best = 0
            let least = Infinity
            for (let i = 0; i < n; i++) {
                const dx = x - centers[i * 3]
                const dy = y - centers[i * 3 + 1]
                const dz = z - centers[i * 3 + 2]
                const d = dx * dx + dy * dy + dz * dz - squares[i]
                if (d < least) {
                    least = d
                    best = i
                }
            }
            sums[best * 3] += x
            sums[best * 3 + 1] += y
            sums[best * 3 + 2] += z
            counts[best]++
        }
        for (let k = 0; k < n * 3; k++) {
            const count = counts[Math.floor(k / 3)]
            if (count > 0) centers[k] = sums[k] / count
        }
    }
    return rest.map((_, i) => [centers[i * 3], centers[i * 3 + 1], centers[i * 3 + 2]])
}

/** Simulated time: enough to fall down the page and come to rest (1 = the time to fall about half a mean radius). */
const SETTLE_TIME = 40
const DRAG = 0.8

/**
 * Moves the centers until contact forces, drag and weight balance. Lengths are in mean radii (`unit`), the weight of a
 * mean ball is 1. A contact pushes back with its overlap, and harder the deeper it gets.
 */
function settle(centers: Vec3[], rest: readonly number[], box: Vec3, unit: number, o: PackOptions): void {
    const n = centers.length
    const stiffness = 160 * 0.04 ** o.softness
    const dt = 1 / Math.sqrt(60 * stiffness)
    const steps = Math.ceil(SETTLE_TIME / dt)
    const size = Float64Array.from(rest, (r) => r / unit)
    const mass = size.map((r) => r ** 3)
    // three values per ball
    const at = Float64Array.from(centers.flat())
    const speed = new Float64Array(n * 3)
    const force = new Float64Array(n * 3)
    // the summed stiffness of the contacts of each ball
    const grip = new Float64Array(n)
    const push = (overlap: number, r: number) => stiffness * r * r * overlap * (1 + 4 * (overlap / r) ** 2)
    const slope = (overlap: number, r: number) => stiffness * r * r * (1 + 12 * (overlap / r) ** 2)
    for (let step = 0; step < steps; step++) {
        force.fill(0)
        grip.fill(0)
        if (o.gravity) for (let i = 0; i < n; i++) force[i * 3 + 1] = mass[i]
        for (let i = 0; i < n; i++) {
            const ri = rest[i]
            const si = size[i]
            for (let axis = 0; axis < 3; axis++) {
                // a ball thicker than the container stays in the middle
                const r = Math.min(ri, box[axis] / 2)
                const low = (r - at[i * 3 + axis]) / unit
                const high = (at[i * 3 + axis] + r - box[axis]) / unit
                if (low > 0) {
                    force[i * 3 + axis] += push(low, si)
                    grip[i] += slope(low, si)
                }
                if (high > 0) {
                    force[i * 3 + axis] -= push(high, si)
                    grip[i] += slope(high, si)
                }
            }
            const x = at[i * 3]
            const y = at[i * 3 + 1]
            const z = at[i * 3 + 2]
            for (let j = i + 1; j < n; j++) {
                const dx = at[j * 3] - x
                const dy = at[j * 3 + 1] - y
                const dz = at[j * 3 + 2] - z
                const reach = ri + rest[j]
                const square = dx * dx + dy * dy + dz * dz
                if (square >= reach * reach) continue
                const d = Math.max(1e-6, Math.sqrt(square))
                const overlap = (reach - d) / unit
                const small = Math.min(si, size[j])
                const k = push(overlap, small) / d
                const s = slope(overlap, small)
                grip[i] += s
                grip[j] += s
                force[i * 3] -= k * dx
                force[i * 3 + 1] -= k * dy
                force[i * 3 + 2] -= k * dz
                force[j * 3] += k * dx
                force[j * 3 + 1] += k * dy
                force[j * 3 + 2] += k * dz
            }
        }
        for (let i = 0; i < n; i++) {
            const slow = 1 + DRAG * dt + (dt * dt * grip[i]) / mass[i]
            for (let axis = 0; axis < 3; axis++) {
                const k = i * 3 + axis
                // the grip in the divisor keeps a small ball between stiff contacts from bouncing; where the forces
                // balance it changes nothing. At most 2 mean radii per unit of time, so nothing jumps through a neighbour
                const next = (speed[k] + (dt * force[k]) / mass[i]) / slow
                speed[k] = Math.max(-2, Math.min(2, next))
                // the hardest squeeze against an edge leaves half a radius of room
                const room = Math.min(rest[i] / 2, box[axis] / 2)
                const to = at[k] + dt * speed[k] * unit
                at[k] = Math.max(room, Math.min(box[axis] - room, to))
                if (at[k] !== to) speed[k] = 0
            }
        }
    }
    centers.forEach((c, i) => c.splice(0, 3, at[i * 3], at[i * 3 + 1], at[i * 3 + 2]))
}

const FLOW_STEPS = 8

/**
 * A smooth bend of the whole frame, `amount` in 0..1: points drift along a noise field in small steps. The frame edges
 * stay in place, nothing folds over, and depth does not change, so hidden lines stay correct.
 */
export function wobbler(amount: number, spacing: number, frame: Size, seed: number): (line: number[]) => number[] {
    if (amount <= 0) return (line) => line
    const step = (amount * spacing * 0.7) / FLOW_STEPS
    const f = 0.8 / spacing
    const s = seed * 97.3
    // 0 on the frame edge, 1 from half a blob inward
    const hold = (v: number, size: number) => {
        const t = Math.min(1, Math.max(0, Math.min(v, size - v) / (spacing / 2)))
        return t * t * (3 - 2 * t)
    }
    return (line) => {
        const out = line.slice()
        for (let k = 0; k < out.length; k += 2) {
            let x = out[k]
            let y = out[k + 1]
            for (let i = 0; i < FLOW_STEPS; i++) {
                const vx = simplex3(x * f, y * f, s) * hold(x, frame.w)
                const vy = simplex3(x * f + 31.7, y * f, s + 11.3) * hold(y, frame.h)
                x += step * vx
                y += step * vy
            }
            out[k] = x
            out[k + 1] = y
        }
        return out
    }
}

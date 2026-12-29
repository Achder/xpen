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
    const point = (): Vec3 => [random() * box[0], random() * box[1], random() * box[2]]
    const centers = rest.map(point)
    for (let step = 0; step < RELAX_STEPS; step++) {
        const sums = centers.map(() => [0, 0, 0, 0])
        for (let k = 0; k < Math.max(2000, rest.length * SAMPLES_PER_BLOB); k++) {
            const [x, y, z] = point()
            let best = 0
            let least = Infinity
            for (let i = 0; i < centers.length; i++) {
                const c = centers[i]
                const d = (x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2 - rest[i] ** 2
                if (d < least) {
                    least = d
                    best = i
                }
            }
            const s = sums[best]
            s[0] += x
            s[1] += y
            s[2] += z
            s[3]++
        }
        sums.forEach((s, i) => {
            if (s[3] > 0) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]
        })
    }
    return centers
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
    const size = rest.map((r) => r / unit)
    const mass = size.map((r) => r ** 3)
    const speed = centers.map((): Vec3 => [0, 0, 0])
    const force = centers.map((): Vec3 => [0, 0, 0])
    // the summed stiffness of the contacts of each ball
    const grip = new Float64Array(n)
    const push = (overlap: number, r: number) => stiffness * r * r * overlap * (1 + 4 * (overlap / r) ** 2)
    const slope = (overlap: number, r: number) => stiffness * r * r * (1 + 12 * (overlap / r) ** 2)
    for (let step = 0; step < steps; step++) {
        for (let i = 0; i < n; i++) {
            const f = force[i]
            f[0] = 0
            f[1] = o.gravity ? mass[i] : 0
            f[2] = 0
            grip[i] = 0
        }
        for (let i = 0; i < n; i++) {
            const a = centers[i]
            for (let axis = 0; axis < 3; axis++) {
                // a ball thicker than the container stays in the middle
                const r = Math.min(rest[i], box[axis] / 2)
                const low = (r - a[axis]) / unit
                const high = (a[axis] + r - box[axis]) / unit
                for (const [overlap, sign] of [
                    [low, 1],
                    [high, -1],
                ]) {
                    if (overlap <= 0) continue
                    force[i][axis] += sign * push(overlap, size[i])
                    grip[i] += slope(overlap, size[i])
                }
            }
            for (let j = i + 1; j < n; j++) {
                const b = centers[j]
                const dx = b[0] - a[0]
                const dy = b[1] - a[1]
                const dz = b[2] - a[2]
                const reach = rest[i] + rest[j]
                const square = dx * dx + dy * dy + dz * dz
                if (square >= reach * reach) continue
                const d = Math.max(1e-6, Math.sqrt(square))
                const overlap = (reach - d) / unit
                const small = Math.min(size[i], size[j])
                const k = push(overlap, small) / d
                const s = slope(overlap, small)
                grip[i] += s
                grip[j] += s
                force[i][0] -= k * dx
                force[i][1] -= k * dy
                force[i][2] -= k * dz
                force[j][0] += k * dx
                force[j][1] += k * dy
                force[j][2] += k * dz
            }
        }
        for (let i = 0; i < n; i++) {
            const v = speed[i]
            for (let axis = 0; axis < 3; axis++) {
                // the grip in the divisor keeps a small ball between stiff contacts from bouncing; where the forces
                // balance it changes nothing. At most 2 mean radii per unit of time, so nothing jumps through a neighbour
                const next =
                    (v[axis] + (dt * force[i][axis]) / mass[i]) / (1 + DRAG * dt + (dt * dt * grip[i]) / mass[i])
                v[axis] = Math.max(-2, Math.min(2, next))
                // the hardest squeeze against an edge leaves half a radius of room
                const room = Math.min(rest[i] / 2, box[axis] / 2)
                const to = centers[i][axis] + dt * v[axis] * unit
                centers[i][axis] = Math.max(room, Math.min(box[axis] - room, to))
                if (centers[i][axis] !== to) v[axis] = 0
            }
        }
    }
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

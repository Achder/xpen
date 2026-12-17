import type { JobStats } from '@xpen/api-client/types'
import type { Geometry } from '@xpen/vector/geometry'

export interface StatsOptions {
    /** Pen-down speed. */
    speedMmPerS: number
    /** Absent: `speedMmPerS`. */
    penUpSpeedMmPerS?: number
    /** Absent: every move runs at `speedMmPerS` from start to end. */
    accelerationMmPerS2?: number
    penLiftSeconds: number
    /** Per pen-select command (one per pen change plus the final return); absent: 0. */
    penSelectSeconds?: number
    start?: [number, number]
}

/** Seconds for one straight move that starts and ends at rest: accelerate, cruise at `v` if reached, brake. */
export function moveSeconds(distanceMm: number, v: number, acceleration: number): number {
    if (!(distanceMm > 0)) return 0
    if (distanceMm < (v * v) / acceleration) return 2 * Math.sqrt(distanceMm / acceleration)
    return distanceMm / v + v / acceleration
}

// Total pen-up travel in geometry order, from `start` to the first point, then end-to-start between polylines.
export function penUpDistance(g: Geometry, start: [number, number] = [0, 0]): number {
    let x = start[0]
    let y = start[1]
    let total = 0
    for (const { points } of g) {
        if (points.length < 2) continue
        total += Math.hypot(points[0] - x, points[1] - y)
        x = points[points.length - 2]
        y = points[points.length - 1]
    }
    return total
}

// Times every move separately: a plotter stops at each vertex, so many short moves take far longer than their
// length at full speed suggests.
export function computeStats(g: Geometry, opts: StatsOptions): JobStats {
    const v = opts.speedMmPerS
    const vUp = opts.penUpSpeedMmPerS ?? v
    const acc = opts.accelerationMmPerS2 ?? Infinity
    let penDownMm = 0
    let seconds = 0
    let [x, y] = opts.start ?? [0, 0]
    let pen: number | undefined
    let penSelects = 0
    for (const { pen: p, points } of g) {
        if (points.length < 2) continue
        if (p !== pen) {
            penSelects++
            pen = p
        }
        seconds += moveSeconds(Math.hypot(points[0] - x, points[1] - y), vUp, acc)
        for (let i = 2; i + 1 < points.length; i += 2) {
            const d = Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
            penDownMm += d
            seconds += moveSeconds(d, v, acc)
        }
        x = points[points.length - 2]
        y = points[points.length - 1]
    }
    if (penSelects > 0) penSelects++ // returning the pen at the end
    const segments = g.length
    seconds += segments * opts.penLiftSeconds + penSelects * (opts.penSelectSeconds ?? 0)
    return {
        penDownMm,
        penUpMm: penUpDistance(g, opts.start ?? [0, 0]),
        segments,
        estimatedSeconds: seconds,
    }
}

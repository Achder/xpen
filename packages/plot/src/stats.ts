import type { JobStats } from '@xpen/api-client/types'
import { polylineLength, type Geometry } from '@xpen/vector/geometry'

export interface StatsOptions {
    speedMmPerS: number
    penLiftSeconds: number
    start?: [number, number]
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

export function computeStats(g: Geometry, opts: StatsOptions): JobStats {
    let penDownMm = 0
    for (const { points } of g) penDownMm += polylineLength(points)
    const penUpMm = penUpDistance(g, opts.start ?? [0, 0])
    const segments = g.length
    return {
        penDownMm,
        penUpMm,
        segments,
        estimatedSeconds: (penDownMm + penUpMm) / opts.speedMmPerS + segments * opts.penLiftSeconds,
    }
}

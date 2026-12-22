import type { Size } from '@xpen/vector/types'

/** The edges that close a row into the area below it, down past the frame: from the row's last point to its first. */
export function edgesBelow(points: readonly number[], frame: Size): number[] {
    let maxY = frame.h
    for (let k = 1; k < points.length; k += 2) maxY = Math.max(maxY, points[k])
    const floor = maxY + 1
    const n = points.length
    return [points[n - 2], points[n - 1], points[n - 2], floor, points[0], floor, points[0], points[1]]
}

/** The area below a row, down past the frame: what the row hides of the rows behind it. */
export function areaBelow(points: readonly number[], frame: Size): number[] {
    return [...points, ...edgesBelow(points, frame).slice(2)]
}

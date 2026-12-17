// Internal helpers on flat [x0, y0, x1, y1, ...] point lists. Not part of the public barrel.

import simplify from 'simplify-js'

/**
 * A multi-point list whose points are all identical is real ink (stipple SVGs draw dots as
 * `M x y L x y`), so it collapses to a single dot. Any other list is returned unchanged.
 */
export function collapseZeroLength(points: number[]): number[] {
    if (points.length <= 2) return points
    for (let i = 2; i + 1 < points.length; i += 2) {
        if (points[i] !== points[0] || points[i + 1] !== points[1]) return points
    }
    return [points[0], points[1]]
}

/** Ramer-Douglas-Peucker: drops vertices within `tolerance` of the simplified line. Keeps both ends. */
export function simplified(points: number[], tolerance: number): number[] {
    if (points.length <= 4) return points
    const pts = []
    for (let i = 0; i + 1 < points.length; i += 2) pts.push({ x: points[i], y: points[i + 1] })
    const out: number[] = []
    for (const p of simplify(pts, tolerance, true)) out.push(p.x, p.y)
    return out
}

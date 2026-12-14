import { flattenEllipse } from '@xpen/vector/geometry'

export const ELLIPSE_TOLERANCE_MM = 0.05
/** Longest chord. The tolerance alone gives ~9 mm chords on a large ring, which plot as visible facets. */
export const ELLIPSE_MAX_SEGMENT_MM = 1

/**
 * Closed ring for an ellipse, or null when it is degenerate (a radius <= 0) or any value is not finite. A draft may
 * pass a coarser `tolerance` and `maxSegment`.
 */
export function ellipseOutline(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rotationDeg: number,
    tolerance = ELLIPSE_TOLERANCE_MM,
    maxSegment = ELLIPSE_MAX_SEGMENT_MM
): number[] | null {
    if (![cx, cy, rx, ry, rotationDeg].every(Number.isFinite) || !(rx > 0 && ry > 0)) {
        return null
    }
    return flattenEllipse(cx, cy, rx, ry, rotationDeg, tolerance, maxSegment)
}

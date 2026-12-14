import type { Limits } from '@xpen/api-client/types'
import type { Rect } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import { apply, invert, type Matrix } from './affine'
import { sheetToDevice } from './frames'

const EPS = 1e-9
const SHRINK_MM = 0.1
const MAX_ITERATIONS = 1000

/**
 * The four hard-clip corners mapped back into sheet mm, as a flat `[x0, y0, …]` list.
 * Order follows the limits corners (xmin,ymin), (xmax,ymin), (xmax,ymax), (xmin,ymax),
 * so it is a convex quadrilateral (a parallelogram for any affine calibration).
 */
export function reachablePolygon(limits: Limits, calibration: Matrix, sheet: Size): number[] {
    const inv = invert(sheetToDevice(calibration, sheet.h))
    const corners: [number, number][] = [
        [limits.xmin, limits.ymin],
        [limits.xmax, limits.ymin],
        [limits.xmax, limits.ymax],
        [limits.xmin, limits.ymax],
    ]
    return corners.flatMap(([x, y]) => apply(inv, x, y))
}

function insideConvex(poly: number[], x: number, y: number): boolean {
    let sign = 0
    const n = poly.length / 2
    for (let i = 0; i < n; i++) {
        const ax = poly[2 * i]
        const ay = poly[2 * i + 1]
        const bx = poly[2 * ((i + 1) % n)]
        const by = poly[2 * ((i + 1) % n) + 1]
        const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
        if (Math.abs(cross) <= EPS) continue
        const s = Math.sign(cross)
        if (sign === 0) sign = s
        else if (s !== sign) return false
    }
    return true
}

/**
 * A conservative inscribed axis-aligned rectangle (in sheet mm) inside both the reachable area and the
 * sheet inset by `marginMm`, or `null` when there is none.
 */
export function reachableRect(limits: Limits, calibration: Matrix, sheet: Size, marginMm: number): Rect | null {
    const poly = reachablePolygon(limits, calibration, sheet)
    const xs = [poly[0], poly[2], poly[4], poly[6]].sort((a, b) => a - b)
    const ys = [poly[1], poly[3], poly[5], poly[7]].sort((a, b) => a - b)
    let x0 = Math.max(xs[1], marginMm)
    let x1 = Math.min(xs[2], sheet.w - marginMm)
    let y0 = Math.max(ys[1], marginMm)
    let y1 = Math.min(ys[2], sheet.h - marginMm)

    for (let i = 0; i <= MAX_ITERATIONS; i++) {
        if (x1 <= x0 || y1 <= y0) return null
        const ok = [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
        ].every(([x, y]) => insideConvex(poly, x, y))
        if (ok) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
        x0 += SHRINK_MM
        y0 += SHRINK_MM
        x1 -= SHRINK_MM
        y1 -= SHRINK_MM
    }
    return null
}

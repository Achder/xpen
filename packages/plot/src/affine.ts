/**
 * Affine matrices in SVG `matrix()` order `[a, b, c, d, e, f]`:
 *   x' = a·x + c·y + e
 *   y' = b·x + d·y + f
 * The calibration matrix maps registration mm to device units.
 */
export type Matrix = [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** A calibration cannot be solved or inverted (collinear points, singular matrix). */
export class CalibrationError extends Error {
    name = 'CalibrationError'
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** Result applies `n` first, then `m`. */
export function multiply(m: Matrix, n: Matrix): Matrix {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ]
}

export function invert(m: Matrix): Matrix {
    const [a, b, c, d, e, f] = m
    const det = a * d - b * c
    if (Math.abs(det) < 1e-12) throw new CalibrationError('singular matrix')
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** `measured` is in registration mm, `device` in plotter units. */
export interface PointPair {
    measured: [number, number]
    device: [number, number]
}

/** Exact affine through three point pairs (registration mm -> device units). */
export function solveAffine(pairs: [PointPair, PointPair, PointPair]): Matrix {
    const [p, q, r] = pairs
    const [x1, y1] = p.measured
    const [x2, y2] = q.measured
    const [x3, y3] = r.measured
    const scale = Math.max(1, ...pairs.flatMap((pr) => [Math.abs(pr.measured[0]), Math.abs(pr.measured[1])]))
    // Determinant of the system [[x1,y1,1],[x2,y2,1],[x3,y3,1]].
    const det = x1 * (y2 - y3) - y1 * (x2 - x3) + (x2 * y3 - x3 * y2)
    if (Math.abs(det) < 1e-9 * scale * scale) throw new CalibrationError('collinear points')
    // Cramer's rule for [coef_x, coef_y, offset] given the three right-hand-side values.
    const solve = (v1: number, v2: number, v3: number): [number, number, number] => [
        (v1 * (y2 - y3) - y1 * (v2 - v3) + (v2 * y3 - v3 * y2)) / det,
        (x1 * (v2 - v3) - v1 * (x2 - x3) + (x2 * v3 - x3 * v2)) / det,
        (x1 * (y2 * v3 - y3 * v2) - y1 * (x2 * v3 - x3 * v2) + v1 * (x2 * y3 - x3 * y2)) / det,
    ]
    const [a, c, e] = solve(p.device[0], q.device[0], r.device[0])
    const [b, d, f] = solve(p.device[1], q.device[1], r.device[1])
    return [a, b, c, d, e, f]
}

export interface AffineDiagnostics {
    scaleX: number
    scaleY: number
    skewDeg: number
    rotationDeg: number
    /** True when the determinant is negative (orientation reversing). */
    mirrored: boolean
    plausible: boolean
}

export function diagnose(m: Matrix, unitsPerMm: number): AffineDiagnostics {
    const [a, b, c, d] = m
    const scaleX = Math.hypot(a, b)
    const scaleY = Math.hypot(c, d)
    const dot = a * c + b * d
    const cross = a * d - b * c
    const angleDeg = (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI
    const skewDeg = angleDeg - 90
    const rotationDeg = (Math.atan2(b, a) * 180) / Math.PI
    const plausible =
        Math.abs(scaleX / unitsPerMm - 1) <= 0.03 && Math.abs(scaleY / unitsPerMm - 1) <= 0.03 && Math.abs(skewDeg) <= 1
    return { scaleX, scaleY, skewDeg, rotationDeg, mirrored: cross < 0, plausible }
}

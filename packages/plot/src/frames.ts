/**
 * Coordinate frames:
 * - Sheet mm: origin top-left of the sheet, x right, y down (SVG).
 * - Registration mm: origin at paper left edge x bottom edge, x right, y up.
 * - Device units: plotter integers.
 */
import { multiply, type Matrix } from './affine'

/** Sheet mm -> registration mm: `(x, sheetH - y)`. */
export function sheetToRegistration(sheetHeightMm: number): Matrix {
    return [1, 0, 0, -1, 0, sheetHeightMm]
}

/** Sheet mm -> device units, given the registration -> device calibration. */
export function sheetToDevice(calibration: Matrix, sheetHeightMm: number): Matrix {
    return multiply(calibration, sheetToRegistration(sheetHeightMm))
}

import type { Limits, PlotterInstance } from '@xpen/api-client'
import {
    CalibrationError,
    diagnose,
    reachableRect,
    solveAffine,
    verificationGeometry,
    type AffineDiagnostics,
    type Matrix,
} from '@xpen/plot'
import { parseMm } from '../../../lib/numbers'

/** Registration mm: `[fromLeft, fromBottom]` per cross. */
export type Measured = [[number, number], [number, number], [number, number]]

const FIELD_ERROR = 'Enter a number in mm'
const COLLINEAR = 'The three crosses look like they are in a line. Check the measurements.'

/** `inputs`: 6 strings in order cross 1 left, cross 1 bottom, cross 2 left, …; values or per-field errors. */
export function parseMeasurements(inputs: string[]): { values: Measured } | { errors: (string | null)[] } {
    const parsed = inputs.map(parseMm)
    if (parsed.some((v) => v === null)) return { errors: parsed.map((v) => (v === null ? FIELD_ERROR : null)) }
    const n = parsed as number[]
    return {
        values: [
            [n[0], n[1]],
            [n[2], n[3]],
            [n[4], n[5]],
        ],
    }
}

export type SolveResult = { matrix: Matrix; diagnostics: AffineDiagnostics } | { error: string }

/** Solves registration mm → device units from the three measured crosses and their device targets. */
export function solveCalibration(targets: [number, number][], measured: Measured, unitsPerMm: number): SolveResult {
    try {
        const matrix = solveAffine([
            { measured: measured[0], device: targets[0] },
            { measured: measured[1], device: targets[1] },
            { measured: measured[2], device: targets[2] },
        ])
        return { matrix, diagnostics: diagnose(matrix, unitsPerMm) }
    } catch (e) {
        if (e instanceof CalibrationError) return { error: COLLINEAR }
        throw e
    }
}

/** Replaces (or appends) the calibration for `paperMode`; other modes are untouched. */
export function upsertCalibration(
    instance: PlotterInstance,
    paperMode: string,
    matrix: Matrix,
    now: Date
): PlotterInstance {
    const calibration = { paperMode, matrix: [...matrix] as Matrix, createdAt: now.toISOString() }
    const exists = instance.calibrations.some((c) => c.paperMode === paperMode)
    const calibrations = exists
        ? instance.calibrations.map((c) => (c.paperMode === paperMode ? calibration : c))
        : [...instance.calibrations, calibration]
    return { ...instance, calibrations }
}

export interface VerifyPlan {
    /** Sheet mm. */
    area: { x: number; y: number; w: number; h: number }
    rulerMm: { h: number; v: number }
    /** Where the rectangle's left and bottom edges should land, measured from the paper's edges. */
    expected: { leftMm: number; bottomMm: number }
}

export function planVerification(
    limits: Limits,
    matrix: Matrix,
    sheet: { w: number; h: number },
    marginMm: number
): VerifyPlan {
    const area = reachableRect(limits, matrix, sheet, marginMm)
    if (!area) throw new RangeError('No reachable area at this margin')
    let rulerMm: VerifyPlan['rulerMm']
    try {
        rulerMm = verificationGeometry(area).rulerMm
    } catch (e) {
        if (e instanceof RangeError) {
            throw new RangeError('The reachable area at this margin is too small for the verification drawing')
        }
        throw e
    }
    return { area, rulerMm, expected: { leftMm: area.x, bottomMm: sheet.h - (area.y + area.h) } }
}

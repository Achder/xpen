import { describe, expect, it } from 'vitest'
import {
    apply,
    CalibrationError,
    diagnose,
    invert,
    multiply,
    solveAffine,
    type Matrix,
    type PointPair,
} from '../src/affine'
import { A4_MATRIX } from './fixtures'

const SKEWED: Matrix = [38, 3, -2, 41, 100, -50]

function pairsFor(m: Matrix, pts: [number, number][]): [PointPair, PointPair, PointPair] {
    return pts.map((p) => ({ measured: p, device: apply(m, p[0], p[1]) })) as [PointPair, PointPair, PointPair]
}

describe('affine', () => {
    it('apply_reference_matrix', () => {
        const [x0, y0] = apply(A4_MATRIX, 222, 10)
        expect(x0).toBeCloseTo(0, 9)
        expect(y0).toBeCloseTo(0, 9)
        const [x1, y1] = apply(A4_MATRIX, 29, 10)
        expect(x1).toBeCloseTo(0, 9)
        expect(y1).toBeCloseTo(7720, 9)
    })

    it('invert_roundtrip', () => {
        for (const m of [A4_MATRIX, SKEWED]) {
            const [x, y] = apply(m, 12.3, 45.6)
            const [bx, by] = apply(invert(m), x, y)
            expect(bx).toBeCloseTo(12.3, 9)
            expect(by).toBeCloseTo(45.6, 9)
        }
        expect(() => invert([1, 2, 2, 4, 0, 0])).toThrow(/singular/)
        expect(() => invert([1, 2, 2, 4, 0, 0])).toThrow(CalibrationError)
    })

    it('multiply_order', () => {
        const [ax, ay] = apply(multiply(A4_MATRIX, SKEWED), 7, 9)
        const [bx, by] = apply(A4_MATRIX, ...apply(SKEWED, 7, 9))
        expect(ax).toBeCloseTo(bx, 9)
        expect(ay).toBeCloseTo(by, 9)
    })

    it('solve_recovers_reference', () => {
        const m = solveAffine(
            pairsFor(A4_MATRIX, [
                [40, 30],
                [190, 40],
                [60, 260],
            ])
        )
        m.forEach((v, i) => expect(Math.abs(v - A4_MATRIX[i]!)).toBeLessThan(1e-9))
    })

    it('solve_rejects_collinear_points', () => {
        expect(() =>
            solveAffine(
                pairsFor(A4_MATRIX, [
                    [0, 0],
                    [10, 10],
                    [20, 20],
                ])
            )
        ).toThrow(/collinear/)
        expect(() =>
            solveAffine(
                pairsFor(A4_MATRIX, [
                    [0, 0],
                    [10, 10],
                    [20, 20],
                ])
            )
        ).toThrow(CalibrationError)
        expect(new CalibrationError('x').name).toBe('CalibrationError')
    })

    it('diagnostics_reference_is_plausible', () => {
        const d = diagnose(A4_MATRIX, 40)
        expect(d.scaleX).toBeCloseTo(40, 9)
        expect(d.scaleY).toBeCloseTo(40, 9)
        expect(d.skewDeg).toBeCloseTo(0, 9)
        expect(d.mirrored).toBe(false)
        expect(d.plausible).toBe(true)
    })

    it('diagnostics_detects_mirror', () => {
        expect(diagnose([40, 0, 0, -40, 0, 0], 40).mirrored).toBe(true)
    })

    it('diagnostics_flags_swapped_measurements', () => {
        const pairs = pairsFor(A4_MATRIX, [
            [40, 30],
            [190, 40],
            [60, 260],
        ])
        pairs[1] = { ...pairs[1], measured: [pairs[1].measured[1], pairs[1].measured[0]] }
        expect(diagnose(solveAffine(pairs), 40).plausible).toBe(false)
    })
})

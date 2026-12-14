import { expect, test } from 'vitest'
import { reachableRect, type Matrix } from '@xpen/plot'
import { fakePlotter } from '../../../test/fake-client'
import { parseMeasurements, planVerification, solveCalibration, upsertCalibration } from './wizard'

const TARGETS: [number, number][] = [
    [1000, 1000],
    [10080, 1000],
    [1000, 6720],
]
const A4_LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]
const A4_SHEET = { w: 210, h: 297 }

test('parseMeasurements accepts comma decimals and flags bad fields', () => {
    expect(parseMeasurements(['197', '35', '197', '262', '54', '35'])).toEqual({
        values: [
            [197, 35],
            [197, 262],
            [54, 35],
        ],
    })
    expect(parseMeasurements(['196,5', '35', '197', '262', '54', '35'])).toMatchObject({
        values: [
            [196.5, 35],
            [197, 262],
            [54, 35],
        ],
    })
    expect(parseMeasurements(['197', '35 mm', '197', '262', '54', '35'])).toMatchObject({
        values: [
            [197, 35],
            [197, 262],
            [54, 35],
        ],
    })
    expect(parseMeasurements(['197', '', 'x', '262', '54', '35'])).toEqual({
        errors: [null, 'Enter a number in mm', 'Enter a number in mm', null, null, null],
    })
})

test('solveCalibration recovers the A4 matrix', () => {
    const r = solveCalibration(
        TARGETS,
        [
            [197, 35],
            [197, 262],
            [54, 35],
        ],
        40
    )
    if (!('matrix' in r)) throw new Error(`expected a matrix, got ${JSON.stringify(r)}`)
    r.matrix.forEach((v, i) => expect(v).toBeCloseTo(A4_MATRIX[i], 6))
    expect(r.diagnostics.plausible).toBe(true)
    expect(r.diagnostics.mirrored).toBe(false)
})

test('a typo makes the calibration implausible', () => {
    const r = solveCalibration(
        TARGETS,
        [
            [197, 35],
            [197, 297],
            [54, 35],
        ],
        40
    )
    if (!('diagnostics' in r)) throw new Error(`expected diagnostics, got ${JSON.stringify(r)}`)
    expect(r.diagnostics.plausible).toBe(false)
})

test('collinear measurements give a readable error', () => {
    expect(
        solveCalibration(
            TARGETS,
            [
                [10, 10],
                [20, 20],
                [30, 30],
            ],
            40
        )
    ).toEqual({ error: 'The three crosses look like they are in a line. Check the measurements.' })
})

test('upsertCalibration replaces only the matching paper mode', () => {
    const now = new Date('2026-11-18T10:00:00Z')
    const a3 = { paperMode: 'a3', matrix: [1, 0, 0, 1, 0, 0] as Matrix, createdAt: '2026-01-01T00:00:00Z' }
    const old = { paperMode: 'a4', matrix: [40, 0, 0, 40, 0, 0] as Matrix, createdAt: '2026-01-01T00:00:00Z' }
    const instance = fakePlotter({ calibrations: [a3, old] })

    const replaced = upsertCalibration(instance, 'a4', A4_MATRIX, now)
    expect(replaced.calibrations).toEqual([
        a3,
        { paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-11-18T10:00:00.000Z' },
    ])
    expect(instance.calibrations).toEqual([a3, old])
    expect(replaced.name).toBe(instance.name)

    const appended = upsertCalibration(fakePlotter({ calibrations: [a3] }), 'a4', A4_MATRIX, now)
    expect(appended.calibrations).toEqual([
        a3,
        { paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-11-18T10:00:00.000Z' },
    ])
})

test('planVerification on A4 with 15 mm margin', () => {
    const area = reachableRect(A4_LIMITS, A4_MATRIX, A4_SHEET, 15)!
    const plan = planVerification(A4_LIMITS, A4_MATRIX, A4_SHEET, 15)
    expect(plan.area).toEqual(area)
    expect(plan.expected.leftMm).toBe(area.x)
    expect(plan.expected.bottomMm).toBeCloseTo(297 - (area.y + area.h), 9)
    expect(plan.expected.leftMm).toBeCloseTo(29, 6)
    expect(plan.expected.bottomMm).toBeCloseTo(15, 6)
    expect(plan.rulerMm).toEqual({ h: 100, v: 100 })
})

test('planVerification without a reachable area throws', () => {
    expect(() => planVerification(A4_LIMITS, A4_MATRIX, A4_SHEET, 106)).toThrow(
        new RangeError('No reachable area at this margin')
    )
})

test('planVerification explains an area too small for the rulers', () => {
    expect(() => planVerification(A4_LIMITS, A4_MATRIX, A4_SHEET, 100)).toThrow(
        new RangeError('The reachable area at this margin is too small for the verification drawing')
    )
})

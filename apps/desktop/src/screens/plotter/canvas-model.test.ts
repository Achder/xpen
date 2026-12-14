import { expect, test } from 'vitest'
import { reachablePolygon, type Matrix } from '@xpen/plot'
import { canvasModel } from './canvas-model'

const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]
const A4_LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
const SHEET = { w: 210, h: 297 }

function expectPair(actual: [number, number] | null | undefined, expected: [number, number]) {
    expect(actual).not.toBeNull()
    expect(actual![0]).toBeCloseTo(expected[0], 6)
    expect(actual![1]).toBeCloseTo(expected[1], 6)
}

test('sheet frame maps pen and targets through the calibration', () => {
    const m = canvasModel({
        sheet: SHEET,
        marginMm: 15,
        limits: A4_LIMITS,
        unitsPerMm: 40,
        calibration: A4_MATRIX,
        position: { x: 1000, y: 1000 },
        targets: [[10080, 1000]],
    })
    expect(m.frame).toBe('sheet')
    // paper 0..210 ∪ hard clip 29..222 (12 mm past the right edge) × 0..297, padded 10
    expect(m.viewBox).toEqual([-10, -10, 242, 317])
    expectPair(m.pen, [197, 262])
    expectPair(m.targets[0], [197, 35])
    expect(m.hardClip).toEqual(reachablePolygon(A4_LIMITS, A4_MATRIX, SHEET))
    expect(m.paper).toEqual({ x: 0, y: 0, w: 210, h: 297 })
    expect(m.safe).not.toBeNull()
})

test('device frame without calibration', () => {
    const m = canvasModel({
        sheet: SHEET,
        marginMm: 15,
        limits: A4_LIMITS,
        unitsPerMm: 40,
        calibration: null,
        position: { x: 1000, y: 1000 },
        targets: [[0, 7720]],
    })
    expect(m.frame).toBe('device')
    expect(m.viewBox).toEqual([-10, -10, 297, 213])
    expect(m.pen).toEqual([25, 168])
    expect(m.targets).toEqual([[0, 0]])
    expect(m.hardClip).toEqual([0, 0, 277, 0, 277, 193, 0, 193])
    expect(m.paper).toBeNull()
    expect(m.safe).toBeNull()
})

test('no limits gives frame none', () => {
    const m = canvasModel({
        sheet: SHEET,
        marginMm: 15,
        limits: null,
        unitsPerMm: 40,
        calibration: A4_MATRIX,
        position: { x: 1, y: 1 },
    })
    expect(m.frame).toBe('none')
    expect(m.hardClip).toBeNull()
    expect(m.pen).toBeNull()
    expect(m.targets).toEqual([])
})

test('pen is null without a position', () => {
    const m = canvasModel({
        sheet: SHEET,
        marginMm: 15,
        limits: A4_LIMITS,
        unitsPerMm: 40,
        calibration: null,
        position: null,
    })
    expect(m.pen).toBeNull()
})

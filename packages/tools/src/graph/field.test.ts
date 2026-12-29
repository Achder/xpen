import { expect, it } from 'vitest'
import { draftPrepare } from '../draft'
import { FULL_TOLERANCE, millimetres, sheetSize, shortSides, toleranceFor, workBudget, type Places } from './field'

it('short sides', () => {
    const middle = { x: Float64Array.of(0.5), y: Float64Array.of(0.5), z: new Float64Array(1), rows: 1 }
    const inShortSides = (w: number, h: number) => {
        const { x, y } = shortSides({ ...middle, ...sheetSize({ w, h }), frame: { w, h } })
        return [x[0], y[0]]
    }
    const long = 267 / 180 / 2
    expect(inShortSides(180, 267)).toEqual([0.5, expect.closeTo(long, 12)])
    expect(inShortSides(267, 180)).toEqual([expect.closeTo(long, 12), 0.5])

    // exact positions of the source are not calculated again
    const exact: Places = {
        ...middle,
        ...sheetSize({ w: 180, h: 267 }),
        frame: { w: 180, h: 267 },
        shortX: Float64Array.of(3),
        shortY: Float64Array.of(4),
    }
    expect(shortSides(exact).x).toBe(exact.shortX)
    expect(shortSides(exact).y).toBe(exact.shortY)
})

it('places in mm', () => {
    const frame = { w: 180, h: 267 }
    const middle: Places = {
        x: Float64Array.of(0.5),
        y: Float64Array.of(0.5),
        z: new Float64Array(1),
        rows: 1,
        ...sheetSize(frame),
        frame,
    }
    const { x, y } = millimetres(middle)
    expect([x[0], y[0]]).toEqual([90, 133.5])

    // exact positions of the source are not calculated again
    const exact: Places = { ...middle, mmX: Float64Array.of(3), mmY: Float64Array.of(4) }
    expect(millimetres(exact).x).toBe(exact.mmX)
    expect(millimetres(exact).y).toBe(exact.mmY)
})

it('a draft leaves out half a millimetre, but is never finer than the full result', () => {
    const draft = (reach: number) => draftPrepare(() => toleranceFor(reach)).value
    expect(draft(10)).toBe(0.05)
    // the work is counted at the full tolerance: a finer draft would calculate more than was counted
    expect(draft(1e9)).toBe(FULL_TOLERANCE)
    expect(toleranceFor(10)).toBe(FULL_TOLERANCE)
})

it('kept points have a limit of their own', () => {
    const refused = 'too many points'
    const spend = workBudget()
    // points that are not kept do not count
    spend(1, 9_000_000)
    spend(1, 5_000_000, 5_000_000)
    spend(0, 5_000_000, 5_000_000)
    expect(() => spend(0, 1, 1)).toThrow(refused)
    for (const kept of [NaN, Infinity]) expect(() => workBudget()(0, 1, kept)).toThrow(refused)
})

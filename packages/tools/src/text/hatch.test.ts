import { describe, expect, it } from 'vitest'
import { hatch, MAX_LINES, TOO_LARGE } from './hatch'

const square = (x0: number, y0: number, s: number, clockwise = true): number[] =>
    clockwise
        ? [x0, y0, x0 + s, y0, x0 + s, y0 + s, x0, y0 + s, x0, y0]
        : [x0, y0, x0, y0 + s, x0 + s, y0 + s, x0 + s, y0, x0, y0]

describe('hatch', () => {
    it('fills a square with horizontal rows spanning its width', () => {
        const rows = hatch([square(0, 0, 10)], 1, 0)
        expect(rows).toHaveLength(10)
        for (const r of rows) {
            expect(Math.min(r[0], r[2])).toBeCloseTo(0)
            expect(Math.max(r[0], r[2])).toBeCloseTo(10)
            expect(r[1]).toBeCloseTo(r[3])
        }
    })

    it('zigzags: every other row runs the other way', () => {
        const rows = hatch([square(0, 0, 10)], 1, 0)
        expect(rows[0][0]).toBeLessThan(rows[0][2])
        expect(rows[1][0]).toBeGreaterThan(rows[1][2])
    })

    it('leaves a hole wound the other way empty (nonzero rule)', () => {
        const rows = hatch([square(0, 0, 10), square(3, 3, 4, false)], 1, 0)
        // rows through the hole split into two spans
        const middle = rows.filter((r) => r[1] > 3 && r[1] < 7)
        expect(middle).toHaveLength(8)
        for (const r of middle) expect(Math.abs(r[2] - r[0])).toBeCloseTo(3)
    })

    it('fills overlapping contours wound the same way once', () => {
        const rows = hatch([square(0, 0, 10), square(5, 0, 10)], 1, 0)
        expect(rows).toHaveLength(10)
        for (const r of rows) expect(Math.abs(r[2] - r[0])).toBeCloseTo(15)
    })

    it('keeps every point inside the shape at any angle', () => {
        for (const angle of [30, 45, 90, 135]) {
            const rows = hatch([square(0, 0, 10)], 0.7, angle)
            expect(rows.length).toBeGreaterThan(5)
            for (const v of rows.flat()) {
                expect(v).toBeGreaterThan(-1e-9)
                expect(v).toBeLessThan(10 + 1e-9)
            }
        }
    })

    it('draws nothing for no contours or a zero spacing', () => {
        expect(hatch([], 1, 0)).toEqual([])
        expect(hatch([square(0, 0, 10)], 0, 0)).toEqual([])
    })
})

it('uses evenodd for holes wound the same way', () => {
    const rows = hatch([square(0, 0, 10), square(3, 3, 4)], 1, 0, 'evenodd')
    expect(rows.filter((r) => r[1] > 3 && r[1] < 7)).toHaveLength(8)
    expect(hatch([square(0, 0, 10), square(3, 3, 4)], 1, 0)).toHaveLength(10)
})

it('bounds work for extreme imported coordinates and spacing', () => {
    expect(() => hatch([square(0, 0, 1e12)], 0.3, 0)).toThrow('Hatch is too large')
    expect(hatch([square(0, 0, 10)], Infinity, 0)).toEqual([])
    expect(hatch([square(0, 0, 10)], 1, NaN)).toEqual([])
})

describe('hatch line limit of one call', () => {
    // Straight vertical teeth: each row crosses every tooth, so it gives one line per tooth.
    const comb = (teeth: number, height: number) =>
        Array.from({ length: teeth }, (_, i) => [i, 0, i + 0.5, 0, i + 0.5, height, i, height, i, 0])

    it('stops a shape that would give millions of lines', () => {
        // 890 rows x 5,500 teeth, about 4.9 million lines, inside the default work limit
        expect(() => hatch(comb(5500, 267), 0.3, 0)).toThrow(TOO_LARGE)
    })

    it('returns a result of exactly the allowed size', () => {
        expect(hatch(comb(10_000, 100), 1, 0)).toHaveLength(MAX_LINES)
    })
})

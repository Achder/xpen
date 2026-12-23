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

it('takes crossings and rows from the budget', () => {
    // 10 rows, each across the two upright edges of the square
    const budget = { left: 100 }
    expect(hatch([square(0, 0, 10)], 1, 0, 'nonzero', budget)).toHaveLength(10)
    expect(budget.left).toBe(100 - 20 - 10)
    expect(() => hatch([square(0, 0, 10)], 1, 0, 'nonzero', { left: 29 })).toThrow(TOO_LARGE)
})

describe('hatch line limit of one call', () => {
    // Straight vertical teeth: each row crosses every tooth, so it gives one line per tooth.
    const comb = (teeth: number, height: number) =>
        Array.from({ length: teeth }, (_, i) => [i, 0, i + 0.5, 0, i + 0.5, height, i, height, i, 0])

    it('stops a shape that would give millions of lines', () => {
        // 890 rows x 5,500 teeth, about 4.9 million lines, with a budget far above its 9.8 million crossings
        expect(() => hatch(comb(5500, 267), 0.3, 0, 'nonzero', { left: 1e9 })).toThrow(TOO_LARGE)
    })

    it('returns a result of exactly the allowed size', () => {
        expect(hatch(comb(10_000, 100), 1, 0)).toHaveLength(MAX_LINES)
    })
})

describe('hatch rows', () => {
    type Rule = 'nonzero' | 'evenodd'

    /** The reference: scans every edge in every row, without the limits. */
    function scanHatch(contours: number[][], spacing: number, angleDeg: number, rule: Rule): number[][] {
        const rad = (angleDeg * Math.PI) / 180
        const cos = Math.cos(rad)
        const sin = Math.sin(rad)
        const edges: number[] = []
        let vMin = Infinity
        let vMax = -Infinity
        for (const c of contours) {
            for (let i = 0; i + 3 < c.length; i += 2) {
                const v0 = -c[i] * sin + c[i + 1] * cos
                const v1 = -c[i + 2] * sin + c[i + 3] * cos
                if (v0 === v1) continue
                edges.push(c[i] * cos + c[i + 1] * sin, v0, c[i + 2] * cos + c[i + 3] * sin, v1)
                vMin = Math.min(vMin, v0, v1)
                vMax = Math.max(vMax, v0, v1)
            }
        }
        if (edges.length === 0) return []
        const out: number[][] = []
        const hits: { u: number; w: number }[] = []
        let row = 0
        for (let v = (Math.floor(vMin / spacing) + 0.5) * spacing; v < vMax; v += spacing, row++) {
            hits.length = 0
            for (let e = 0; e < edges.length; e += 4) {
                const [u0, v0, u1, v1] = [edges[e], edges[e + 1], edges[e + 2], edges[e + 3]]
                if (v0 < v1 ? v >= v0 && v < v1 : v >= v1 && v < v0) {
                    hits.push({ u: u0 + ((v - v0) / (v1 - v0)) * (u1 - u0), w: v1 > v0 ? 1 : -1 })
                }
            }
            hits.sort((a, b) => a.u - b.u)
            const spans: number[][] = []
            let winding = 0
            let start = 0
            for (const h of hits) {
                const before = winding
                winding = rule === 'evenodd' ? 1 - winding : winding + h.w
                if (before === 0 && winding !== 0) start = h.u
                else if (before !== 0 && winding === 0 && h.u > start) spans.push([start, h.u])
            }
            if (row % 2 === 1) spans.reverse()
            for (const [a, b] of spans) {
                const [ua, ub] = row % 2 === 1 ? [b, a] : [a, b]
                out.push([ua * cos - v * sin, ua * sin + v * cos, ub * cos - v * sin, ub * sin + v * cos])
            }
        }
        return out
    }

    function mulberry32(seed: number): () => number {
        return () => {
            seed = (seed + 0x6d2b79f5) | 0
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
    }

    /** 1 to 6 closed contours of 3 to 40 points. Every other shape is on integers, so rows meet vertices and hits tie. */
    function randomShapes(count: number, seed: number) {
        const random = mulberry32(seed)
        const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1))
        return Array.from({ length: count }, (_, i) => {
            const onGrid = i % 2 === 0
            const coordinate = () => (onGrid ? int(-5, 5) : random() * 10 - 5)
            const contours = Array.from({ length: int(1, 6) }, () => {
                const points = Array.from({ length: 2 * int(3, 40) }, coordinate)
                return [...points, points[0], points[1]]
            })
            // rows are half a step off the grid: a spacing of 2 or 2/3 puts them on integers
            const spacing = onGrid ? [0.5, 2 / 3, 1, 2][int(0, 3)] : 0.3 + random() * 3
            return { contours, spacing, angle: random() * 360 - 180 }
        })
    }

    it('gives the lines of the edge scan, in the same order', { timeout: 30_000 }, () => {
        for (const shape of randomShapes(2000, 1))
            for (const rule of ['nonzero', 'evenodd'] as const)
                for (const angle of [0, 45, 90, shape.angle])
                    expect(hatch(shape.contours, shape.spacing, angle, rule)).toEqual(
                        scanHatch(shape.contours, shape.spacing, angle, rule)
                    )
    })

    it('gives no line for a shape that lies between two rows', () => {
        expect(hatch([[0, 0.1, 10, 0.1, 10, 0.2, 0, 0.2, 0, 0.1]], 1, 0)).toEqual([])
    })
})

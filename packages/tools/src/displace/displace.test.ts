import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { displaceRows, displaceTool } from './displace'

type Params = Parameters<typeof displaceTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(displaceTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, rows: 40, detail: 200, ...over } as Params
}

const frame = { w: 100, h: 140 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const art = (p: Params) => {
    const ctx = { frame }
    return displaceTool.lineArt(p, ctx, displaceTool.prepare!(p, ctx) as any)
}
const lift = (points: number[], base: number) => {
    let m = 0
    for (let k = 1; k < points.length; k += 2) m = Math.max(m, base - points[k])
    return m
}

describe('displaceTool', () => {
    it('same params give the same output', () => {
        const p = defaults()
        expect(art(p)).toEqual(art(p))
        expect(art({ ...p, seed: 8 })).not.toEqual(art(p))
    })

    it('one row per Rows, evenly spaced between the margins, flat with no amplitude', () => {
        const rows = displaceRows(defaults({ amplitude: 0, rows: 10 }), frame)
        expect(rows).toHaveLength(10)
        const top = 0.08 * frame.h
        rows.forEach((r, i) => {
            const y = top + (i * (frame.h - 2 * top)) / 9
            for (let k = 1; k < r.points.length; k += 2) expect(r.points[k]).toBeCloseTo(y, 9)
        })
    })

    it('Coverage picks the displaced areas: none at 0, every row at 1', () => {
        const spacing = (frame.h - 2 * 0.08 * frame.h) / 39
        for (const style of ['smooth', 'ridged', 'billow', 'stepped']) {
            const base = displaceRows(defaults({ style }), frame).map((r) => r.base)
            const none = displaceRows(defaults({ style, coverage: 0 }), frame)
            none.forEach((r, i) => expect(lift(r.points, base[i])).toBe(0))
            const all = displaceRows(defaults({ style, coverage: 1 }), frame)
            const lifted = all.filter((r, i) => lift(r.points, base[i]) > 0.5 * spacing)
            expect(lifted.length).toBeGreaterThan(30)
        }
        // in between, some rows have flat stretches and some are displaced
        const some = displaceRows(defaults({ coverage: 0.5 }), frame)
        const lifts = some.flatMap((r) => r.points.filter((_, k) => k % 2 === 1).map((y) => r.base - y))
        expect(lifts.filter((d) => d === 0).length).toBeGreaterThan(lifts.length * 0.1)
        expect(lifts.filter((d) => d > spacing).length).toBeGreaterThan(lifts.length * 0.1)
    })

    it('a positive Amplitude lifts the lines, a negative one lowers them', () => {
        const up = displaceRows(defaults({ coverage: 1 }), frame)
        const down = displaceRows(defaults({ coverage: 1, amplitude: -10 }), frame)
        const flat = displaceRows(defaults({ coverage: 1, amplitude: 0 }), frame)
        flat.forEach((r, i) => {
            for (let k = 1; k < r.points.length; k += 2) {
                expect(up[i].points[k]).toBeLessThanOrEqual(r.points[k])
                expect(down[i].points[k]).toBeGreaterThanOrEqual(r.points[k])
            }
        })
    })

    it('Fill hides the parts of rows that the rows in front cover', () => {
        const p = defaults()
        const filled = length(art(p))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(length(art({ ...p, fill: false })) * 0.9)
    })

    it('Flat Lines off draws only the displaced parts', () => {
        const p = defaults({ fill: false })
        // the width the lines span, not their length: displaced parts are long
        const span = (g: { points: number[] }[]) => g.reduce((n, l) => n + l.points.at(-2)! - l.points[0], 0)
        const all = span(art(p))
        const some = span(art({ ...p, flat: false }))
        expect(some).toBeGreaterThan(0)
        expect(some).toBeLessThan(all * 0.9)
        expect(art({ ...p, flat: false, coverage: 0 })).toHaveLength(0)
        expect(span(art({ ...p, flat: false, coverage: 1 }))).toBeGreaterThan(all * 0.9)
    })

    it('extremes give finite line art', () => {
        const cases: Partial<Params>[] = [
            { rows: 2, detail: 20, octaves: 1 },
            { rows: 400, detail: 400, octaves: 8 },
            { amplitude: 30, scale: 30, warp: 3 },
            { amplitude: -30, scale: 0.2 },
            { coverage: 0.999, softness: 0.01, areaScale: 10 },
            { marginX: 0.4, marginY: 0.4 },
            { flat: false, fill: true, coverage: 0.3 },
        ]
        for (const over of cases) {
            const lines = art(defaults(over))
            for (const l of lines) for (const v of l.points) expect(Number.isFinite(v)).toBe(true)
        }
    })

    it('multi pens: the first half of the rows is pen 2, the second half pen 5', () => {
        for (const fill of [false, true]) {
            const p = defaults({ rows: 6, fill, ...({ penMode: 'multi', pens: [2, 5] } as any) })
            const out = art(p)
            const pens = out.map((l) => l.pen)
            expect(new Set(pens)).toEqual(new Set([2, 5]))
            // with Fill the hidden-line pass lists the front rows first
            expect(out[0].pen).toBe(fill ? 5 : 2)
            expect(out.at(-1)!.pen).toBe(fill ? 2 : 5)
        }
    })

    it('single mode: pieces still join across rows as one pen', () => {
        const p = defaults()
        expect(art(p).every((l) => l.pen === 1)).toBe(true)
    })
})

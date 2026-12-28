import type { VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import type { ParamValue, Tool } from '../define'
import { compileGraph } from '../graph/compile'
import { displaceChain } from '../graph/splits'
import { defaultParams } from '../params'
import { displaceTool } from '../registry'
import { sharedSpecMismatches } from '../test-variants'
import { displaceColoursNode, displacedRowsNode, displaceRows, displaceSheet } from './displace'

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
/** The rows of the Displaced Rows node for the flat values of the tool. */
const rowsOf = (p: Params) => displaceRows(p as Parameters<typeof displaceRows>[0], frame)
/** The prepared data of a node of the Displace template. */
const dataOf = (data: unknown, id: string) => (data as Record<string, unknown>)[id]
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
        const rows = rowsOf(defaults({ amplitude: 0, rows: 10 }))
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
            const base = rowsOf(defaults({ style })).map((r) => r.base)
            const none = rowsOf(defaults({ style, coverage: 0 }))
            none.forEach((r, i) => expect(lift(r.points, base[i])).toBe(0))
            const all = rowsOf(defaults({ style, coverage: 1 }))
            const lifted = all.filter((r, i) => lift(r.points, base[i]) > 0.5 * spacing)
            expect(lifted.length).toBeGreaterThan(30)
        }
        // in between, some rows have flat stretches and some are displaced
        const some = rowsOf(defaults({ coverage: 0.5 }))
        const lifts = some.flatMap((r) => r.points.filter((_, k) => k % 2 === 1).map((y) => r.base - y))
        expect(lifts.filter((d) => d === 0).length).toBeGreaterThan(lifts.length * 0.1)
        expect(lifts.filter((d) => d > spacing).length).toBeGreaterThan(lifts.length * 0.1)
    })

    it('a positive Amplitude lifts the lines, a negative one lowers them', () => {
        const up = rowsOf(defaults({ coverage: 1 }))
        const down = rowsOf(defaults({ coverage: 1, amplitude: -10 }))
        const flat = rowsOf(defaults({ coverage: 1, amplitude: 0 }))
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

describe('the Displace chain', () => {
    const rowKeys = Object.keys(displaceSheet).slice(0, 15)
    const colourKeys = ['fillColor', 'strokeStart', 'strokeEnd', 'strokeAlpha', 'strokeWidth', 'colorSpace']

    it('Displaced Rows has the 15 row keys of the sheet and Displace Colours the 6 colour keys, with the same spec objects', () => {
        expect(rowKeys.at(-1)).toBe('softness')
        expect(Object.keys(displacedRowsNode.params)).toEqual(rowKeys)
        expect(Object.keys(displaceColoursNode.params)).toEqual(colourKeys)
        const sheet = displaceSheet as Record<string, unknown>
        for (const [key, spec] of Object.entries(displacedRowsNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(displaceColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset and hint', () => {
        expect(sharedSpecMismatches(displaceSheet, displaceChain)).toEqual({ checked: 8, mismatches: [] })
    })

    it('prepares the rows in the Displaced Rows node; with Fill off Hidden Lines keeps no second copy', () => {
        const p = defaults({ fill: false, rows: 5 })
        const data = displaceTool.prepare!(p, { frame })
        expect(Object.keys(data as object)).toEqual(['core', 'core-hidden'])
        const rows = dataOf(data, 'core') as { rows: { ends: ArrayLike<number> }; pieceRow: Uint32Array }
        expect(Object.keys(rows)).toEqual(['rows', 'pieces', 'pieceRow'])
        expect(rows.rows.ends).toHaveLength(5)
        expect(Array.from(rows.pieceRow)).toEqual([0, 1, 2, 3, 4])
        expect(dataOf(data, 'core-hidden')).toBeNull()
        expect(dataOf(displaceTool.prepare!(defaults(), { frame }), 'core-hidden')).toMatchObject({ cut: true })
    })

    it('Displaced Rows gives the full rows to hide with only with Fill on, also for a row with no pieces', () => {
        const p = defaults({ rows: 5, flat: false, coverage: 0 })
        const shapes = (fill: boolean) => {
            const data = dataOf(displaceTool.prepare!({ ...p, fill }, { frame }), 'core')
            return displacedRowsNode.lineArt({ ...p, fill } as any, { frame }, {} as any, data as any)
        }
        expect(shapes(false).fills).toBeUndefined()
        const on = shapes(true)
        expect(on.lines).toHaveLength(0)
        expect(on.fills).toEqual(rowsOf(p).map((r) => [r.points]))
    })

    it('without prepared data the line art and the colour throw, as before', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        for (const fill of [true, false]) {
            const p = defaults({ fill })
            expect(() => displaceTool.lineArt(p, { frame }, undefined)).toThrow()
            expect(() => displaceTool.color!(target, p, { frame }, undefined)).toThrow()
        }
    })

    it('with Fill off and Flat Lines off joins nothing: the pieces of the old tool at 180 × 267', () => {
        const ctx = { frame: { w: 180, h: 267 } }
        const p = { ...defaultParams(displaceTool.params), fill: false, flat: false }
        const data = displaceTool.prepare!(p, ctx)
        expect(dataOf(data, 'core-hidden')).toBeNull()
        expect(displaceTool.lineArt(p, ctx, data)).toHaveLength(297)
    })

    it('rows with no pieces: no line art, and colour paints the area of every row and no stroke', () => {
        const p = defaults({ flat: false, coverage: 0 })
        const data = displaceTool.prepare!(p, { frame })
        expect(displaceTool.lineArt(p, { frame }, data)).toHaveLength(0)
        const calls: string[] = []
        const target = new Proxy({} as VectorTarget, { get: (_, kind: string) => () => void calls.push(kind) })
        displaceTool.color!(target, p, { frame }, data)
        expect(calls).toEqual(['rect', ...Array<string>(40).fill('path')])
    })
})

describe('the Displace nodes in odd graphs', () => {
    const ctx = { frame }
    /** The line art in both pen modes and the colour calls of a tool, each with its first argument's length. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const counts: number[] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, pens: [1, 2], ...over }
            counts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)).length)
        }
        const p = { ...defaultParams(tool.params), ...over }
        const calls: string[] = []
        const target = new Proxy({} as VectorTarget, {
            get: (_, kind: string) => (_lines: unknown, closed: unknown) =>
                void calls.push(kind === 'path' ? (closed ? 'area' : 'stroke') : kind),
        })
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return { counts, calls }
    }
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'position', 'border', 'plot']
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }
    const small = { rows: 20, detail: 100 }

    it('runs Displaced Rows into Ramp Colours with Fill Alpha 0: no area, a stroke per row', async () => {
        const { counts, calls } = await run(chain('displaced-rows', 'ramp-colours'), { ...small, fillAlpha: 0 })
        expect(counts).toEqual([20, 20])
        expect(calls).toEqual(Array<string>(20).fill('stroke'))
    })

    it('runs Displaced Rows into Wave Colours: an area and a stroke per row', async () => {
        const { counts, calls } = await run(chain('displaced-rows', 'wave-colours'), small)
        expect(counts).toEqual([20, 20])
        expect(calls).toEqual(Array.from({ length: 20 }, () => ['area', 'stroke']).flat())
    })

    it('runs Wave Lines into Displace Colours: an area and a stroke per row', async () => {
        const { counts, calls } = await run(chain('wave-lines', 'displace-colours'), { rows: 12 })
        expect(counts).toEqual([12, 12])
        expect(calls).toEqual(Array.from({ length: 12 }, () => ['area', 'stroke']).flat())
    })
})

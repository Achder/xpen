import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ParamValue, Tool } from '../define'
import { draftPrepare } from '../draft'
import { compileGraph } from '../graph/compile'
import { structureOf } from '../graph/graph'
import { getNodeType } from '../graph/nodes'
import { fabricChain } from '../graph/splits'
import { noRun } from '../graph/test-nodes'
import type { AnyNodeType, ShapeLines } from '../graph/types'
import type { PackedParts } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { fabricTool, toolFor } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches } from '../test-variants'
import { fabricColoursNode, fabricPensNode, fabricSheet, fabricSheetNode } from './fabric'

type Params = Record<string, ParamValue>

function defaults(over: Params = {}): Params {
    return { ...defaultParams(fabricTool.params), ...over }
}

const frame = { w: 100, h: 140 }
const portrait = { w: 210, h: 297 }
const landscape = { w: 297, h: 210 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const prepare = async (p: Params, f = frame) => fabricTool.prepare!(p, { frame: f })
const art = async (p: Params, f = frame) => fabricTool.lineArt(p, { frame: f }, await prepare(p, f))
/** The prepared data of a node of the Fabric template. */
const dataOf = (data: unknown, id: string) => (data as Record<string, unknown>)[id]
type Core = {
    pts: Float64Array
    normals: Float64Array
    rows: number
    cols: number
    order: Uint32Array
    colStep: number
    f: number
    fullCols: number
}
/** The params of the sheet node for the flat values of the tool. */
const sheetParams = (p: Params) => p as never

function record() {
    const calls: { kind: string; args: unknown[]; style: Style }[] = []
    const target = new Proxy({} as VectorTarget, {
        get:
            (_, kind: string) =>
            (...args: unknown[]) => {
                calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
            },
    })
    return { calls, target }
}

afterEach(() => {
    vi.restoreAllMocks()
})

describe('fabricTool', () => {
    it('same params give the same line art; another seed gives other art', async () => {
        const p = defaults({ rows: 60 })
        expect(await art(p)).toEqual(await art(p))
        expect(await art({ ...p, seed: 3.21 })).not.toEqual(await art(p))
    })

    it('Fill hides the lines behind the folds', async () => {
        const p = defaults({ rows: 80 })
        const filled = length(await art(p))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(length(await art({ ...p, fill: false })) * 0.9)
    })

    it('with no tilt nothing overlaps; the default tilt hides a clear amount', async () => {
        const flat = defaults({ rows: 80, tilt: 0 })
        expect(length(await art(flat)) / length(await art({ ...flat, fill: false }))).toBeGreaterThan(0.98)
        const tilted = defaults({ rows: 80 })
        expect(length(await art(tilted)) / length(await art({ ...tilted, fill: false }))).toBeLessThan(0.9)
        // looking from below hides as well
        const below = defaults({ rows: 80, tilt: -60 })
        expect(length(await art(below)) / length(await art({ ...below, fill: false }))).toBeLessThan(0.9)
    })

    it('the line art reaches all four frame edges, portrait and landscape', async () => {
        for (const f of [portrait, landscape]) {
            const pts = (await art(defaults(), f)).flatMap((l) => l.points)
            const xs = pts.filter((_, i) => i % 2 === 0)
            const ys = pts.filter((_, i) => i % 2 === 1)
            const inside = (v: number, max: number) => v >= 0 && v <= max
            expect(xs.some((x, i) => x <= 2 && inside(ys[i], f.h))).toBe(true)
            expect(xs.some((x, i) => x >= f.w - 2 && inside(ys[i], f.h))).toBe(true)
            expect(ys.some((y, i) => y <= 2 && inside(xs[i], f.w))).toBe(true)
            expect(ys.some((y, i) => y >= f.h - 2 && inside(xs[i], f.w))).toBe(true)
        }
    })

    it('few stray short pieces in a dense, deep case', async () => {
        const p = defaults({ rows: 300, foldDepth: 0.5, sharpness: 5, lines: 'both' })
        const pieces = (await art(p, portrait)).filter((l) =>
            l.points.every((v, i) => v >= 0 && v <= (i % 2 ? 297 : 210))
        )
        const short = pieces.filter((l) => polylineLength(l.points) < 2).length
        expect(pieces.length).toBeGreaterThan(0)
        expect(short / pieces.length).toBeLessThan(0.1)
    })

    it('extremes give finite line art', async () => {
        const cases: Params[] = [
            { folds: 1, foldScale: 0.1, foldDepth: 0, sharpness: 1, rows: 10, detail: 20 },
            { folds: 6, foldScale: 1.5, foldDepth: 0.6, sharpness: 6, slide: 1, lines: 'both' },
            { warp: 1, warpScale: 0.1, noise: 1, seed: 999 },
            { warp: 1, warpScale: 2, flowAngle: 180, tilt: 80, lines: 'columns' },
            { tilt: -80, foldDepth: 0.6, foldScale: 1.5 },
            { rows: 400, detail: 20, flowAngle: 0, tilt: 0 },
        ]
        for (const over of cases) {
            const lines = await art(defaults(over))
            expect(lines.length).toBeGreaterThan(0)
            for (const { points } of lines) expect(points.every(Number.isFinite)).toBe(true)
        }
    })

    it('color: background, then filled strips that cover the frame, no NaN', async () => {
        for (const f of [portrait, landscape]) {
            const { calls, target } = record()
            const p = defaults({ rows: 60 })
            fabricTool.color!(target, p, { frame: f }, await prepare(p, f))
            expect(calls[0].kind).toBe('rect')
            const fills = calls.filter((c) => c.kind === 'path' && c.args[1] === true)
            const strokes = calls.filter((c) => c.kind === 'path' && c.args[1] === false)
            expect(fills.length).toBeGreaterThan(60)
            expect(strokes.length).toBeGreaterThan(0)
            let minX = Infinity
            let maxX = -Infinity
            let minY = Infinity
            let maxY = -Infinity
            for (const c of calls.slice(1)) {
                for (const ring of c.args[0] as number[][]) {
                    expect(ring.every(Number.isFinite)).toBe(true)
                    for (let i = 0; i < ring.length; i += 2) {
                        minX = Math.min(minX, ring[i])
                        maxX = Math.max(maxX, ring[i])
                        minY = Math.min(minY, ring[i + 1])
                        maxY = Math.max(maxY, ring[i + 1])
                    }
                }
            }
            for (const c of fills) expect(c.style.fill).toMatch(/^#[0-9a-f]{6}$/)
            expect(minX).toBeLessThanOrEqual(0)
            expect(minY).toBeLessThanOrEqual(0)
            expect(maxX).toBeGreaterThanOrEqual(f.w)
            expect(maxY).toBeGreaterThanOrEqual(f.h)
        }
    })
})

describe('fabricTool pens', () => {
    const pens = async (over: Params) => {
        const p = defaults({ penMode: 'multi', rowPen: 2, columnPen: 3, ...over })
        return new Set((await art(p)).map((l) => l.pen))
    }

    it('draws rows and columns on their own pens, filled or not', async () => {
        for (const fill of [false, true]) {
            expect(await pens({ fill, lines: 'both' })).toEqual(new Set([2, 3]))
            expect(await pens({ fill, lines: 'rows' })).toEqual(new Set([2]))
            expect(await pens({ fill, lines: 'columns' })).toEqual(new Set([3]))
        }
    })

    it('in single mode rows and columns share a pen', async () => {
        expect(await pens({ penMode: 'single', lines: 'both' })).toEqual(new Set([1]))
    })
})

describe('the Fabric chain', () => {
    const sheetKeys = [...Object.keys(fabricSheet).slice(0, 15), 'lightYaw', 'lightPitch', 'sheen', 'gloss']
    const colourKeys = ['shadow', 'mid', 'sheenColor', 'strokeColor', 'strokeAlpha', 'strokeWidth', 'colorSpace']

    it('Fabric Sheet has the 15 shape keys and the light of the sheet, Fabric Colours the 7 colour keys, same specs', () => {
        expect(sheetKeys[0]).toBe('fill')
        expect(sheetKeys[14]).toBe('tilt')
        expect(Object.keys(fabricSheetNode.params)).toEqual(sheetKeys)
        expect(Object.keys(fabricColoursNode.params)).toEqual(colourKeys)
        expect(Object.keys(fabricPensNode.params)).toEqual(['rowPen', 'columnPen'])
        const sheet = fabricSheet as Record<string, unknown>
        for (const [key, spec] of Object.entries(fabricSheetNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(fabricColoursNode.params)) expect(spec).toBe(sheet[key])
        // the pens have the multi-pen rule of their own, so a graph with no sheet hides them in single mode
        const bare = compileGraph(structureOf(getTemplate('fabric')!.graph))
        const shown = (penMode: string) =>
            visibleParams(bare.params, { ...defaultParams(bare.params), penMode }, 'lineArt')
        for (const key of ['rowPen', 'columnPen']) {
            expect(shown('single')).not.toContain(key)
            expect(shown('multi')).toContain(key)
        }
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset, hint and the rule of the pens', () => {
        expect(sharedSpecMismatches(fabricSheet, fabricChain)).toEqual({ checked: 12, mismatches: [] })
    })

    it('the compiled tool runs in the worker and keeps the GPU preview', () => {
        expect(fabricTool.worker).toBe(true)
        expect(fabricTool.gpuPreview).toBe(true)
        expect(fabricSheetNode.worker).toBe(true)
        expect(fabricSheetNode.gpuPreview).toBe(true)
    })

    it('shows the pens as before: in multi mode, for the kinds of line drawn, also with one added node', () => {
        const s = structureOf(getTemplate('fabric')!.graph)
        const added = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(added.id.startsWith('graph:')).toBe(true)
        for (const tool of [fabricTool, added]) {
            for (const penMode of ['single', 'multi']) {
                for (const lines of ['rows', 'columns', 'both']) {
                    const values = { ...defaultParams(tool.params), penMode, lines }
                    const visible = visibleParams(tool.params, values, 'lineArt')
                    expect(visible.includes('rowPen')).toBe(penMode === 'multi' && lines !== 'columns')
                    expect(visible.includes('columnPen')).toBe(penMode === 'multi' && lines !== 'rows')
                }
            }
        }
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        for (const fill of [true, false]) {
            const p = defaults({ fill })
            expect(() => fabricTool.lineArt(p, { frame }, undefined)).toThrow()
            expect(() => fabricTool.color!(target, p, { frame }, undefined)).toThrow()
        }
    })

    it('prepares the grid in Fabric Sheet; with Fill off Hidden Lines holds the packed lines, no outlines built', async () => {
        for (const fill of [true, false]) {
            const p = defaults({ fill, rows: 60 })
            const data = await prepare(p)
            expect(Object.keys(data as object)).toEqual(['core', 'core-hidden'])
            const core = dataOf(data, 'core') as Core
            expect(core.pts).toBeInstanceOf(Float64Array)
            expect(core.pts).toHaveLength((core.rows + 1) * (core.cols + 1) * 2)
            expect(core.normals).toHaveLength(core.rows * core.cols * 3)
            expect(core.order).toBeInstanceOf(Uint32Array)
            expect(core.f).toBe(1)
            expect(core.fullCols).toBe(core.cols)
            const hidden = dataOf(data, 'core-hidden') as { lines: PackedParts; count: number; cut: boolean }
            expect(hidden.lines.points).toBeInstanceOf(Float64Array)
            expect(hidden.count).toBe(2)
            expect(hidden.cut).toBe(fill)
            const v: ShapeLines = fabricSheetNode.lineArt(sheetParams(p), { frame }, {}, core as never)
            expect(v.prepared).toBeUndefined()
            if (fill) expect(v.fills).toHaveLength(core.order.length)
            else {
                expect(v.fills).toBeUndefined()
                // Fill off: the lines as they are, in list order
                expect(hidden.lines.ends).toHaveLength(v.lines.length)
            }
        }
    })

    it('builds the lines once, in prepare: the line art after it does not run Fabric Sheet again', async () => {
        for (const fill of [true, false]) {
            const p = defaults({ fill, rows: 60, lines: 'both' })
            const spy = vi.spyOn(fabricSheetNode, 'lineArt')
            try {
                const data = await prepare(p)
                expect(spy).toHaveBeenCalledTimes(1)
                expect(fabricTool.lineArt(p, { frame }, data).length).toBeGreaterThan(0)
                expect(
                    fabricTool.lineArt({ ...p, penMode: 'multi', rowPen: 2 }, { frame }, data).length
                ).toBeGreaterThan(0)
                expect(spy).toHaveBeenCalledTimes(1)
            } finally {
                spy.mockRestore()
            }
        }
    })

    it('gives each line its strip as its shape and its kind as its part, the strips in order', async () => {
        for (const fill of [true, false]) {
            for (const lines of ['rows', 'both', 'columns']) {
                const p = defaults({ fill, lines, rows: 60 })
                const data = (await fabricSheetNode.prepare!(sheetParams(p), { frame }, {}, noRun)) as Core
                const v: ShapeLines = fabricSheetNode.lineArt(sheetParams(p), { frame }, {}, data as never)
                expect(v.count).toBe(2)
                expect(v.shapeCount).toBe(data.order.length)
                expect(v.shapeCount).toBeGreaterThan(0)
                expect(v.hides).toBe(fill)
                let last = 0
                for (const l of v.lines) {
                    expect(Number.isInteger(l.shape)).toBe(true)
                    expect(l.shape).toBeGreaterThanOrEqual(0)
                    expect(l.shape).toBeLessThan(v.shapeCount!)
                    expect([0, 1]).toContain(l.part)
                    expect(l.shape).toBeGreaterThanOrEqual(last)
                    last = l.shape!
                }
                const parts = new Set(v.lines.map((l) => l.part))
                expect(parts).toEqual(new Set(lines === 'rows' ? [0] : lines === 'columns' ? [1] : [0, 1]))
                if (fill) expect(v.fills).toHaveLength(v.shapeCount!)
                else expect(v.fills).toBeUndefined()
            }
        }
    })

    it('draws the line art and the colour of draft data outside the draft state (Review Focus 5)', async () => {
        for (const fill of [true, false]) {
            for (const lines of ['rows', 'columns', 'both']) {
                const p = defaults({ fill, lines })
                const draft = draftPrepare(() => fabricTool.prepare!(p, { frame }))
                expect(draft.coarse).toBe(true)
                const data = await draft.value
                const core = dataOf(data, 'core') as Core
                expect(core.f).toBeGreaterThan(1)
                expect(core.cols).toBe(Math.ceil(core.fullCols / core.f))
                const g = fabricTool.lineArt(p, { frame }, data)
                expect(g.length).toBeGreaterThan(0)
                for (const { points } of g) expect(points.every(Number.isFinite)).toBe(true)
                const { calls, target } = record()
                fabricTool.color!(target, p, { frame }, data)
                expect(calls[0].kind).toBe('rect')
                expect(calls.filter((c) => c.args[1] === true).length).toBeGreaterThan(60)
                expect(calls.filter((c) => c.args[1] === false).length).toBeGreaterThan(0)
            }
        }
    })
})

describe('the Fabric nodes in odd graphs', () => {
    const ctx = { frame }
    const small = { rows: 60, lines: 'both' }
    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Params = {}) {
        const arts: { pen: number; points: number[] }[][] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, rowPen: 2, columnPen: 3, ...over }
            arts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)))
        }
        const p = { ...defaultParams(tool.params), ...over }
        const { calls, target } = record()
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return {
            counts: arts.map((a) => a.length),
            lengths: arts.map(length),
            pens: arts.map((a) => new Set(a.map((l) => l.pen))),
            calls,
        }
    }
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot. */
    function chain(types: string[], lookup = getNodeType) {
        const all = [...types, 'position', 'border', 'plot']
        return compileGraph(
            {
                nodes: all.map((t) => ({ id: t, type: t })),
                wires: all
                    .slice(1)
                    .map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
            },
            lookup
        )
    }

    it('Review Focus 3: runs Fabric Sheet through Fill Below before Hidden Lines: each strip hides all below it', async () => {
        const tool = chain([
            'fabric-sheet',
            'fill-below',
            'hidden-lines',
            'fabric-pens',
            'join-edges',
            'fabric-colours',
        ])
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, lengths, pens, calls } = await run(tool, over)
            expect(pens).toEqual([new Set([1]), new Set([2, 3])])
            expect(calls.length).toBeGreaterThan(60)
            const template = await run(fabricTool, over)
            expect(lengths[0]).toBeGreaterThan(0)
            // a strip that hides all below it hides at least what it hides in the template
            if (fill) expect(lengths[0]).toBeLessThanOrEqual(template.lengths[0] + 1e-6)
            else expect(counts).toEqual(template.counts)
        }
    })

    it('Review Focus 4: runs Fabric Sheet into Ramp Colours: one strip is shaded in more than one colour', async () => {
        const tool = chain(['fabric-sheet', 'hidden-lines', 'fabric-pens', 'join-edges', 'ramp-colours'])
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens, calls } = await run(tool, over)
            expect(counts).toEqual((await run(fabricTool, over)).counts)
            expect(pens).toEqual([new Set([1]), new Set([2, 3])])
            expect(calls.every((c) => c.kind === 'path')).toBe(true)
            // the fills of the first strip come before its stroke path
            const first = calls.findIndex((c) => c.args[1] === false)
            const colours = new Set(calls.slice(0, first).map((c) => c.style.fill))
            expect(colours.size).toBeGreaterThan(1)
        }
    })

    describe('a sheet with no strip in the frame', () => {
        const empty: Core = {
            pts: new Float64Array(2 * 2 * 3),
            normals: new Float64Array(2 * 3),
            rows: 1,
            cols: 2,
            order: new Uint32Array(0),
            colStep: 1,
            f: 1,
            fullCols: 2,
        }

        it('gives no lines and no paints, and does not throw', () => {
            for (const fill of [true, false]) {
                for (const lines of ['rows', 'columns', 'both']) {
                    const p = sheetParams(defaults({ fill, lines }))
                    const v: ShapeLines = fabricSheetNode.lineArt(p, ctx, {}, empty as never)
                    expect(v).toMatchObject({ count: 2, shapeCount: 0, lines: [], hides: fill })
                    expect(fabricSheetNode.paints!(p, ctx, {}, empty as never).shapes).toEqual([])
                }
            }
        })

        it('draws nothing after Hidden Lines, Fabric Pens, Join Edges and Fabric Colours, with no error', async () => {
            const source: AnyNodeType = { ...fabricSheetNode, type: 'empty-sheet', prepare: () => empty }
            const lookup = (type: string) => (type === 'empty-sheet' ? source : getNodeType(type))
            const tool = chain(['empty-sheet', 'hidden-lines', 'fabric-pens', 'join-edges', 'fabric-colours'], lookup)
            for (const fill of [true, false]) {
                const { counts, calls } = await run(tool, { lines: 'both', fill })
                expect(counts).toEqual([0, 0])
                expect(calls).toEqual([])
            }
        })
    })
})

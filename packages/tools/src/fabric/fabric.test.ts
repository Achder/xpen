import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ParamValue, Tool } from '../define'
import { draftPrepare } from '../draft'
import { compileGraph } from '../graph/compile'
import { structureOf } from '../graph/graph'
import { workBudget, ZERO_FIELD, type Field, type Spend } from '../graph/field'
import { getNodeType } from '../graph/nodes'
import { fabricChain, subGraphs } from '../graph/splits'
import { expectRefusedTogether, noRun } from '../graph/test-nodes'
import type { AnyNodeType, ShapeLines } from '../graph/types'
import { bendNode, foldsNode, ripplesNode } from '../nodes/folds'
import { hillsNode } from '../nodes/hills'
import { combineNode, frequencyNode, octavesNode, remapNode, shiftNode, waveNode } from '../nodes/patterns'
import type { PackedParts } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { fabricTool, toolFor } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches } from '../test-variants'
import { clothNode, fabricColoursNode, fabricPensNode, fabricSheet } from './fabric'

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
/** The params of one node for the flat values of the tool. */
const nodeParams = (p: Params) => p as never
/** Folds, Ripples and Bend with the flat values of the tool. */
function patternOf(p: Params): Field {
    const folds = foldsNode.lineArt(nodeParams(p), { frame }, {}, undefined)
    const rippled = ripplesNode.lineArt(nodeParams(p), { frame }, { field: folds }, undefined)
    return bendNode.lineArt(nodeParams(p), { frame }, { field: rippled }, undefined)
}
type Run = Parameters<NonNullable<typeof clothNode.prepare>>[3]
/** The prepared data of the Cloth node for the flat values of the tool. */
const clothOf = (p: Params, pattern = patternOf(p), f = frame, run: Run = noRun) =>
    clothNode.prepare!(nodeParams(p), { frame: f }, { pattern }, run) as Core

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

    it('the four sheet nodes have the 15 shape keys and the light of the sheet, Fabric Colours the 7 colour keys, same specs', () => {
        expect(sheetKeys[0]).toBe('fill')
        expect(sheetKeys[14]).toBe('tilt')
        expect(Object.keys(subGraphs.get('fabric-sheet')!.keys)).toEqual(sheetKeys)
        const patternKeys = [foldsNode, ripplesNode, bendNode].flatMap(({ params }) => Object.keys(params))
        expect(patternKeys).toHaveLength(9)
        expect(Object.keys(clothNode.params)).toEqual(sheetKeys.filter((key) => !patternKeys.includes(key)))
        expect([...patternKeys, ...Object.keys(clothNode.params)].sort()).toEqual([...sheetKeys].sort())
        expect(Object.keys(fabricColoursNode.params)).toEqual(colourKeys)
        expect(Object.keys(fabricPensNode.params)).toEqual(['rowPen', 'columnPen'])
        const sheet = fabricSheet as Record<string, unknown>
        for (const [key, spec] of Object.entries(clothNode.params)) expect(spec).toBe(sheet[key])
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
        expect(clothNode.worker).toBe(true)
        expect(clothNode.gpuPreview).toBe(true)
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

    it('prepares the grid in Cloth; with Fill off Hidden Lines holds the packed lines, no outlines built', async () => {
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
            const v: ShapeLines = clothNode.lineArt(nodeParams(p), { frame }, { pattern: ZERO_FIELD }, core as never)
            expect(v.prepared).toBeUndefined()
            if (fill) expect(v.fills).toHaveLength(core.order.length)
            else {
                expect(v.fills).toBeUndefined()
                // Fill off: the lines as they are, in list order
                expect(hidden.lines.ends).toHaveLength(v.lines.length)
            }
        }
    })

    it('builds the lines once, in prepare: the line art after it does not run Cloth again', async () => {
        for (const fill of [true, false]) {
            const p = defaults({ fill, rows: 60, lines: 'both' })
            const spy = vi.spyOn(clothNode, 'lineArt')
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
                const data = clothOf(p)
                const v: ShapeLines = clothNode.lineArt(
                    nodeParams(p),
                    { frame },
                    { pattern: ZERO_FIELD },
                    data as never
                )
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

describe('the pattern of a Cloth', () => {
    const at = { frame }
    const folds = patternOf(defaults())
    const wave = waveNode.lineArt({ shape: 'sine', angle: 30, phase: 0 }, at, {}, undefined)
    const hills = hillsNode.lineArt({ style: 'smooth', octaves: 3, seed: 7 }, at, {}, undefined)
    const allFinite = (d: Core) => d.pts.every(Number.isFinite) && d.normals.every(Number.isFinite)
    /** The filled polygons of a cloth and their colours. */
    function fillsOf(p: Params, pattern: Field, data: Core) {
        const { calls, target } = record()
        const { shapes } = clothNode.paints!(nodeParams(p), at, { pattern }, data as never)
        const stroke = { stroke: '#000000', strokeOpacity: 0, strokeWidth: 0 }
        for (const s of shapes) s.paint(target, { fill: '', fillOpacity: 1 }, stroke, String)
        return calls.map((c) => ({ ring: (c.args[0] as number[][])[0], shade: c.style.fill }))
    }
    function covers(ring: number[], x: number, y: number) {
        let inside = false
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
            const [x0, y0, x1, y1] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
            if (y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0)) inside = !inside
        }
        return inside
    }

    const add = (a: Field, b: Field) => combineNode.lineArt({ operation: 'add' }, at, { a, b }, undefined)
    /** A damaged field: it moves every point as far as it can. */
    const farSide: Field = {
        ...hills,
        sideMax: () => 1e300,
        sample(places, ctx, out, side) {
            hills.sample(places, ctx, out)
            side?.x.fill(1e300)
            side?.y.fill(1e300)
        },
    }

    it.each([
        ['Hills', hills],
        ['Combine(Folds, Wave)', add(folds, wave)],
        // values above 2
        ['Combine(Folds, Folds, Folds)', add(add(folds, folds), folds)],
        ['Octaves', octavesNode.lineArt({ octaves: 8, gain: 1, lacunarity: 1 }, at, { field: folds }, undefined)],
        // values up to 8, the largest that Octaves makes from a pattern of 1
        ['16 Octaves', octavesNode.lineArt({ octaves: 16, gain: 1, lacunarity: 1 }, at, { field: folds }, undefined)],
        ['a side value of 1e300', farSide],
    ])('Review Focus 1: another pattern shapes the cloth: %s', (_name, pattern) => {
        const f = { w: 180, h: 267 }
        for (const tilt of [60, -60, 80, -80]) {
            const p = defaults({ tilt, lines: 'both', rows: 60, detail: 60 })
            const data = clothOf(p, pattern, f)
            expect(allFinite(data)).toBe(true)
            // the four edges of the sheet are outside the frame: a hole there can be behind other folds
            const { pts, rows, cols } = data
            const ends = (count: number, at: (k: number) => number) =>
                Array.from({ length: count + 1 }, (_, k) => pts[at(k)])
            const rowY = (j: number) => ends(cols, (i) => 2 * (j * (cols + 1) + i) + 1)
            const columnX = (i: number) => ends(rows, (j) => 2 * (j * (cols + 1) + i))
            expect(Math.max(...rowY(0), ...columnX(0))).toBeLessThanOrEqual(0)
            expect(Math.min(...rowY(rows))).toBeGreaterThanOrEqual(f.h)
            expect(Math.min(...columnX(cols))).toBeGreaterThanOrEqual(f.w)
            const { lines } = clothNode.lineArt(nodeParams(p), at, { pattern }, data as never)
            expect(new Set(lines.map((l) => l.part))).toEqual(new Set([0, 1]))
            const fills = fillsOf(p, pattern, data)
            expect(new Set(fills.map(({ shade }) => shade)).size).toBeGreaterThan(1)
            // up to 0.5 mm from the edges of the frame
            let open = 0
            for (let k = 0; k < 400; k++) {
                const x = 0.5 + ((k % 20) / 19) * (f.w - 1)
                const y = 0.5 + (Math.floor(k / 20) / 19) * (f.h - 1)
                if (!fills.some(({ ring }) => covers(ring, x, y))) open++
            }
            expect(open).toBe(0)
        }
    })

    it('a value up to 8 is not cut', () => {
        const p = defaults({ rows: 10, detail: 20 })
        const level = (value: number): Field => ({
            peak: 8,
            cost: () => 1,
            sample: (places, _ctx, out) => void out.fill(value, 0, places.x.length),
        })
        const y = (value: number) => clothOf(p, level(value)).pts[1]
        const one = y(0) - y(1)
        expect(one).toBeGreaterThan(1)
        expect(y(0) - y(8)).toBeCloseTo(8 * one, 6)
        expect(y(0) - y(-8)).toBeCloseTo(-8 * one, 6)
        // the cloth makes no room for more
        expect(y(9)).toBe(y(8))
    })

    it('without a pattern the cloth is flat', () => {
        for (const tilt of [0, 60]) {
            const p = defaults({ tilt, rows: 60, detail: 60, lines: 'both' })
            const { pts, normals, cols } = clothOf(p, ZERO_FIELD)
            const slope = [0, Math.sin((tilt * Math.PI) / 180), Math.cos((tilt * Math.PI) / 180)]
            expect(normals.every((v, i) => Math.abs(v - slope[i % 3]) < 1e-9)).toBe(true)
            // no height: each row is straight, tilted or not
            expect(
                pts.every((v, i) => i % 2 === 0 || v === pts[2 * (cols + 1) * Math.floor(i / 2 / (cols + 1)) + 1])
            ).toBe(true)
            // one shade for the whole cloth
            expect(new Set(fillsOf(p, ZERO_FIELD, clothOf(p, ZERO_FIELD)).map((f) => f.shade)).size).toBe(1)
        }
    })

    it('Review Focus 4: shift keeps the gather', () => {
        const p = defaults({ rows: 60, slide: 1 })
        const source = (slide: number) => foldsNode.lineArt(nodeParams({ ...p, slide }), at, {}, undefined)
        const shifted = shiftNode.lineArt({ x: 0, y: 0 }, at, { field: source(1) }, undefined)
        expect(clothOf(p, shifted)).toEqual(clothOf(p, source(1)))
        // Frequency gives no sideways move
        const plain = frequencyNode.lineArt({ frequency: 1 }, at, { field: source(1) }, undefined)
        expect(clothOf(p, plain)).toEqual(clothOf(p, source(0)))
        expect(clothOf(p, plain).pts).not.toEqual(clothOf(p, source(1)).pts)
    })

    it('gives the side arrays only to a pattern that moves sideways, and clears them', () => {
        const sides: (number | undefined)[] = []
        const pattern: Field = {
            cost: () => 1,
            sample(places, _ctx, out, side) {
                out.fill(0, 0, places.x.length)
                sides.push(side && side.x[0] + side.y[0])
                side?.x.fill(3)
                side?.y.fill(3)
            },
        }
        const p = defaults({ rows: 10, detail: 20 })
        clothOf(p, pattern)
        expect(new Set(sides)).toEqual(new Set([undefined]))
        sides.length = 0
        clothOf(p, { ...pattern, sideMax: () => 3 })
        expect(new Set(sides)).toEqual(new Set([0]))
    })

    it('Review Focus 5: a huge peak and values that are not finite', () => {
        const odd = [NaN, 1e300, Infinity, -1e300, 0]
        const pattern: Field = {
            cost: () => 1,
            sample(places, _ctx, out, side) {
                for (let i = 0; i < places.x.length; i++) {
                    out[i] = odd[i % 5]
                    if (side) side.x[i] = side.y[i] = odd[(i + 2) % 5]
                }
            },
        }
        const p = defaults({ rows: 400, detail: 600, foldDepth: 0.6, tilt: 80 })
        const size = ({ rows, cols }: Core) => (rows + 1) * (cols + 1)
        const largest = size(clothOf(p, { ...pattern, peak: 8 }))
        expect(largest).toBeGreaterThan(size(clothOf(p, pattern)))
        for (const peak of [1e300, Infinity, NaN]) {
            const data = clothOf(p, { ...pattern, peak })
            expect(size(data)).toBe(largest)
            expect(allFinite(data)).toBe(true)
        }
        for (const bad of [1e300, Infinity, NaN]) {
            const data = clothOf(p, { ...pattern, peak: bad, foldSize: bad, sideMax: () => bad })
            expect(size(data)).toBeLessThan(6e6)
            expect(allFinite(data)).toBe(true)
        }
        expect(size(clothOf(p, { ...pattern, peak: -5, sideMax: () => -1e9 }))).toBeGreaterThan(400 * 600)
    })

    /** Counts the work of a cloth on `budget` and stops there: the grid is not made. */
    const count = (budget: Spend, p: Params, pattern: Field, f = frame) =>
        clothOf(p, pattern, f, {
            ...noRun,
            spend(cost, places, kept) {
                budget(cost, places, kept)
                throw new Error('counted')
            },
        })

    describe.each([
        ['no pattern', ZERO_FIELD],
        ['a constant', remapNode.lineArt({ min: 1, max: 1, clamp: false }, at, { field: wave }, undefined)],
    ])('the work of the cloth itself counts: %s', (_name, pattern) => {
        const p = defaults({ rows: 400, detail: 600, foldDepth: 0.6, tilt: 80 })

        // 86 million points and more: a limit for the work of the pattern alone would leave them to the limit for points
        it.each([
            [1, 'This pattern needs too much calculation'],
            [5, 'This pattern needs too much calculation'],
            [20, 'The cloths of this graph have too many points'],
        ])('a sheet of 1000 × %i mm is refused: %s', (h, message) => {
            const largest = { ...pattern, foldSize: 1.5, peak: 2 }
            expect(() => count(workBudget(), p, largest, { w: 1000, h })).toThrow(message)
        })

        it('many cloths on one budget are refused', () => {
            const budget = workBudget()
            const one = () => count(budget, p, pattern, { w: 180, h: 267 })
            expect(one).toThrow('counted')
            for (let i = 0; i < 150; i++) expect(one).toThrow()
            expect(one).toThrow('too much calculation')
        })
    })

    it('flat cloths that keep too many points together are refused, in a draft too', () => {
        const p = defaults({ rows: 400, detail: 600 })
        for (const mode of [draftPrepare, (fn: () => unknown) => fn()]) {
            const budget = workBudget()
            const one = () => mode(() => count(budget, p, ZERO_FIELD))
            // less than half a million points each, and as much calculation: far below the work limit
            for (let i = 0; i < 20; i++) expect(one).toThrow('counted')
            for (let i = 0; i < 20; i++) expect(one).toThrow()
            expect(one).toThrow('The cloths of this graph have too many points')
        }
    })

    describe('the largest settings of Fabric', () => {
        const p = defaults({
            ...{ rows: 400, detail: 600, folds: 6, foldScale: 1.5, foldDepth: 0.6, noise: 1, slide: 1, tilt: 80 },
            ...{ warp: 1, lines: 'both' },
        })

        it('need less than half of the work limit on usual sheets', () => {
            for (const f of [
                { w: 180, h: 267 },
                { w: 267, h: 180 },
                { w: 97.3, h: 401.7 },
            ]) {
                const budget = workBudget()
                const twice: Spend = (cost, places) => budget(2 * cost, places)
                expect(() => count(twice, p, patternOf(p), f)).toThrow('counted')
            }
        })

        it('draw on a strip with the length of A0', () => {
            // of 20,000 seeds the one with the most points
            const pattern = patternOf({ ...p, seed: 3.4205 })
            for (const f of [
                { w: 1189, h: 100 },
                { w: 100, h: 1189 },
            ]) {
                expect(() => count(workBudget(), p, pattern, f)).toThrow('counted')
            }
        })
    })

    it('a draft and a full result are refused together', () => {
        const p = defaults({ rows: 400, detail: 1300, foldDepth: 0.6 })
        expectRefusedTogether((pattern) => clothOf(p, pattern, frame, { ...noRun, spend: workBudget() }))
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
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot; a Cloth gets the Fabric pattern. */
    function chain(types: string[], lookup = getNodeType) {
        const all = [...types, 'position', 'border', 'plot']
        const pattern = types[0] === 'cloth' ? ['folds', 'ripples', 'bend'] : []
        const patternWires = [
            { from: 'folds', to: 'ripples', input: 'field' },
            { from: 'ripples', to: 'bend', input: 'field' },
            { from: 'bend', to: 'cloth', input: 'pattern' },
        ]
        return compileGraph(
            {
                nodes: [...all, ...pattern].map((t) => ({ id: t, type: t })),
                wires: [
                    ...all
                        .slice(1)
                        .map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
                    ...(pattern.length > 0 ? patternWires : []),
                ],
            },
            lookup
        )
    }

    it('Review Focus 3: runs Cloth through Fill Below before Hidden Lines: each strip hides all below it', async () => {
        const tool = chain(['cloth', 'fill-below', 'hidden-lines', 'fabric-pens', 'join-edges', 'fabric-colours'])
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

    it('Review Focus 4: runs Cloth into Ramp Colours: one strip is shaded in more than one colour', async () => {
        const tool = chain(['cloth', 'hidden-lines', 'fabric-pens', 'join-edges', 'ramp-colours'])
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
                    const p = nodeParams(defaults({ fill, lines }))
                    const v: ShapeLines = clothNode.lineArt(p, ctx, { pattern: ZERO_FIELD }, empty as never)
                    expect(v).toMatchObject({ count: 2, shapeCount: 0, lines: [], hides: fill })
                    expect(clothNode.paints!(p, ctx, { pattern: ZERO_FIELD }, empty as never).shapes).toEqual([])
                }
            }
        })

        it('draws nothing after Hidden Lines, Fabric Pens, Join Edges and Fabric Colours, with no error', async () => {
            const source: AnyNodeType = { ...clothNode, type: 'empty-sheet', prepare: () => empty }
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

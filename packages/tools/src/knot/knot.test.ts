import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { colorRamp } from '../color/mix'
import type { ParamValue, Tool } from '../define'
import { compileGraph } from '../graph/compile'
import { ZERO_FIELD } from '../graph/field'
import { structureOf } from '../graph/graph'
import { knotChain } from '../graph/splits'
import { noRun } from '../graph/test-nodes'
import type { GraphStructure, ShapeLines, Wire } from '../graph/types'
import type { PackedParts } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { knotTool, toolFor } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches } from '../test-variants'
import { waveLinesNode } from '../waves/waves'
import { knotColoursNode, knotCurves, knotPensNode, knotSheet, knotTubeNode } from './knot'

type Params = Parameters<typeof knotTool.lineArt>[0]
type TubeParams = Parameters<typeof knotCurves>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(knotTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 140 }
const a4 = { w: 210, h: 297 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const artIn = async (p: Params, f: { w: number; h: number }) =>
    knotTool.lineArt(p, { frame: f }, await knotTool.prepare!(p, { frame: f }))
const art = (p: Params) => artIn(p, frame)
/** The params of the tube for the flat values of the tool. */
const tube = (p: Params) => p as TubeParams
/** The prepared data of a node of the Knot template. */
const dataOf = (data: unknown, id: string) => (data as Record<string, unknown>)[id]
type Core = {
    pts: Float64Array
    normals: Float64Array
    depth: Float64Array
    edges: Uint8Array
    ringOwner: Int32Array
    lengthOwner: Int32Array
}

describe('knotTool', () => {
    it('same params give the same line art', async () => {
        const p = defaults({ rings: 80, sides: 8 })
        expect(await art(p)).toEqual(await art(p))
    })

    it('culls about half of the quads', async () => {
        const p = defaults({ rings: 120, sides: 12 })
        const faces = (dataOf(await knotTool.prepare!(p, { frame }), 'core') as Core).depth.length
        const quads = 120 * 12
        expect(faces).toBeGreaterThan(quads * 0.4)
        expect(faces).toBeLessThan(quads * 0.6)
    })

    it('a link has one curve per shared factor of p and q', () => {
        expect(knotCurves(tube(defaults({ p: 2, q: 4 })))).toHaveLength(2)
        expect(knotCurves(tube(defaults({ p: 3, q: 0 })))).toHaveLength(3)
        expect(knotCurves(tube(defaults({ p: 2, q: 3 })))).toHaveLength(1)
    })

    it('Fill hides the strands behind a crossing', async () => {
        const p = defaults({ p: 2, q: 3, pitch: 0, rings: 160, sides: 10 })
        const filled = length(await art(p))
        const plain = length(await art({ ...p, fill: false }))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(plain * 0.97)
    })

    it('Fill keeps the edges between neighbouring faces when nothing overlaps', async () => {
        // a plain torus seen from above: no face hides another, so only edge flicker could lose length
        for (const lines of ['rings', 'lengthwise', 'both'] as const) {
            const p = defaults({ p: 1, q: 0, pitch: 0, perspective: 0, rings: 120, sides: 12, lines })
            const filled = length(await art(p))
            const plain = length(await art({ ...p, fill: false }))
            expect(filled).toBeGreaterThan(plain * 0.97)
        }
    })

    it('extremes give finite line art', async () => {
        const cases: Partial<Params>[] = [
            { rings: 12, sides: 3, tubeRadius: 0.01 },
            { rings: 400, sides: 48, tubeRadius: 0.4, fill: false },
            { p: 12, q: 12, minor: 1 },
            { p: 1, q: 0, minor: 0.05 },
            { curve: 'lissajous', freqA: 12, freqB: 1, freqC: 12, phase: 360 },
            { curve: 'lissajous', freqA: 1, freqB: 1, freqC: 1, phase: 0 },
            { twist: -12, bulge: 0.9, bulgeWaves: 40, lines: 'grid', gridStep: 16 },
            { pitch: 90, perspective: 1, scale: 2, yaw: 360, roll: 360 },
            { pitch: -90, perspective: 0, scale: 0.1, lines: 'both' },
        ]
        for (const over of cases) {
            const p = defaults({ rings: 120, sides: 8, ...over })
            const g = await art(p)
            for (const { points } of g) expect(points.every(Number.isFinite)).toBe(true)
        }
    })

    it('color: background, then shaded faces with strokes, no NaN', async () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        const p = defaults({ rings: 60, sides: 8 })
        knotTool.color!(target, p, { frame }, await knotTool.prepare!(p, { frame }))
        expect(calls[0].kind).toBe('rect')
        const paths = calls.slice(1)
        expect(paths.length).toBeGreaterThan(100)
        expect(paths.every((c) => c.kind === 'path')).toBe(true)
        for (const c of paths) {
            for (const line of c.args[0] as ArrayLike<number>[])
                expect(Array.from(line).every(Number.isFinite)).toBe(true)
            const color = (c.style.fill ?? c.style.stroke) as string
            expect(color).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    it('hidden lines do not leak through cracks between faces as short dashes', async () => {
        // dense rings, tube passing over itself: lines behind once showed through gaps between the face fills
        const p = defaults({ rings: 600, scale: 1.4, pitch: 40 })
        const visible = await artIn(p, a4)
        const short = visible.filter((l) => polylineLength(l.points) < 2).length
        expect(visible.length).toBeGreaterThan(0)
        expect(short).toBeLessThan(40)
    })
})

describe('knotTool pens', () => {
    const pens = async (over: Record<string, unknown>) => {
        const p = defaults({ rings: 60, sides: 8, penMode: 'multi', ringPen: 2, lengthPen: 3, ...over } as never)
        return new Set((await art(p)).map((l) => l.pen))
    }

    it('draws ring and lengthwise edges on their own pens, filled or not', async () => {
        for (const fill of [false, true]) {
            expect(await pens({ fill, lines: 'grid', gridStep: 1 })).toEqual(new Set([2, 3]))
            expect(await pens({ fill, lines: 'rings' })).toEqual(new Set([2]))
            expect(await pens({ fill, lines: 'lengthwise' })).toEqual(new Set([3]))
        }
    })

    it('in single mode both share a pen', async () => {
        expect(await pens({ penMode: 'single', lines: 'grid' })).toEqual(new Set([1]))
    })
})

describe('the Knot chain', () => {
    const tubeKeys = [...Object.keys(knotSheet).slice(0, 22), 'lightYaw', 'lightPitch']
    const colourKeys = [
        'shadow',
        'mid',
        'highlight',
        'fog',
        'strokeColor',
        'strokeAlpha',
        'strokeWidth',
        'bgAngle',
        'bgStart',
        'bgEnd',
        'colorSpace',
    ]

    it('Knot Tube has the 22 shape keys and the light of the sheet, Knot Colours the 11 colour keys, same specs', () => {
        expect(tubeKeys).toContain('fill')
        expect(tubeKeys[21]).toBe('scale')
        expect(Object.keys(knotTubeNode.params)).toEqual(tubeKeys)
        expect(Object.keys(knotColoursNode.params)).toEqual(colourKeys)
        expect(Object.keys(knotPensNode.params)).toEqual(['ringPen', 'lengthPen'])
        const sheet = knotSheet as Record<string, unknown>
        for (const [key, spec] of Object.entries(knotTubeNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(knotColoursNode.params)) expect(spec).toBe(sheet[key])
        // the pens have the multi-pen rule of their own, so a graph with no sheet hides them in single mode
        const bare = compileGraph(structureOf(getTemplate('knot')!.graph))
        const shown = (penMode: string) =>
            visibleParams(bare.params, { ...defaultParams(bare.params), penMode }, 'lineArt')
        for (const key of ['ringPen', 'lengthPen']) {
            expect(shown('single')).not.toContain(key)
            expect(shown('multi')).toContain(key)
        }
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset, hint and the rule of the pens', () => {
        expect(sharedSpecMismatches(knotSheet, knotChain)).toEqual({ checked: 13, mismatches: [] })
    })

    it('the compiled tool runs in the worker', () => {
        expect(knotTool.worker).toBe(true)
        expect(knotTubeNode.worker).toBe(true)
    })

    it('prepares the faces in Knot Tube; with Fill off Hidden Lines keeps no second copy', async () => {
        const p = defaults({ fill: false, rings: 60, sides: 8 })
        const data = await knotTool.prepare!(p, { frame })
        expect(Object.keys(data as object)).toEqual(['core', 'core-hidden'])
        const core = dataOf(data, 'core') as Core
        const n = core.depth.length
        expect(core.pts).toBeInstanceOf(Float64Array)
        expect(core.pts).toHaveLength(n * 10)
        expect(core.normals).toHaveLength(n * 3)
        expect(core.edges).toBeInstanceOf(Uint8Array)
        expect(core.ringOwner).toBeInstanceOf(Int32Array)
        expect(core.lengthOwner).toBeInstanceOf(Int32Array)
        expect(core.ringOwner).toHaveLength(n)
        expect(dataOf(data, 'core-hidden')).toBeNull()
        expect(dataOf(await knotTool.prepare!(defaults(), { frame }), 'core-hidden')).toMatchObject({ cut: true })
    })

    it('with Fill off the line count is that of before the split', async () => {
        const big = { w: 180, h: 267 }
        expect(await artIn(defaults({ fill: false }), big)).toHaveLength(239)
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        for (const fill of [true, false]) {
            const p = defaults({ fill })
            expect(() => knotTool.lineArt(p, { frame }, undefined)).toThrow()
            expect(() => knotTool.color!(target, p, { frame }, undefined)).toThrow()
        }
    })

    it('gives each edge its owner face as its shape and its kind as its part, the shapes in order', async () => {
        for (const fill of [true, false]) {
            const p = tube(defaults({ fill, lines: 'both', rings: 60, sides: 8 }))
            const data = await knotTubeNode.prepare!(p, { frame }, {}, noRun)
            const v: ShapeLines = knotTubeNode.lineArt(p, { frame }, {}, data)
            expect(v.count).toBe(2)
            expect(v.shapeCount).toBe(data.depth.length)
            expect(v.hides).toBe(fill)
            expect(v.prepared).toBe(true)
            expect(v.lines.length).toBeGreaterThan(v.shapeCount!)
            let last = 0
            for (const l of v.lines) {
                expect(Number.isInteger(l.shape)).toBe(true)
                expect(l.shape).toBeGreaterThanOrEqual(0)
                expect(l.shape).toBeLessThan(v.shapeCount!)
                expect([0, 1]).toContain(l.part)
                expect(l.points).toHaveLength(4)
                // grouped by the owner, far to near
                expect(l.shape).toBeGreaterThanOrEqual(last)
                last = l.shape!
            }
            if (fill) {
                expect(v.fills).toHaveLength(v.shapeCount!)
                expect(v.fills![0]).toEqual([Array.from(data.pts.subarray(0, 10))])
            } else expect(v.fills).toBeUndefined()
        }
    })

    it('shows the pens as before: in multi mode, for the kinds of line drawn, also with one added node', () => {
        const s = structureOf(getTemplate('knot')!.graph)
        const added = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(added.id.startsWith('graph:')).toBe(true)
        for (const tool of [knotTool, added]) {
            for (const penMode of ['single', 'multi']) {
                for (const lines of ['rings', 'lengthwise', 'both', 'grid']) {
                    const values = { ...defaultParams(tool.params), penMode, lines }
                    const visible = visibleParams(tool.params, values, 'lineArt')
                    expect(visible.includes('ringPen')).toBe(penMode === 'multi' && lines !== 'lengthwise')
                    expect(visible.includes('lengthPen')).toBe(penMode === 'multi' && lines !== 'rings')
                }
            }
        }
    })
})

describe('the Knot nodes in odd graphs', () => {
    const ctx = { frame }
    const small = { rings: 60, sides: 8, lines: 'both' }
    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const arts: { pen: number; points: number[] }[][] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, pens: [1, 2], ringPen: 2, lengthPen: 3, ...over }
            arts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)))
        }
        const p = { ...defaultParams(tool.params), ...over }
        const calls: { kind: string; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) =>
                    void calls.push({ kind, style: args.at(-1) as Style }),
        })
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return { counts: arts.map((a) => a.length), pens: arts.map((a) => new Set(a.map((l) => l.pen))), calls }
    }
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'position', 'border', 'plot']
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }
    /** The Knot template with the node `id` and its wires removed and `wires` added. */
    function without(id: string, wires: Wire[]): GraphStructure {
        const s = structureOf(getTemplate('knot')!.graph)
        return {
            nodes: s.nodes.filter((n) => n.id !== id),
            wires: [...s.wires.filter((w) => w.from !== id && w.to !== id), ...wires],
        }
    }
    const edgesOf = async (fill: boolean) => {
        const p = tube(defaults({ ...small, fill } as Partial<Params>))
        const data = await knotTubeNode.prepare!(p, ctx, {}, noRun)
        return knotTubeNode.lineArt(p, ctx, {}, data).lines.length
    }

    it('Review Focus 3: runs Knot Tube straight into Knot Colours: every edge, whole, on pen 1', async () => {
        for (const fill of [true, false]) {
            const { counts, pens, calls } = await run(chain('knot-tube', 'knot-colours'), { ...small, fill })
            expect(counts).toEqual([await edgesOf(fill), await edgesOf(fill)])
            expect(pens).toEqual([new Set([1]), new Set([1])])
            expect(calls[0].kind).toBe('rect')
            expect(calls.length).toBeGreaterThan(100)
        }
    })

    it('Review Focus 3: runs the chain without Join Edges: one line for each piece', async () => {
        const tool = toolFor(without('core-join', [{ from: 'core-pens', to: 'core-colours', input: 'shapes' }]))
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens } = await run(tool, over)
            const data = await tool.prepare!({ ...defaultParams(tool.params), ...over }, ctx)
            const hidden = dataOf(data, 'core-hidden') as { lines: PackedParts } | null
            const pieces = hidden ? hidden.lines.ends.length : await edgesOf(false)
            expect(counts).toEqual([pieces, pieces])
            expect(pens).toEqual([new Set([1]), new Set([2, 3])])
            expect(counts[0]).toBeGreaterThan((await run(knotTool, over)).counts[0])
        }
    })

    it('Review Focus 3: runs the chain without Knot Pens: the edges join on pen 1', async () => {
        const tool = toolFor(without('core-pens', [{ from: 'core-hidden', to: 'core-join', input: 'shapes' }]))
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens, calls } = await run(tool, over)
            expect(pens).toEqual([new Set([1]), new Set([1])])
            // single mode before: one pen for both kinds
            expect(counts[0]).toBe((await run(knotTool, over)).counts[0])
            expect(calls[0].kind).toBe('rect')
        }
    })

    it('Review Focus 3: runs the chain with Spread Pens in place of Knot Pens: the pens of the list', async () => {
        const s = structureOf(getTemplate('knot')!.graph)
        const tool = toolFor({
            nodes: s.nodes.map((n) => (n.id === 'core-pens' ? { id: n.id, type: 'spread-pens' } : n)),
            wires: s.wires,
        })
        for (const fill of [true, false]) {
            const { counts, pens } = await run(tool, { ...small, fill })
            expect(counts[1]).toBeGreaterThan(0)
            expect(pens).toEqual([new Set([1]), new Set([1, 2])])
        }
    })

    it('Review Focus 4: runs Knot Tube through Hidden Lines, Knot Pens and Join Edges into Ramp Colours', async () => {
        const tool = chain('knot-tube', 'hidden-lines', 'knot-pens', 'join-edges', 'ramp-colours')
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens, calls } = await run(tool, over)
            expect(counts).toEqual((await run(knotTool, over)).counts)
            expect(pens).toEqual([new Set([1]), new Set([2, 3])])
            // no background, no fog: the faces in ramp colours
            expect(calls.length).toBeGreaterThan(100)
            expect(calls.every((c) => c.kind === 'path')).toBe(true)
            for (const c of calls) expect((c.style.fill ?? c.style.stroke) as string).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    it('Review Focus 4: runs Wave Lines into Knot Colours: no depth, no fog, each fill the ramp colour of its t', async () => {
        const tool = chain('wave-lines', 'fill-below', 'hidden-lines', 'spread-pens', 'knot-colours')
        for (const fill of [true, false]) {
            const { counts, calls } = await run(tool, { fill })
            expect(counts[0]).toBeGreaterThan(0)
            const p: Record<string, ParamValue> = { ...defaultParams(tool.params), fill }
            const data = await waveLinesNode.prepare!(p as never, ctx, { pattern: ZERO_FIELD }, noRun)
            const ts = waveLinesNode.paints!(p as never, ctx, { pattern: ZERO_FIELD }, data).shapes.map((s) => s.t)
            const shade = colorRamp([p.shadow, p.mid, p.highlight] as string[], p.colorSpace as string)
            expect(calls[0].kind).toBe('rect')
            const fills = calls.slice(1).filter((c) => c.style.fillOpacity !== undefined)
            expect(fills.map((c) => c.style.fill)).toEqual(ts.map(shade))
        }
    })

    it('Knot Colours fades only the shapes with a depth, over their depths, with no NaN', () => {
        const styles: Style[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                () =>
                (...args: unknown[]) =>
                    void styles.push(args.at(-1) as Style),
        })
        const p = { ...defaultParams(knotColoursNode.params), fog: 1 } as never
        const shapes = [{ t: 0 }, { t: 0.5, depth: 1 }, { t: 1, depth: 3 }, { t: 1 }].map((s) => ({
            ...s,
            paint: (t: VectorTarget, fill: { fill: string }) => t.path([[0, 0, 1, 1]], true, fill as never),
        }))
        knotColoursNode.color!(target, p, ctx, { shapes: { strokeUnit: 1, shapes } }, undefined)
        const fills = styles.slice(1).map((s) => s.fill)
        const d = defaultParams(knotColoursNode.params)
        const shade = colorRamp([d.shadow, d.mid, d.highlight] as string[], d.colorSpace as string)
        const fog = colorRamp([d.bgStart as string], d.colorSpace as string)(0)
        // no depth: no fog; the farthest of those with a depth: all fog; the nearest: none
        expect(fills).toEqual([shade(0), fog, shade(1), shade(1)])
    })
})

import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import { colorRamp, linearGradient } from '../color/mix'
import { compileGraph } from '../graph/compile'
import { getNodeType } from '../graph/nodes'
import { defineNode, type NodeLookup, type ShapeLines } from '../graph/types'
import { seesaw } from '../form'
import type { ParamSpec, ParamValue } from '../define'
import { draftPrepare } from '../draft'
import { noRun } from '../graph/test-nodes'
import { defaultParams } from '../params'
import { occludeGeometry, packParts, unpackParts, unpackPieces, type PackedParts } from '../occlude'
import { getTool } from '../registry'
import { backgroundNode } from './background'
import { hiddenLinesNode } from './hidden-lines'
import { rampColoursNode } from './ramp-colours'

const frame = { w: 100, h: 50 }
const num = (label: string, d: number) =>
    ({ kind: 'number', label, min: 0, max: 10, step: 1, default: d, hint: label }) as const

/** `n` overlapping squares, back to front, then `empty` shapes with no lines; they hide what is behind them. */
const squares = defineNode({
    type: 'squares',
    name: 'Squares',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: {
        n: num('N', 3),
        empty: num('Empty', 0),
        hides: { kind: 'toggle', label: 'Hides', default: true, hint: 'H' },
    },
    lineArt: (p) => ({
        count: p.n + p.empty,
        hides: p.hides,
        lines: Array.from({ length: p.n }, (_, i) => {
            const x = 10 + i * 10
            return { part: i, points: [x, 10, x + 20, 10, x + 20, 30, x, 30, x, 10] }
        }),
    }),
    paints: (p) => ({
        strokeUnit: 2,
        shapes: Array.from({ length: p.n + p.empty }, (_, i) => ({
            t: i / 4,
            paint: (target: VectorTarget, fill, stroke) => target.rect(i, 0, 1, 1, { ...fill, ...stroke }),
        })),
    }),
})
/** A source of art: one line on pen 3, painted as a rect. */
const line = defineNode({
    type: 'line',
    name: 'Line',
    category: 'source',
    inputs: [],
    output: 'art',
    params: {},
    lineArt: () => [{ pen: 3, points: [0, 0, 5, 5] }],
    color: (target) => target.rect(1, 2, 3, 4, { fill: '#123456' }),
})

const lookup: NodeLookup = (t) => [squares, line].find((n) => n.type === t) ?? getNodeType(t)

type Chain = [string, string][]
/** `nodes` wired in a line, in order, ending in the plot node `plot`. */
const chain = (...nodes: Chain) => chainWith(lookup, nodes)
function chainWith(types: NodeLookup, nodes: Chain) {
    const all = [...nodes, ['plot', 'plot']]
    return compileGraph(
        {
            nodes: all.map(([id, type]) => ({ id, type })),
            wires: all.slice(1).map(([to], i) => ({
                from: all[i][0],
                to,
                input: getNodeType(all[i + 1][1])!.inputs[0].key,
            })),
        },
        types
    )
}
const FULL: Chain = [
    ['s', 'squares'],
    ['h', 'hidden-lines'],
    ['sp', 'spread-pens'],
    ['r', 'ramp-colours'],
]

function recorder() {
    const calls: unknown[][] = []
    const target = { rect: (...args: unknown[]) => void calls.push(['rect', ...args]) } as unknown as VectorTarget
    return { target, calls }
}
// untyped values: the tests read the params of nodes that the lookup chooses
const params = (tool: ReturnType<typeof chain>, over: Record<string, ParamValue> = {}): Record<string, any> => ({
    ...defaultParams(tool.params),
    ...over,
})
const parts = (g: { pen: number; points: number[] }[]) => g.map((l) => l.pen)

describe('unpackPieces', () => {
    it('gives the points of unpackParts and the stored parts', () => {
        const packed = packParts([
            { pen: 2, points: [0, 0, 1, 1] },
            { pen: 0, points: [5, 5, 6, 6, 7, 7] },
            { pen: 2, points: [9, 9, 8, 8] },
        ])
        const pieces = unpackPieces(packed)
        expect(pieces.map((l) => l.part)).toEqual([2, 0, 2])
        expect(pieces.map((l) => l.points)).toEqual(unpackParts(packed, [0, 1, 2]).map((l) => l.points))
    })
})

describe('hidden lines', () => {
    /** The work that Hidden Lines counts for a chain with it, for the full result and for a draft. */
    function countsOf(nodes: Chain, over: Record<string, ParamValue>, size: { w: number; h: number }) {
        let work = 0
        let leftOut: ShapeLines['leftOut']
        // counts, and gives no lines: the settings near the limit would take seconds
        const counting: typeof hiddenLinesNode = {
            ...hiddenLinesNode,
            prepare: (p, ctx, inputs, run) => {
                leftOut = (inputs.shapes as ShapeLines).leftOut
                const spendHiding = (w: number) => {
                    work = w
                    throw COUNTED
                }
                try {
                    return hiddenLinesNode.prepare!(p, ctx, inputs, { ...run, spendHiding })
                } catch (e) {
                    if (e !== COUNTED) throw e
                    return null
                }
            },
        }
        const tool = chainWith((t) => (t === 'hidden-lines' ? counting : getNodeType(t)), nodes)
        const p = params(tool, over)
        const run = () => void tool.prepare!(p, { frame: size })
        run()
        const full = work
        expect(draftPrepare(run).coarse).toBe(true)
        return { full, draft: work, leftOut }
    }
    const COUNTED = new Error('counted')

    it('prepares the packed visible lines of the shapes, one pen index each', () => {
        const tool = chain(...FULL)
        const p = params(tool)
        const data = tool.prepare!(p, { frame }) as { h: unknown }
        const shapes = [0, 1, 2].map((i) => {
            const x = 10 + i * 10
            return { lines: [[x, 10, x + 20, 10, x + 20, 30, x, 30, x, 10]], pen: i }
        })
        expect(data.h).toEqual({ lines: packParts(occludeGeometry(shapes, frame)), count: 3, cut: true })
    })

    it.each([
        ['the full result', (fn: () => unknown) => fn()],
        ['a draft', draftPrepare],
    ])('refuses Grid at all its slider limits before the loop: %s', (_name, mode) => {
        const grid = getTool('grid')!
        const p = defaultParams(grid.params)
        for (const [key, spec] of Object.entries<ParamSpec>(grid.params)) if (spec.kind === 'number') p[key] = spec.max
        const run = (over: object) =>
            mode(() => grid.prepare!({ ...p, fill: true, ...over }, { frame: { w: 180, h: 267 } }))
        expect(() => run({})).toThrow('Hidden Lines needs too much calculation')
        // the same lines draw with Fill off, as the message says
        expect(() => run({ fill: false })).not.toThrow()
    })

    it('refuses fast waves in a draft too, as the full result', () => {
        const waves = getTool('waves')!
        const over = { rows: 400, detail: 2000, shape: 'square', amplitude: 20, ampMorph: 3, marginX: 0, marginY: 0 }
        const p = { ...defaultParams(waves.params), ...over, frequency: 40, harmonicAmp: 1, harmonicRatio: 12, tilt: 1 }
        const run = () => waves.prepare!(p, { frame: { w: 100, h: 1189 } })
        expect(run).toThrow('Hidden Lines needs too much calculation')
        expect(() => draftPrepare(run)).toThrow('Hidden Lines needs too much calculation')
    })

    it.each<[string, string, Record<string, ParamValue>, hatched?: boolean]>([
        ['slow waves of many points', 'wave-lines', { detail: 2000, rows: 10 }],
        ['fast waves', 'wave-lines', { detail: 2000, rows: 10, amplitude: 20, frequency: 40 }],
        ['flat rows', 'lifted-rows', { detail: 2000, rows: 10, flat: true }],
        ['a cloth of rows', 'cloth', { detail: 600, rows: 20 }],
        ['a cloth of rows and columns', 'cloth', { detail: 600, rows: 20, lines: 'both' }],
        ['rings', 'squaddle-shapes', { shapes: 20 }],
        ['rings with a hatch', 'squaddle-shapes', { shapes: 20, hatchSpacing: 5 }, true],
    ])('counts a draft as the full result to 1 %%: %s', (_name, type, over, hatched) => {
        const nodes: Chain = [['s', type], ...(hatched ? ([['x', 'hatch']] as Chain) : []), ...FULL.slice(1)]
        const { full, draft } = countsOf(nodes, over, { w: 180, h: 267 })
        expect(Math.abs(draft / full - 1)).toBeLessThan(0.01)
    })

    it('counts no lines that a draft leaves out for rings of a hatch only: their outlines only hide', () => {
        const nodes: Chain = [['s', 'squaddle-shapes'], ['x', 'hatch'], ...FULL.slice(1)]
        const over = { shapes: 20, hatchSpacing: 5, headingStyle: 'hatchOnly' }
        const { full, draft, leftOut } = countsOf(nodes, over, { w: 180, h: 267 })
        expect(leftOut!.lines).toBe(0)
        expect(leftOut!.fills).toBeGreaterThan(0)
        expect(Math.abs(draft / full - 1)).toBeLessThan(0.01)
    })

    it.each<[string, Record<string, ParamValue>, least: number]>([
        ['points that the full rows do not have', { frequency: 40, detail: 720, ampMorph: 3 }, 0.99],
        // the draft misses some of the sharp tops: this gap stays
        ['fewer points for each wave', { frequency: 40, detail: 2000, phase: 11 }, 0.95],
    ])('does not count a draft of fast triangle waves above the full result: %s', (_name, over, least) => {
        const waves = { rows: 400, shape: 'triangle', amplitude: 20, marginX: 0, marginY: 0, swell: 0, freqMorph: 0 }
        const p = { ...waves, phaseStep: 0, harmonicAmp: 0, ...over }
        const { full, draft } = countsOf([['s', 'wave-lines'], ...FULL.slice(1)], p, { w: 100, h: 1189 })
        expect(draft / full).toBeLessThanOrEqual(1.01)
        expect(draft / full).toBeGreaterThan(least)
    })

    it('keeps a shape with no lines in the count', () => {
        const tool = chain(...FULL)
        const data = tool.prepare!(params(tool, { empty: 1 }), { frame }) as { h: { count: number } }
        expect(data.h.count).toBe(4)
    })

    it('hides lines: fewer points than the input, parts kept, pens from the pen list', () => {
        const tool = chain(...FULL)
        const p = params(tool, { penMode: 'multi', pens: [1, 2, 3] })
        const data = tool.prepare!(p, { frame })
        const art = tool.lineArt(p, { frame }, data)
        expect(art.length).toBeGreaterThan(0)
        expect(new Set(parts(art))).toEqual(new Set([1, 2, 3]))
        const all = tool.lineArt({ ...p, hides: false }, { frame }, undefined)
        // the front squares cut the ones behind them into more, shorter pieces
        expect(art.length).toBe(5)
        expect(all).toHaveLength(3)
    })

    it('without hiding prepares all lines, which draw as the input does', () => {
        const tool = chain(...FULL)
        const p = params(tool, { hides: false, penMode: 'multi', pens: [4, 5, 6] })
        const data = tool.prepare!(p, { frame }) as { h: unknown }
        const lines = [0, 1, 2].map((i) => {
            const x = 10 + i * 10
            return { pen: i, points: [x, 10, x + 20, 10, x + 20, 30, x, 30, x, 10] }
        })
        expect(data.h).toEqual({ lines: packParts(lines), count: 3, cut: false })
        expect(tool.lineArt(p, { frame }, data)).toEqual(tool.lineArt(p, { frame }, null))
        expect(tool.lineArt(p, { frame }, data).map((l) => l.pen)).toEqual([4, 5, 6])
    })

    it('with no data gives all lines, parts kept', () => {
        const tool = chain(...FULL)
        const p = params(tool, { penMode: 'multi', pens: [7, 8, 9] })
        const art = tool.lineArt(p, { frame }, null)
        expect(art).toHaveLength(3)
        expect(parts(art)).toEqual([7, 8, 9])
    })

    /** Squares → Hidden Lines → Ramp Colours → Plot, with a count of the line art runs of the squares. */
    function spied() {
        const counter = { reads: 0 }
        const spy = defineNode({
            ...squares,
            type: 'spy',
            lineArt: (p, ctx, i, d) => (counter.reads++, squares.lineArt(p, ctx, i, d)),
        })
        const types: NodeLookup = (t) => (t === 'spy' ? spy : lookup(t))
        const tool = compileGraph(
            {
                nodes: [
                    { id: 's', type: 'spy' },
                    { id: 'h', type: 'hidden-lines' },
                    { id: 'r', type: 'ramp-colours' },
                    { id: 'plot', type: 'plot' },
                ],
                wires: [
                    { from: 's', to: 'h', input: 'shapes' },
                    { from: 'h', to: 'r', input: 'shapes' },
                    { from: 'r', to: 'plot', input: 'art' },
                ],
            },
            types
        )
        return { tool, counter }
    }

    it('without hiding reads the source once in prepare and not in the line art with that data', () => {
        const { tool, counter } = spied()
        const p = params(tool, { hides: false })
        const data = tool.prepare!(p, { frame })
        expect(counter.reads).toBe(1)
        tool.lineArt(p, { frame }, data)
        expect(counter.reads).toBe(1)
    })

    it('does not read its input when it has data', () => {
        const { tool, counter } = spied()
        const p = params(tool)
        const data = tool.prepare!(p, { frame })
        const before = counter.reads
        tool.lineArt(p, { frame }, data)
        expect(counter.reads).toBe(before)
    })

    /** Two open rows, back to front: row 0 at y 30, row 1 at y 20; with `outlines` each hides the area below it. */
    const rows = (over: Partial<ShapeLines> = {}, outlines = true): ShapeLines => ({
        count: 2,
        hides: true,
        lines: [
            { part: 0, points: [10, 30, 90, 30] },
            { part: 1, points: [10, 20, 90, 20] },
        ],
        ...(outlines && {
            fills: [[[0, 30, 100, 30, 100, 50, 0, 50, 0, 30]], [[0, 20, 100, 20, 100, 50, 0, 50, 0, 20]]],
        }),
        ...over,
    })
    const run = (v: ShapeLines) => {
        const data = hiddenLinesNode.prepare!({} as never, { frame }, { shapes: v }, noRun)
        return { data, out: hiddenLinesNode.lineArt({} as never, { frame }, { shapes: v }, data as never) }
    }

    it('hides with the outlines of the shapes when they have them, and says the lines are cut', () => {
        const v = rows()
        const { data, out } = run(v)
        const shapes = [0, 1].map((i) => ({ lines: [v.lines[i].points], fill: v.fills![i], pen: i }))
        expect(data).toEqual({ lines: packParts(occludeGeometry(shapes, frame)), count: 2, cut: true })
        // the row below the front row is hidden; the outlines are used up
        expect(out.lines.map((l) => l.part)).toEqual([1])
        expect(out).toEqual({
            count: 2,
            lines: unpackPieces((data as { lines: PackedParts }).lines),
            hides: false,
            cut: true,
        })
        expect(out).not.toHaveProperty('fills')
    })

    it('hides with the lines of an open shape when it has no outlines: an open row hides nothing', () => {
        const { data, out } = run(rows({}, false))
        expect(data).toMatchObject({ count: 2, cut: true })
        expect(out.lines.map((l) => l.part).sort()).toEqual([0, 1])
    })

    it('keeps no data for lines that the source prepared and that hide nothing; the line art is the input', () => {
        const v = rows({ hides: false, prepared: true })
        const { data, out } = run(v)
        expect(data).toBeNull()
        expect(out).toBe(v)
    })

    it('gives no pens, with data and without', () => {
        const prepared = rows({ hides: false, prepared: true, pens: [3, 4] })
        const { pens: _, ...rest } = prepared
        expect(run(prepared)).toEqual({ data: null, out: rest })
        expect(run(prepared).out).not.toHaveProperty('pens')
        for (const v of [rows({ pens: [3, 4] }), rows({ hides: false, pens: [3, 4] }, false)])
            expect(run(v).out).not.toHaveProperty('pens')
    })

    it('keeps the cut of lines that a Hidden Lines before it cut', () => {
        const v = rows({ hides: false, cut: true }, false)
        const { data, out } = run(v)
        expect(data).toMatchObject({ cut: true })
        expect(out).toEqual({ count: 2, lines: v.lines, hides: false, cut: true })
        // two Hidden Lines in a row
        expect(run(out).out.cut).toBe(true)
    })

    it('packs the lines of a source that did not prepare them, and says they are not cut', () => {
        const v = rows({ hides: false }, false)
        const { data, out } = run(v)
        expect(data).toEqual({
            lines: packParts(v.lines.map((l) => ({ pen: l.part, points: l.points }))),
            count: 2,
            cut: false,
        })
        expect(out).toEqual({ count: 2, lines: v.lines, hides: false, cut: false })
    })

    /** The outline of the square of shape `i` of the squares source. */
    const square = (i: number) => {
        const x = 10 + i * 10
        return [x, 10, x + 20, 10, x + 20, 30, x, 30, x, 10]
    }
    const dataLines = (d: unknown) => unpackPieces((d as { lines: PackedParts }).lines)

    it('hides by the shape of each line and gives each piece the part of its line', () => {
        const byPart = run({ count: 3, hides: true, lines: [0, 1, 2].map((i) => ({ part: i, points: square(i) })) })
        const v: ShapeLines = {
            count: 3,
            shapeCount: 3,
            hides: true,
            lines: [0, 1, 2].map((i) => ({ part: 2 - i, shape: i, points: square(i) })),
        }
        const { data, out } = run(v)
        const pieces = dataLines(byPart.data)
        expect(pieces.length).toBeGreaterThan(3)
        expect(data).toMatchObject({ count: 3, cut: true })
        expect(dataLines(data)).toEqual(pieces.map((l) => ({ part: 2 - l.part, points: l.points })))
        expect(out).toEqual({ count: 3, lines: dataLines(data), hides: false, cut: true })
    })

    /**
     * Two faces, each with a line of part 0 and one of part 1, in mixed list order: face 0 (back) is a box at x 10–50,
     * face 1 (front) a box at x 30–70; `empty`: a third face with no lines, a box at x 0–20 in front of both.
     */
    const faces = (empty = false): ShapeLines => {
        const box = (x0: number, x1: number, y0: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]
        return {
            count: 2,
            shapeCount: empty ? 3 : 2,
            hides: true,
            lines: [
                { part: 1, shape: 0, points: [10, 40, 50, 40] },
                { part: 0, shape: 1, points: [30, 0, 30, 50] },
                { part: 0, shape: 0, points: [10, 10, 50, 10] },
                { part: 1, shape: 1, points: [70, 0, 70, 50] },
            ],
            fills: [[box(10, 50, 10, 40)], [box(30, 70, 0, 50)], ...(empty ? [[box(0, 20, 0, 50)]] : [])],
        }
    }

    it('hides the lines of a face behind a nearer face; the parts are the line kinds', () => {
        const v = faces()
        const { data, out } = run(v)
        const shapes = [0, 1].map((s) => {
            const ls = v.lines.filter((l) => l.shape === s)
            return { lines: ls.map((l) => l.points), pens: ls.map((l) => l.part), fill: v.fills![s] }
        })
        expect(data).toEqual({ lines: packParts(occludeGeometry(shapes, frame)), count: 2, cut: true })
        expect(out).toMatchObject({ count: 2, hides: false, cut: true })
        expect(new Set(out.lines.map((l) => l.part))).toEqual(new Set([0, 1]))
        // the two edges of the near face, then the far face's edges up to x 30: in the order of the list
        expect(out.lines.map((l) => [l.part, l.points[0], l.points[1]])).toEqual([
            [0, 30, 0],
            [1, 70, 0],
            [1, 10, 40],
            [0, 10, 10],
        ])
        for (const l of out.lines.slice(2))
            for (let k = 0; k < l.points.length; k += 2) expect(l.points[k]).toBeLessThan(30.5)
    })

    it('lets a face with no lines hide with its outline', () => {
        const { out } = run(faces(true))
        expect(out.lines).toHaveLength(4)
        for (const l of out.lines.slice(2)) {
            for (let k = 0; k < l.points.length; k += 2) expect(l.points[k]).toBeGreaterThan(19.5)
            expect(l.points[0]).toBeLessThan(20.5)
        }
    })

    it('takes the part as the shape of a line with no shape, and leaves out a line of no shape in range', () => {
        const v = faces()
        const odd: ShapeLines = {
            ...v,
            lines: [
                { part: 1, points: v.lines[0].points },
                ...v.lines.slice(1),
                { part: 0, shape: 2, points: [0, 0, 100, 50] },
                { part: 1, shape: -1, points: [0, 50, 100, 0] },
            ],
        }
        // the first line has no shape: its part 1 puts it on the near face, where nothing hides it
        expect(run(odd).out.lines.map((l) => [l.part, l.points[0], l.points[1]])).toEqual([
            [1, 10, 40],
            [0, 30, 0],
            [1, 70, 0],
            [0, 10, 10],
        ])
    })

    it('with shapes that hide nothing keeps the paths of today: the input, or the packed lines with no shape', () => {
        const v = { ...faces(), hides: false, fills: undefined }
        const prepared = { ...v, prepared: true }
        expect(run(prepared)).toEqual({ data: null, out: prepared })
        expect(run(prepared).out).toBe(prepared)
        const { data, out } = run(v)
        expect(data).toEqual({
            lines: packParts(v.lines.map((l) => ({ pen: l.part, points: l.points }))),
            count: 2,
            cut: false,
        })
        expect(out).toEqual({
            count: 2,
            lines: v.lines.map((l) => ({ part: l.part, points: l.points })),
            hides: false,
            cut: false,
        })
        for (const l of out.lines) expect(l).not.toHaveProperty('shape')
        expect(out).not.toHaveProperty('shapeCount')
    })

    it('gives a second Hidden Lines after the first the same lines, still cut', () => {
        const first = run(faces()).out
        const second = run(first).out
        expect(second).toEqual(first)
        expect(second.cut).toBe(true)
    })

    it('is a heavy node that uses the frame', () => {
        expect(hiddenLinesNode).toMatchObject({ worker: true, prepareUsesFrame: true, prepareDeps: [] })
    })
})

describe('spread pens', () => {
    it('gives every shape pen 1 in single mode', () => {
        const tool = chain(...FULL)
        const p = params(tool, { hides: false, penMode: 'single', pen: 1, pens: [2, 5] })
        expect(parts(tool.lineArt(p, { frame }, null))).toEqual([1, 1, 1])
    })

    it('spreads the pen list over the shapes in multi mode, counting hidden shapes', () => {
        const tool = chain(...FULL)
        const p = params(tool, { n: 3, empty: 1, hides: false, penMode: 'multi', pens: [1, 2, 3] })
        // shape 3 has no lines but takes part in the spread: 4 shapes give [1, 1, 2, 3], 3 shapes would give [1, 2, 3]
        expect(parts(tool.lineArt(p, { frame }, undefined))).toEqual([1, 1, 2])
    })
})

describe('ramp colours', () => {
    it('takes the pen of each line from its part, or pen 1 with no pens', () => {
        const tool = chain(...FULL)
        const p = params(tool, { hides: false, penMode: 'multi', pens: [4, 5, 6] })
        expect(parts(tool.lineArt(p, { frame }, undefined))).toEqual([4, 5, 6])
        const bare = chain(['s', 'squares'], ['r', 'ramp-colours'])
        const art = bare.lineArt(params(bare, { penMode: 'multi' }), { frame }, undefined)
        expect(parts(art)).toEqual([1, 1, 1])
    })

    it('paints each shape with the ramps, the alpha scales and the stroke unit, in the key order of the tool', () => {
        const tool = chain(...FULL)
        const p = params(tool, { fillAlphaScale: 0.5, strokeAlphaScale: -0.25 })
        const { target, calls } = recorder()
        tool.color!(target, p, { frame }, undefined)
        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd], p.colorSpace)
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd], p.colorSpace)
        expect(calls).toHaveLength(3)
        calls.forEach((c, i) => {
            const t = i / 4
            expect(c.slice(0, 5)).toEqual(['rect', i, 0, 1, 1])
            expect(c[5]).toEqual({
                fill: fillRamp(t),
                fillOpacity: p.fillAlpha * seesaw(0.5, t),
                stroke: strokeRamp(t),
                strokeOpacity: p.strokeAlpha * seesaw(-0.25, t),
                strokeWidth: p.strokeWidth * 2,
            })
            expect(Object.keys(c[5] as object)).toEqual([
                'fill',
                'fillOpacity',
                'stroke',
                'strokeOpacity',
                'strokeWidth',
            ])
        })
    })

    it('leaves the fill opacity at the fill alpha with no scale', () => {
        const tool = chain(...FULL)
        const p = params(tool, { fillAlphaScale: 0 })
        const { target, calls } = recorder()
        tool.color!(target, p, { frame }, undefined)
        for (const c of calls) expect(Object.is((c[5] as { fillOpacity: number }).fillOpacity, p.fillAlpha)).toBe(true)
    })

    it('has its params in the order of the brief, with the colour params last', () => {
        expect(Object.keys(rampColoursNode.params).slice(0, 11)).toEqual([
            'fillStart',
            'fillMid',
            'fillEnd',
            'fillAlpha',
            'fillAlphaScale',
            'strokeStart',
            'strokeMid',
            'strokeEnd',
            'strokeAlpha',
            'strokeWidth',
            'strokeAlphaScale',
        ])
        expect(Object.keys(rampColoursNode.params)).toContain('colorSpace')
    })
})

describe('background', () => {
    it('draws the gradient rect, then the art of its input; the line art is the input', () => {
        const tool = chain(['l', 'line'], ['b', 'background'])
        const p = params(tool, { bgAngle: 45, bgStart: '#112233', bgEnd: '#445566' })
        const { target, calls } = recorder()
        tool.color!(target, p, { frame }, undefined)
        expect(calls).toEqual([
            ['rect', 0, 0, 100, 50, { fill: linearGradient(frame, 45, ['#112233', '#445566'], 10) }],
            ['rect', 1, 2, 3, 4, { fill: '#123456' }],
        ])
        expect(tool.lineArt({ ...p, penMode: 'multi' }, { frame }, undefined)).toEqual([
            { pen: 3, points: [0, 0, 5, 5] },
        ])
        expect(Object.keys(backgroundNode.params)).toEqual(['bgAngle', 'bgStart', 'bgEnd'])
    })
})

describe('unwired and misplaced nodes', () => {
    const NODES = ['hidden-lines', 'spread-pens', 'ramp-colours', 'background']
    it.each(['single', 'multi'])('runs every node with no input in %s mode', (penMode) => {
        for (const type of NODES) {
            const tool = chain(
                ['x', type],
                ...((getNodeType(type)!.output === 'shapes' ? [['r', 'ramp-colours']] : []) as Chain)
            )
            const p = params(tool, { penMode })
            const data = tool.prepare?.(p, { frame })
            expect(tool.lineArt(p, { frame }, data)).toEqual([])
            // with no source the tool has no colour mode
            expect(tool.color).toBeUndefined()
        }
    })

    it.each(['single', 'multi'])('runs a source straight into Ramp Colours in %s mode', (penMode) => {
        const tool = chain(['s', 'squares'], ['r', 'ramp-colours'])
        const p = params(tool, { penMode, pens: [2, 3] })
        expect(parts(tool.lineArt(p, { frame }, undefined))).toEqual([1, 1, 1])
    })

    it.each(['single', 'multi'])('drops the pens when Spread Pens comes before Hidden Lines (%s)', (penMode) => {
        const tool = chain(['s', 'squares'], ['sp', 'spread-pens'], ['h', 'hidden-lines'], ['r', 'ramp-colours'])
        const p = params(tool, { penMode, pens: [2, 3], hides: false })
        const data = tool.prepare!(p, { frame })
        expect(parts(tool.lineArt(p, { frame }, data))).toEqual([1, 1, 1])
    })
})

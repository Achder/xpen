import { polylineLength } from '@xpen/vector/geometry'
import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import { colorRamp } from '../color/mix'
import type { ParamValue } from '../define'
import { displaceSheet, liftedRowsNode } from '../displace/displace'
import { compileGraph } from '../graph/compile'
import { getNodeType } from '../graph/nodes'
import { noRun } from '../graph/test-nodes'
import { defineNode, type AnyNodeType, type NodeLookup, type ShapeLines } from '../graph/types'
import { joinByPen, occludeGeometry, packLines, packParts } from '../occlude'
import { defaultParams } from '../params'
import { edgesBelow } from '../rows'
import { waveLinesNode, wavesSheet } from '../waves/waves'
import { connectRowsNode } from './connect-rows'
import { fillBelowNode } from './fill-below'
import { hiddenLinesNode } from './hidden-lines'
import { joinLinesNode } from './join-lines'
import { plainBackgroundNode } from './plain-background'
import { shapeGeometry } from './ramp-colours'

const frame = { w: 100, h: 50 }
const ctx = { frame }

/** Row 0 (back) dips from y 10 to y 30 in the middle; row 1 (front) runs straight at y 20. */
const ROWS = [
    [10, 10, 50, 30, 90, 10],
    [10, 20, 90, 20],
]
/** The rows above as a source: they hide what is behind them with Fill on, as Waves does. */
const rowSource = defineNode({
    type: 'test-rows',
    name: 'Test Rows',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: { fill: { kind: 'toggle', label: 'Fill', default: true, hint: 'F' } },
    lineArt: (p) => ({ count: ROWS.length, lines: ROWS.map((points, part) => ({ part, points })), hides: p.fill }),
    paints: () => ({
        strokeUnit: 1,
        shapes: ROWS.map((points, i) => ({
            t: i,
            paint: (target: VectorTarget, _fill, stroke) => target.path([points], false, stroke),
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
const lookup: NodeLookup = (t) => [rowSource, line].find((n) => n.type === t) ?? getNodeType(t)

/** `nodes` (id = type) wired in a line, in order, ending in the plot node. */
function chain(...types: string[]) {
    const all = [...types, 'plot']
    return compileGraph(
        {
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: lookup(to)!.inputs[0].key })),
        },
        lookup
    )
}
// untyped values: the tests read the params of nodes that the lookup chooses
const params = (tool: ReturnType<typeof chain>, over: Record<string, ParamValue> = {}): Record<string, any> => ({
    ...defaultParams(tool.params),
    ...over,
})
function recorder() {
    const calls: unknown[][] = []
    const record =
        (name: string) =>
        (...args: unknown[]) =>
            void calls.push([name, ...args])
    const target = { rect: record('rect'), path: record('path'), ellipse: record('ellipse') } as unknown as VectorTarget
    return { target, calls }
}
const shapes = (over: Partial<ShapeLines>): ShapeLines => ({ count: 0, lines: [], hides: false, ...over })

describe('rows helpers', () => {
    it('closes a row down past the frame, from its last point to its first', () => {
        expect(edgesBelow([10, 10, 50, 30, 90, 10], frame)).toEqual([90, 10, 90, 51, 10, 51, 10, 10])
        expect(edgesBelow([0, 70, 10, 60], frame)).toEqual([10, 60, 10, 71, 0, 71, 0, 70])
    })
})

describe('fill below', () => {
    it('lets a row hide what is below it: the row behind keeps only what is not below the row in front', () => {
        const tool = chain('test-rows', 'fill-below', 'hidden-lines', 'ramp-colours')
        const p = params(tool)
        const data = tool.prepare!(p, ctx) as Record<string, unknown>
        const occluded = ROWS.map((row, i) => ({ lines: [row], fill: [row, edgesBelow(row, frame)], pen: i }))
        expect(data['hidden-lines']).toEqual({
            lines: packParts(occludeGeometry(occluded, frame)),
            count: 2,
            cut: true,
        })
        const art = tool.lineArt(p, ctx, data)
        // row 1 whole, row 0 in two pieces: its dip below y 20 is gone
        expect(art).toHaveLength(3)
        for (const l of art.slice(1))
            for (let k = 1; k < l.points.length; k += 2) expect(l.points[k]).toBeLessThan(20.1)
        // without Fill Below an open row hides nothing
        const bare = chain('test-rows', 'hidden-lines', 'ramp-colours')
        expect(bare.lineArt(p, ctx, bare.prepare!(p, ctx))).toHaveLength(2)
    })

    it('gives each shape its lines, then the edges below them, as the outlines it hides with', () => {
        const v = shapes({
            count: 3,
            hides: true,
            lines: [
                { part: 1, points: [0, 5, 10, 5] },
                { part: 0, points: [0, 1, 10, 1] },
                { part: 1, points: [20, 5, 30, 6] },
            ],
        })
        const out = fillBelowNode.lineArt({} as never, ctx, { shapes: v }, undefined as never)
        expect(out).toEqual({
            ...v,
            fills: [
                [
                    [0, 1, 10, 1],
                    [10, 1, 10, 51, 0, 51, 0, 1],
                ],
                [[0, 5, 10, 5], [20, 5, 30, 6], edgesBelow([0, 5, 10, 5], frame), edgesBelow([20, 5, 30, 6], frame)],
                [],
            ],
        })
    })

    it('uses the outlines of the source when it has them, not the lines', () => {
        const outline = [0, 2, 50, 2, 100, 2]
        const v = shapes({ count: 1, hides: true, lines: [{ part: 0, points: [0, 2, 10, 2] }], fills: [[outline]] })
        const out = fillBelowNode.lineArt({} as never, ctx, { shapes: v }, undefined as never)
        expect(out.fills).toEqual([[outline, edgesBelow(outline, frame)]])
        expect(out.lines).toBe(v.lines)
    })

    it('passes shapes that hide nothing as they are', () => {
        const v = shapes({ count: 1, lines: [{ part: 0, points: [0, 0, 1, 1] }] })
        expect(fillBelowNode.lineArt({} as never, ctx, { shapes: v }, undefined as never)).toBe(v)
    })

    it('gives the outlines by shape, keeps the shape count, and Hidden Lines then hides by shape', () => {
        // the rows above with their parts swapped: row 0 (back) is shape 0 on part 1; shape 2 has no lines
        const v = shapes({
            count: 2,
            shapeCount: 3,
            hides: true,
            lines: [
                { part: 1, shape: 0, points: ROWS[0] },
                { part: 0, shape: 1, points: ROWS[1] },
            ],
        })
        const below = fillBelowNode.lineArt({} as never, ctx, { shapes: v }, undefined as never)
        expect(below).toEqual({ ...v, fills: [...ROWS.map((row) => [row, edgesBelow(row, frame)]), []] })
        const data = hiddenLinesNode.prepare!({}, ctx, { shapes: below }, noRun)
        const occluded = ROWS.map((row, i) => ({ lines: [row], pens: [1 - i], fill: [row, edgesBelow(row, frame)] }))
        expect(data).toEqual({ lines: packParts(occludeGeometry(occluded, frame)), count: 2, cut: true })
        const out = hiddenLinesNode.lineArt({}, ctx, { shapes: below }, data as never) as ShapeLines
        // row 0 (part 1) in two pieces: its dip below y 20 is gone; row 1 (part 0) whole
        expect(out.lines.map((l) => l.part)).toEqual([0, 1, 1])
        for (const l of out.lines.slice(1))
            for (let k = 1; k < l.points.length; k += 2) expect(l.points[k]).toBeLessThan(20.1)
    })

    it('has no params and no paints', () => {
        expect(fillBelowNode.params).toEqual({})
        expect(fillBelowNode).not.toHaveProperty('paints')
    })
})

describe('row sources straight into Hidden Lines', () => {
    const small = { rows: 12, detail: 40 }
    const art = (types: string[], over: Record<string, ParamValue> = {}) => {
        const tool = chain(...types, 'ramp-colours')
        const p = params(tool, { ...small, ...over })
        return tool.lineArt(p, ctx, tool.prepare!(p, ctx))
    }
    const sources: [string, string[], Record<string, ParamValue>][] = [
        ['Wave Lines', ['row-noise', 'wave-lines'], { amplitude: 3 }],
        ['Lifted Rows', ['hills', 'lifted-rows'], {}],
        ['Lifted Rows with Flat Lines off', ['hills', 'lifted-rows'], { flat: false }],
    ]
    it.each(sources)('%s hide the area below each row, as with Fill Below', (_, source, over) => {
        const want = art([...source, 'fill-below', 'hidden-lines'], over)
        expect(want).not.toEqual(art([...source, 'fill-below'], over))
        expect(art([...source, 'hidden-lines'], over)).toEqual(want)
        // nodes between that pass or spread the shapes
        expect(art([...source, 'spread-pens', 'connect-rows', 'hidden-lines'], over)).toEqual(want)
        expect(art([...source, 'hatch', 'join-edges', 'join-lines', 'hidden-lines'], over)).toEqual(want)
    })

    it('Fill Below closes the rows and takes the flag off; Hidden Lines gives none', () => {
        const v = shapes({
            count: 2,
            hides: true,
            below: true,
            lines: ROWS.map((points, part) => ({ part, points })),
        })
        const closed = fillBelowNode.lineArt({} as never, ctx, { shapes: v }, undefined as never)
        expect(closed.fills).toEqual(ROWS.map((row) => [row, edgesBelow(row, frame)]))
        expect(closed).not.toHaveProperty('below')
        const data = hiddenLinesNode.prepare!({}, ctx, { shapes: v }, noRun)
        expect(data).toEqual(hiddenLinesNode.prepare!({}, ctx, { shapes: closed }, noRun))
        expect(hiddenLinesNode.lineArt({}, ctx, { shapes: v }, data as never)).not.toHaveProperty('below')
    })
})

describe('connect rows', () => {
    const four = (over: Partial<ShapeLines> = {}) =>
        shapes({
            count: 4,
            pens: [1, 1, 2, 2],
            lines: [0, 1, 2, 3].map((i) => ({ part: i, points: [0, i, 5, i + 0.5, 10, i] })),
            ...over,
        })
    const connect = (v: ShapeLines, on = true) =>
        connectRowsNode.lineArt({ connect: on } as never, ctx, { shapes: v }, undefined as never)

    it('joins each run of neighbouring rows on one pen into one line, every second row reversed', () => {
        const v = four()
        expect(connect(v)).toEqual({
            ...v,
            lines: [
                { part: 0, points: [0, 0, 5, 0.5, 10, 0, 10, 1, 5, 1.5, 0, 1] },
                { part: 2, points: [0, 2, 5, 2.5, 10, 2, 10, 3, 5, 3.5, 0, 3] },
            ],
        })
    })

    it('starts a new run when the pen changes, also back to a pen seen before; no pens: one run', () => {
        expect(connect(four({ pens: [1, 2, 1, 1] })).lines.map((l) => l.part)).toEqual([0, 1, 2])
        const one = connect(four({ pens: undefined })).lines
        expect(one).toHaveLength(1)
        expect(one[0].points).toHaveLength(24)
        expect(one[0].points.slice(18)).toEqual([10, 3, 5, 3.5, 0, 3])
    })

    it('passes the input with connect off, while the shapes hide, and when the lines are cut', () => {
        const v = four()
        expect(connect(v, false)).toBe(v)
        const hiding = four({ hides: true })
        expect(connect(hiding)).toBe(hiding)
        const cut = four({ cut: true })
        expect(connect(cut)).toBe(cut)
    })

    it('takes one very long row and keeps its points', () => {
        const points = Array.from({ length: 600_000 }, (_, k) => k)
        const v = shapes({ count: 1, lines: [{ part: 0, points }] })
        expect(connect(v).lines).toEqual([{ part: 0, points }])
    })

    it('has the connect toggle of Waves, without its rule', () => {
        const { visibleWhen: _, ...spec } = wavesSheet.connect
        expect(connectRowsNode.params).toEqual({ connect: spec })
        expect(connectRowsNode.params.connect).not.toHaveProperty('visibleWhen')
    })
})

describe('join lines', () => {
    const pieces = (over: Partial<ShapeLines> = {}) =>
        shapes({
            count: 4,
            cut: true,
            pens: [1, 2, 1, 3],
            lines: [
                { part: 0, points: [0, 0, 5, 0] },
                { part: 1, points: [0, 10, 5, 10] },
                { part: 2, points: [5.1, 0, 10, 0] },
                { part: 3, points: [20, 20, 20.5, 20] },
            ],
            ...over,
        })
    const join = (v: ShapeLines) => joinLinesNode.lineArt({} as never, ctx, { shapes: v }, undefined as never)

    it('joins the pieces of each pen, keeps the part of the first piece of the pen, drops lines under 1 mm', () => {
        const v = pieces()
        expect(join(v)).toEqual({
            ...v,
            lines: [
                { part: 0, points: [0, 0, 5, 0, 10, 0] },
                { part: 1, points: [0, 10, 5, 10] },
            ],
        })
    })

    it('gives the geometry of a join by pen and the length filter, for 3 pens in mixed order', () => {
        const v = shapes({
            count: 7,
            cut: true,
            pens: [2, 1, 3, 2, 1, 3, 2],
            lines: [
                { part: 3, points: [10, 0, 12, 0] },
                { part: 0, points: [0, 0, 5, 0] },
                { part: 1, points: [0, 5, 3, 5] },
                { part: 2, points: [0, 9, 0.4, 9] },
                { part: 6, points: [5.2, 0, 10, 0] },
                { part: 4, points: [3, 5, 3, 9] },
                { part: 5, points: [0.4, 9, 2, 9] },
                { part: 0, points: [40, 40, 40.3, 40] },
            ],
        })
        const geometry = v.lines.map((l) => ({ pen: v.pens![l.part], points: l.points }))
        const direct = joinByPen(geometry, 0.25).filter((l) => polylineLength(l.points) >= 1)
        expect(direct.map((l) => l.pen)).toEqual([2, 1, 3])
        expect(shapeGeometry(join(v))).toEqual(direct)
    })

    it('joins all pieces as pen 1 without pens', () => {
        const v = pieces({ pens: undefined })
        expect(join(v).lines).toEqual([
            { part: 0, points: [0, 0, 5, 0, 10, 0] },
            { part: 0, points: [0, 10, 5, 10] },
        ])
    })

    it('passes lines that are not cut as they are', () => {
        const v = pieces({ cut: undefined })
        expect(join(v)).toBe(v)
        const whole = pieces({ cut: false })
        expect(join(whole)).toBe(whole)
    })

    it('has no params', () => {
        expect(joinLinesNode.params).toEqual({})
    })
})

describe('plain background', () => {
    it('draws one rect in the colour as lower-case hex, then the art of its input; the line art is the input', () => {
        const tool = chain('line', 'plain-background')
        const p = params(tool, { background: '#0D0B14' })
        const { target, calls } = recorder()
        tool.color!(target, p, ctx, undefined)
        expect(calls).toEqual([
            ['rect', 0, 0, 100, 50, { fill: '#0d0b14' }],
            ['rect', 1, 2, 3, 4, { fill: '#123456' }],
        ])
        expect(tool.lineArt({ ...p, penMode: 'multi' }, ctx, undefined)).toEqual([{ pen: 3, points: [0, 0, 5, 5] }])
    })

    it('has the background colour of Displace', () => {
        expect(plainBackgroundNode.params).toEqual({ background: displaceSheet.background })
    })
})

describe('shape geometry', () => {
    it('gives each line the pen of its part, or pen 1 with no pens', () => {
        const lines = [
            { part: 1, points: [0, 0, 1, 1] },
            { part: 0, points: [2, 2, 3, 3] },
        ]
        expect(shapeGeometry(shapes({ count: 2, lines, pens: [4, 5] }))).toEqual([
            { pen: 5, points: [0, 0, 1, 1] },
            { pen: 4, points: [2, 2, 3, 3] },
        ])
        expect(shapeGeometry(shapes({ count: 2, lines })).map((l) => l.pen)).toEqual([1, 1])
    })
})

describe('the fill ramp of the colour nodes', () => {
    /** One shape that keeps the fourth argument of each paint call. */
    const ramps: unknown[] = []
    const rampSpy = defineNode({
        type: 'ramp-spy',
        name: 'Ramp Spy',
        category: 'source',
        inputs: [],
        output: 'shapes',
        params: {},
        lineArt: () => shapes({ count: 1, lines: [{ part: 0, points: [0, 0, 1, 1] }] }),
        paints: () => ({ strokeUnit: 1, shapes: [{ t: 0, paint: (...args: unknown[]) => void ramps.push(args[3]) }] }),
    })
    const types: NodeLookup = (t) => (t === 'ramp-spy' ? rampSpy : lookup(t))

    it.each([
        ['ramp-colours', ['fillStart', 'fillMid', 'fillEnd']],
        ['wave-colours', ['fillStart', 'fillEnd']],
    ])('%s gives paint its fill ramp', (type, keys) => {
        const tool = compileGraph(
            {
                nodes: [
                    { id: 's', type: 'ramp-spy' },
                    { id: 'c', type },
                    { id: 'plot', type: 'plot' },
                ],
                wires: [
                    { from: 's', to: 'c', input: 'shapes' },
                    { from: 'c', to: 'plot', input: 'art' },
                ],
            },
            types
        )
        const p = params(tool, { fillStart: '#102030', fillEnd: '#c0a080' })
        ramps.length = 0
        tool.color!(recorder().target, p, ctx, undefined)
        expect(ramps).toHaveLength(1)
        const ramp = ramps[0] as (t: number) => string
        expect(typeof ramp).toBe('function')
        const expected = colorRamp(
            keys.map((k) => p[k]),
            p.colorSpace
        )
        for (const t of [0, 0.5, 1]) expect(ramp(t)).toBe(expected(t))
    })
})

describe('the row nodes in odd graphs', () => {
    /** The line art in both pen modes and the colour calls of a chain; each must run. */
    function run(types: string[], over: Record<string, ParamValue> = {}) {
        const tool = chain(...types)
        const counts = ['single', 'multi'].map((penMode) => {
            const p = params(tool, { penMode, pens: [1, 2], ...over })
            return tool.lineArt(p, ctx, tool.prepare?.(p, ctx)).length
        })
        const p = params(tool, over)
        const { target, calls } = recorder()
        tool.color!(target, p, ctx, tool.prepare?.(p, ctx))
        return { counts, calls }
    }
    const ringCount = () => run(['swirly-rings', 'ramp-colours'], { fill: false }).counts[0]

    it('runs a hiding source straight into Ramp Colours: all lines, all shapes painted', () => {
        expect(run(['test-rows', 'ramp-colours'])).toMatchObject({ counts: [2, 2], calls: { length: 2 } })
        const rings = run(['swirly-rings', 'ramp-colours'])
        expect(rings.counts[0]).toBeGreaterThan(1)
        expect(rings.counts).toEqual([rings.counts[0], rings.counts[0]])
        expect(rings.calls.length).toBeGreaterThan(0)
    })

    it('runs the row chain with no Fill Below: open rows hide nothing, the cut lines are not connected', () => {
        const chainNoFill = ['test-rows', 'hidden-lines', 'spread-pens', 'connect-rows', 'join-lines', 'ramp-colours']
        expect(run(chainNoFill, { connect: true })).toMatchObject({ counts: [2, 2], calls: { length: 2 } })
    })

    it('runs the row chain with no Hidden Lines: the shapes still hide, nothing is connected or joined', () => {
        const noHidden = ['test-rows', 'fill-below', 'spread-pens', 'connect-rows', 'join-lines', 'ramp-colours']
        expect(run(noHidden, { connect: true })).toMatchObject({ counts: [2, 2], calls: { length: 2 } })
        // with Fill off the rows connect: one line in single mode, one per pen in multi mode
        expect(run(noHidden, { connect: true, fill: false }).counts).toEqual([1, 2])
    })

    it('runs Swirly Rings through Fill Below and Hidden Lines', () => {
        const { counts, calls } = run(['swirly-rings', 'fill-below', 'hidden-lines', 'ramp-colours'])
        expect(counts[0]).toBeGreaterThan(0)
        expect(counts[1]).toBe(counts[0])
        expect(calls).toEqual(run(['swirly-rings', 'ramp-colours']).calls)
    })

    it('runs Swirly Rings into Connect Rows', () => {
        const n = ringCount()
        // the rings hide: no connect
        expect(run(['swirly-rings', 'connect-rows', 'ramp-colours'], { connect: true }).counts).toEqual([n, n])
        // the rings are whole: all on pen 1 become one line
        const open = run(['swirly-rings', 'connect-rows', 'ramp-colours'], { connect: true, fill: false })
        expect(open.counts[0]).toBe(1)
        expect(open.calls.length).toBeGreaterThan(0)
    })

    it('runs the row source into Join Lines with no Hidden Lines: the lines are not cut, nothing joins', () => {
        expect(run(['test-rows', 'join-lines', 'ramp-colours'])).toMatchObject({ counts: [2, 2], calls: { length: 2 } })
    })

    it('drops the pens of Spread Pens before Hidden Lines with Fill on and with Fill off', () => {
        const tool = chain('wave-lines', 'fill-below', 'spread-pens', 'hidden-lines', 'wave-colours')
        for (const fill of [true, false]) {
            const p = params(tool, { fill, penMode: 'multi', pens: [2, 5], rows: 10, detail: 20 })
            const pens = new Set(tool.lineArt(p, ctx, tool.prepare!(p, ctx)).map((l) => l.pen))
            expect([fill, [...pens]]).toEqual([fill, [1]])
        }
    })

    it('runs Plain Background after rings and rows', () => {
        const rings = run(['swirly-rings', 'ramp-colours', 'plain-background'])
        expect(rings.calls[0]).toEqual(['rect', 0, 0, 100, 50, { fill: colorRamp(['#0d0b14'], 'oklch')(0) }])
        expect(rings.counts).toEqual(run(['swirly-rings', 'ramp-colours']).counts)
        const rows = run(['test-rows', 'fill-below', 'hidden-lines', 'join-lines', 'ramp-colours', 'plain-background'])
        expect(rows.calls).toHaveLength(3)
    })
})

describe('the prepared row sources', () => {
    /** The rows above packed, with a count of the reads of the packed points. */
    function counted() {
        const packed = packLines(ROWS)
        const read = { count: 0 }
        return {
            read,
            rows: {
                ends: packed.ends,
                get points() {
                    read.count++
                    return packed.points
                },
            },
        }
    }
    const sources: [string, AnyNodeType, (rows: unknown) => unknown][] = [
        ['Wave Lines', waveLinesNode, (rows) => ({ rows, t: Float64Array.of(0, 1) })],
        ['Lifted Rows', liftedRowsNode, (rows) => ({ rows, pieces: rows, pieceRow: Uint32Array.of(0, 1) })],
    ]
    it.each(sources)(
        '%s unpacks its lines at the first read: with Fill off, Hidden Lines prepares none',
        (_, node, data) => {
            const { read, rows } = counted()
            const v = node.lineArt({ fill: false }, ctx, {}, data(rows)) as ShapeLines
            expect(hiddenLinesNode.prepare!({}, ctx, { shapes: v }, noRun)).toBeNull()
            expect(read.count).toBe(0)
            expect(v.lines).toEqual(ROWS.map((points, part) => ({ part, points })))
            expect(v.lines).toBe(v.lines)
            expect(read.count).toBe(1)
        }
    )
})

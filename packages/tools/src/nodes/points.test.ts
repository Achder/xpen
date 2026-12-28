import { describe, expect, it, vi } from 'vitest'
import type { ParamValue, Tool, ToolContext } from '../define'
import { draftPrepare } from '../draft'
import { compileGraph } from '../graph/compile'
import { ZERO_FIELD, type Field, type FieldContext, type Points } from '../graph/field'
import { allPoints } from '../graph/test-nodes'
import type { GraphStructure } from '../graph/types'
import { defaultParams } from '../params'
import { gridTool } from '../registry'
import { hashOf, recordColor } from '../test-variants'
import { displacePointsNode, gridLinesNode, gridPointsNode, scalePointsNode } from './points'

// counts the noise calculations; the real function still runs
const noise = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../noise', async (importOriginal) => {
    const real = await importOriginal<typeof import('../noise')>()
    const simplex3: typeof real.simplex3 = (x, y, z) => (noise.calls++, real.simplex3(x, y, z))
    return { ...real, simplex3 }
})

type Values = Record<string, ParamValue>
type Size = { w: number; h: number }

const SMALL = { w: 100, h: 150 }
const BIG = { w: 180, h: 267 }

/** The Grid tool as atoms: the noise bends the points, the points give the lines, then the chain of the Grid template. */
function atomGraph(): GraphStructure {
    const nodes: [string, string][] = [
        ['noise', 'noise'],
        ['octaves', 'octaves'],
        ['freq', 'frequency'],
        ['points', 'grid-points'],
        ['displace', 'displace-points'],
        ['scale', 'scale-points'],
        ['lines', 'grid-lines'],
        ['hidden', 'hidden-lines'],
        ['pens', 'fabric-pens'],
        ['join', 'join-edges'],
        ['colours', 'grid-colours'],
        ['place', 'position'],
        ['border', 'border'],
        ['plot', 'plot'],
    ]
    const wires: [string, string, string][] = [
        ['noise', 'octaves', 'field'],
        ['octaves', 'freq', 'field'],
        ['freq', 'displace', 'x'],
        ['points', 'displace', 'points'],
        ['displace', 'scale', 'points'],
        ['scale', 'lines', 'points'],
        ['lines', 'hidden', 'shapes'],
        ['hidden', 'pens', 'shapes'],
        ['pens', 'join', 'shapes'],
        ['join', 'colours', 'shapes'],
        ['colours', 'place', 'art'],
        ['place', 'border', 'art'],
        ['border', 'plot', 'art'],
    ]
    return {
        nodes: nodes.map(([id, type]) => ({ id, type })),
        wires: wires.map(([from, to, input]) => ({ from, to, input })),
    }
}

/** The keys of the Grid tool that have another name on the atoms. */
const RENAMED: Record<string, string> = {
    noiseFreq: 'frequency',
    xShapes: 'columns',
    yShapes: 'rows',
    xAmp: 'xAmount',
    yAmp: 'yAmount',
}
const renamed = (key: string) => (Object.hasOwn(RENAMED, key) ? RENAMED[key] : key)
const atomValues = (p: Values): Values => Object.fromEntries(Object.entries(p).map(([k, v]) => [renamed(k), v]))
const gridValues = (over: Values = {}): Values => ({ ...defaultParams(gridTool.params), ...over })

const COLUMNS = { yStrokeWidth: 0.2 }
const cases: { name: string; over: Values }[] = [
    { name: 'default', over: {} },
    { name: 'columns', over: COLUMNS },
    { name: 'only columns', over: { xStrokeWidth: 0, yStrokeWidth: 0.2 } },
    { name: 'widths 0', over: { xStrokeWidth: 0, yStrokeWidth: 0 } },
    { name: 'moved', over: { ...COLUMNS, xOffset: 0.2, yOffset: -0.1, scale: 1.3, xAmp: -0.5, yAmp: 0.3 } },
    {
        name: 'noise changed',
        over: { ...COLUMNS, noiseFreq: 1.7, time: 0.3, octaves: 4, lacunarity: 1.6, gain: 0.6, seed: 0.77 },
    },
    { name: 'xShapes 1', over: { ...COLUMNS, xShapes: 1 } },
    { name: 'yShapes 1', over: { ...COLUMNS, yShapes: 1 } },
    {
        name: 'border place',
        over: { ...COLUMNS, border: true, borderInset: 5, placeRotation: 30, placeScale: 150, placeX: 10 },
    },
]
const compared = cases.flatMap((c) =>
    [true, false].flatMap((fill) =>
        [SMALL, BIG].map((frame) => ({
            name: `${c.name}${fill ? '' : ' no fill'} ${frame.w}x${frame.h}`,
            over: { ...c.over, fill },
            frame,
        }))
    )
)

/** Everything that a tool gives for these values. */
async function outputOf(tool: Tool<any, any>, p: Values, frame: Size, draft = false) {
    const run = () => tool.prepare!(p, { frame })
    const data = await (draft ? draftPrepare(run).value : run())
    return {
        lineArt: hashOf(tool.lineArt(p, { frame }, data)),
        colour: recordColor(tool, p, { frame }, data),
        messages: tool.messages!(p, data),
    }
}

const ctx: ToolContext = { frame: SMALL }
/** Points in rows and columns, as Grid Points gives them. */
const pointsOf = (columns: number, rows: number, offset = 0): Points =>
    gridPointsNode.lineArt({ columns, rows, xOffset: offset, yOffset: 0 }, ctx, {}, undefined)
const amounts = { xAmount: 0.5, yAmount: 0.5 }
/** The displacement of 2 × 2 points with these inputs. */
const displace = (inputs: Partial<{ points: Points; x: Field; y: Field }>, p = amounts) =>
    displacePointsNode.prepare!(
        p,
        ctx,
        { points: pointsOf(2, 2), x: ZERO_FIELD, y: ZERO_FIELD, ...inputs },
        // a new key for each call: no cache answers
        (input) => (Object.hasOwn(inputs, input) ? `${input}${keys++}` : '')
    ) as { displacement: Float32Array }
let keys = 0

describe('the atoms of the grid', () => {
    const atoms = compileGraph(atomGraph())

    it('has a param for each param of the Grid tool', () => {
        expect(Object.keys(atoms.params).sort()).toEqual(Object.keys(gridTool.params).map(renamed).sort())
    })

    it.each(compared)('draws what Warped Grid draws: $name', { timeout: 60_000 }, async ({ over, frame }) => {
        const p = gridValues(over)
        const q = atomValues(p)
        expect(await outputOf(atoms, q, frame)).toEqual(await outputOf(gridTool, p, frame))
        const gestures = (tool: Tool<any, any>, values: Values) => tool.canvas!(values, frame, undefined)
        const want = JSON.stringify(gestures(gridTool, p), (k, v) => (k === 'key' ? renamed(v) : v))
        expect(JSON.stringify(gestures(atoms, q))).toBe(want)
    })

    it.each([0.1, 0.59, 1, 1.3, 2])(
        'draws the draft that Warped Grid draws: scale %d',
        { timeout: 60_000 },
        async (scale) => {
            for (const frame of [SMALL, BIG]) {
                const p = gridValues({ ...COLUMNS, scale })
                const q = atomValues(p)
                const draft = await outputOf(atoms, q, frame, true)
                expect(draft).toEqual(await outputOf(gridTool, p, frame, true))
                expect(draft.lineArt).not.toBe((await outputOf(atoms, q, frame)).lineArt)
                expect(draftPrepare(() => atoms.prepare!(q, { frame })).coarse).toBe(true)
            }
        }
    )

    it('prepares again for the scale of the points, also with no Hidden Lines', () => {
        const g = atomGraph()
        const wires = g.wires.filter((w) => w.from !== 'hidden' && w.to !== 'hidden')
        const tool = compileGraph({ ...g, wires: [...wires, { from: 'lines', to: 'pens', input: 'shapes' }] })
        expect(tool.prepareDeps).toContain('scale')
        expect(tool.prepareDeps).not.toContain('fill')
    })

    it.each([
        { name: 'no x field', cut: 'freq', lines: true },
        { name: 'no points', cut: 'points', lines: false },
        { name: 'no wire into Grid Lines', cut: 'scale', lines: false },
    ])('Review Focus 1: missing wires draw a straight grid or nothing: $name', async ({ cut, lines }) => {
        const g = atomGraph()
        const tool = compileGraph({ ...g, wires: g.wires.filter((w) => w.from !== cut) })
        for (const fill of [true, false]) {
            const still = gridValues({ ...COLUMNS, fill, xShapes: 4, yShapes: 3, xAmp: 0, yAmp: 0 })
            // the amounts stay: with no field they move nothing
            const p = { ...atomValues(still), xAmount: 0.5, yAmount: 0.5 }
            for (const draft of [true, false]) {
                const { lineArt, colour } = await outputOf(tool, p, SMALL, draft)
                const straight = await outputOf(gridTool, still, SMALL, draft)
                expect(lineArt).toBe(lines ? straight.lineArt : hashOf([]))
                if (lines) expect(colour).toBe(straight.colour)
            }
        }
    })

    it('a wired y field bends the other direction with its own pattern', async () => {
        const g = atomGraph()
        const tool = compileGraph({
            nodes: [...g.nodes, { id: 'second', type: 'noise' }],
            wires: [...g.wires, { from: 'second', to: 'displace', input: 'y' }],
        })
        const p = atomValues(gridValues({ fill: false, xShapes: 5, yShapes: 6 }))
        const draw = async (t: Tool<any, any>, values: Values) =>
            t
                .lineArt(values, { frame: SMALL }, await t.prepare!(values, { frame: SMALL }))
                .flatMap((l) => [...l.points])
        const one = await draw(compileGraph(g), p)
        const two = await draw(tool, { ...defaultParams(tool.params), ...p })
        const axis = (values: number[], a: number) => values.filter((_, i) => i % 2 === a)
        expect(two).toHaveLength(5 * 6 * 2)
        expect(axis(two, 0)).toEqual(axis(one, 0))
        expect(axis(two, 1).filter((v, i) => v === axis(one, 1)[i])).toEqual([])
    })

    it('an offset change calculates no noise', () => {
        // a seed no other test uses, so nothing is kept yet
        const p = atomValues(gridValues({ xShapes: 5, yShapes: 6, seed: 0.1234 }))
        const run = (over: Values) => {
            noise.calls = 0
            const draft = draftPrepare(() => atoms.prepare!({ ...p, ...over }, { frame: SMALL }))
            const inDraft = noise.calls
            const full = atoms.prepare!({ ...p, ...over }, { frame: SMALL })
            return { draft: inDraft, full: noise.calls - inDraft, data: [draft.value, full] as Record<string, any>[] }
        }
        const first = run({})
        expect(first.draft).toBeGreaterThan(0)
        // the draft leaves out fine octaves
        expect(first.full).toBeGreaterThan(first.draft)
        const kept = first.data.map((d) => d.displace.displacement.slice())
        // the buffers of a result are transferred out of the worker, so they must be copies
        for (const d of first.data) d.displace.displacement.fill(9)
        for (const xOffset of [0.01, 0.02]) {
            const next = run({ xOffset })
            expect([next.draft, next.full]).toEqual([0, 0])
            expect(next.data.map((d) => d.displace.displacement)).toEqual(kept)
        }
        expect(run({ seed: 0.99 }).full).toBe(first.full)
        expect(run({ seed: 0.99, columns: 6 }).full).toBeGreaterThan(0)
    })
})

describe('a drag of an amount', () => {
    const atoms = compileGraph(atomGraph())
    const base = atomValues(gridValues({ xShapes: 5, yShapes: 6, seed: 0.31 }))
    const draft = (yAmount: number) => {
        noise.calls = 0
        const data = draftPrepare(() => atoms.prepare!({ ...base, yAmount }, { frame: BIG })).value as Record<
            string,
            any
        >
        return { calls: noise.calls, displacement: data.displace.displacement as Float32Array }
    }

    it('calculates no noise while the same octaves count, and a fresh draft when they change', () => {
        const first = draft(0.6)
        expect(first.calls).toBeGreaterThan(0)
        const near = draft(0.601)
        expect(near.calls).toBe(0)
        expect(near.displacement).toEqual(first.displacement)
        const far = draft(1)
        expect(far.calls).toBeGreaterThan(first.calls)
        // other seeds empty the draft cache
        for (const seed of [0.91, 0.92, 0.93, 0.94]) {
            draftPrepare(() => atoms.prepare!({ ...base, seed }, { frame: BIG }))
        }
        const fresh = draft(1)
        expect(fresh.calls).toBe(far.calls)
        expect(far.displacement).toEqual(fresh.displacement)
    })
})

it('two Displace Points nodes in one graph keep their results', () => {
    const g = atomGraph()
    const tool = compileGraph({
        nodes: [...g.nodes, { id: 'second', type: 'displace-points' }, { id: 'other', type: 'noise' }],
        wires: [
            ...g.wires.filter((w) => w.from !== 'displace'),
            { from: 'displace', to: 'second', input: 'points' },
            { from: 'other', to: 'second', input: 'x' },
            { from: 'second', to: 'scale', input: 'points' },
        ],
    })
    const p = { ...defaultParams(tool.params), columns: 5, rows: 6, seed: 0.17 }
    const run = (xOffset: number) => {
        noise.calls = 0
        draftPrepare(() => tool.prepare!({ ...p, xOffset }, { frame: SMALL }))
        tool.prepare!({ ...p, xOffset }, { frame: SMALL })
        return noise.calls
    }
    expect(run(0)).toBeGreaterThan(0)
    expect(run(0.1)).toBe(0)
})

// Each node doubles the length of the lines: 10 are 100 m, from 60 on the steps of a 64-bit number are longer than a
// pixel, 189 (all that fit in a graph) are past the 32-bit numbers of the lines. The timeout is the check that it ends.
it.each([10, 20, 60, 130, 189])('%d Scale Points in a row at 2 end', { timeout: 60_000 }, (count) => {
    const g = atomGraph()
    const row = ['scale', ...Array.from({ length: count - 1 }, (_, i) => `s${i}`)]
    const apart = ['place', 'border', 'scale']
    const tool = compileGraph({
        nodes: [...g.nodes.filter((n) => !apart.includes(n.id)), ...row.map((id) => ({ id, type: 'scale-points' }))],
        wires: [
            ...g.wires.filter((w) => !apart.includes(w.from) && !apart.includes(w.to)),
            ...row.map((to, i) => ({ from: i === 0 ? 'displace' : row[i - 1], to, input: 'points' })),
            { from: row[count - 1], to: 'lines', input: 'points' },
            { from: 'colours', to: 'plot', input: 'art' },
        ],
    })
    const values = defaultParams(tool.params)
    for (const [flat, { key }] of Object.entries(tool.owners)) if (key === 'scale') values[flat] = 2
    for (const fill of [true, false]) {
        const p = { ...values, yStrokeWidth: 0.2, fill }
        for (const data of [
            draftPrepare(() => tool.prepare!(p, { frame: BIG })).value,
            tool.prepare!(p, { frame: BIG }),
        ]) {
            const art = tool.lineArt(p, { frame: BIG }, data)
            expect(art.every((l) => l.points.every(Number.isFinite))).toBe(true)
            recordColor(tool, p, { frame: SMALL }, data)
        }
    }
})

describe('Displace Points', () => {
    /** A field that gives its variant + 1 and records it. */
    const recorder = (seen: FieldContext[]): Field => ({
        cost: () => 1,
        sample(at, c, out) {
            seen.push(c)
            out.fill(c.variant + 1, 0, at.x.length)
        },
    })

    it('samples a wired y with variant 0 and the x field with variant 1 in its place', () => {
        const [x, y]: FieldContext[][] = [[], []]
        displace({ x: recorder(x) })
        expect(x.map((c) => c.variant)).toEqual([0, 1])
        displace({ y: recorder(y) })
        expect(y.map((c) => c.variant)).toEqual([0])
    })

    it('counts the work of both directions before it calculates', () => {
        const heavy: Field = {
            cost: () => 6_000_000,
            sample: () => {
                throw new Error('sampled')
            },
        }
        const refused = 'This pattern needs too much calculation. Use fewer octaves or fewer points.'
        // 4 points: 24,000,000 for one direction, 48,000,000 for both
        expect(() => displace({ x: heavy })).toThrow(refused)
        expect(() => displace({ x: heavy, y: heavy })).toThrow(refused)
        expect(() => displace({ y: heavy })).toThrow('sampled')
    })

    it('takes a value that is not finite as 0', () => {
        const values = [NaN, Infinity, -Infinity, 0.5]
        const field: Field = { cost: () => 1, sample: (_at, _c, out) => out.set(values) }
        expect(Array.from(displace({ x: field }).displacement)).toEqual([0, 0, 0, 0, 0, 0, 0.5, 0.5])
    })

    it('does nothing to the points when both amounts are 0', () => {
        const still = { xAmount: 0, yAmount: 0 }
        const points = pointsOf(2, 2)
        const x: Field = { cost: () => 1, sample: (_at, _c, out) => void out.fill(1) }
        const data = draftPrepare(() => displace({ points, x }, still)).value
        const moved = displacePointsNode.lineArt(still, ctx, { points, x, y: ZERO_FIELD }, data)
        expect(allPoints(moved)).toEqual(allPoints(points))
    })
})

it.each([
    [0, 3],
    [3, 0],
    [1, 1],
])('points with %i columns and %i rows pass every node', (columns, rows) => {
    const x: Field = { cost: () => 1, sample: (_at, _c, out) => void out.fill(0.5) }
    const none = new Float64Array(columns * rows)
    const points: Points = {
        columns,
        rows,
        readRow: (_y, out) => void out.fill(1),
        home: { x: none, y: none, z: none },
    }
    const moved = displacePointsNode.lineArt(amounts, ctx, { points, x, y: ZERO_FIELD }, displace({ points, x }))
    const scaled = scalePointsNode.lineArt({ scale: 0.5 }, ctx, { points: moved }, undefined)
    for (const fill of [true, false]) {
        const p = { fill, xStrokeWidth: 0.2, yStrokeWidth: 0.2 }
        const shapes = gridLinesNode.lineArt(p, ctx, { points: scaled }, undefined)
        expect(shapes.lines).toEqual([])
        expect(shapes.fills?.flat() ?? []).toEqual([])
        const paints = gridLinesNode.paints!(p, ctx, { points: scaled }, undefined)
        expect(paints.shapes).toHaveLength(2)
    }
})

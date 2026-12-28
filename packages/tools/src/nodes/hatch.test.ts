import { describe, expect, it } from 'vitest'
import { compileGraph } from '../graph/compile'
import { getNodeType } from '../graph/nodes'
import { noRun } from '../graph/test-nodes'
import { defineNode, type NodeLookup, type ShapeLines } from '../graph/types'
import { defaultParams } from '../params'
import { edgesBelow } from '../rows'
import { hatch } from '../text/hatch'
import { hatchNode } from './hatch'
import { hiddenLinesNode } from './hidden-lines'

const ctx = { frame: { w: 100, h: 100 } }
const square = (x: number, y: number, s: number) => [x, y, x + s, y, x + s, y + s, x, y + s, x, y]
const A = square(10, 10, 20)
const B = square(20, 10, 20)
const OPEN = [50, 50, 60, 50, 60, 60]

type Params = Parameters<typeof hatchNode.lineArt>[0]
const params = (over: Partial<Params> = {}): Params => ({
    headingStyle: 'hatch',
    hatchSpacing: 1,
    hatchAngle: 0,
    ...over,
})
const prepare = (v: ShapeLines, p: Params) =>
    hatchNode.prepare!(p, ctx, { shapes: v }, noRun) as Parameters<typeof hatchNode.lineArt>[3]
const run = (v: ShapeLines, over: Partial<Params> = {}) => {
    const p = params(over)
    return hatchNode.lineArt(p, ctx, { shapes: v }, prepare(v, p))
}
const rows = (contour: number[], angle = 0) => hatch([contour], 1, angle)
const hidden = (v: ShapeLines) => {
    const data = hiddenLinesNode.prepare!({}, ctx, { shapes: v }, noRun)
    return hiddenLinesNode.lineArt({}, ctx, { shapes: v }, data as never)
}

describe('hatch node', () => {
    const one: ShapeLines = { count: 1, lines: [{ part: 0, points: A }], hides: false, fills: [[A]], prepared: true }

    it('adds rows inside the areas of `fills` as a new last part, after the lines of the shape', () => {
        const out = run(one)
        expect(out.count).toBe(2)
        expect(out.lines[0]).toEqual({ part: 0, points: A })
        const added = out.lines.slice(1)
        expect(added).toHaveLength(20)
        added.forEach(({ part, points: [x0, y0, x1, y1] }, i) => {
            expect(part).toBe(1)
            expect(y0).toBeCloseTo(10.5 + i)
            expect(y1).toBeCloseTo(y0)
            expect(Math.min(x0, x1)).toBeCloseTo(10)
            expect(Math.max(x0, x1)).toBeCloseTo(30)
        })
        expect(out.fills).toBe(one.fills)
        expect(out).not.toHaveProperty('prepared')
    })

    it('cross adds the second pass after the first', () => {
        const out = run(one, { headingStyle: 'cross', hatchAngle: 30 })
        expect(out.lines.map((l) => l.points)).toEqual([A, ...rows(A, 30), ...rows(A, 120)])
    })

    it('hatchOnly drops the lines of a hatched shape only', () => {
        const v: ShapeLines = {
            count: 2,
            lines: [
                { part: 0, points: A },
                { part: 1, points: OPEN },
            ],
            hides: false,
        }
        const out = run(v, { headingStyle: 'hatchOnly' })
        expect(out.lines.map((l) => l.points)).toEqual([...rows(A), OPEN])
    })

    it('hatchOnly drops the outline of an area too small for a hatch line', () => {
        const tiny = square(10.6, 10.6, 0.1)
        const v: ShapeLines = { count: 1, lines: [{ part: 0, points: tiny }], hides: false }
        expect(run(v, { headingStyle: 'hatchOnly' }).lines).toEqual([])
        expect(run(v).lines).toEqual([{ part: 0, points: tiny }])
    })

    it('outline has no data and gives the input itself', () => {
        const p = params({ headingStyle: 'outline' })
        expect(prepare(one, p)).toBeNull()
        expect(run(one, p)).toBe(one)
    })

    it('without `fills` hatches the closed lines of a shape, not the open ones', () => {
        const v: ShapeLines = {
            count: 1,
            shapeCount: 1,
            lines: [
                { part: 0, shape: 0, points: OPEN },
                { part: 0, shape: 0, points: A },
            ],
            hides: false,
        }
        expect(run(v).lines.map((l) => l.points)).toEqual([OPEN, A, ...rows(A)])
    })

    it('gives the input itself when no shape has an area', () => {
        const open: ShapeLines = { count: 1, lines: [{ part: 0, points: OPEN }], hides: false }
        expect(run(open)).toBe(open)
        // `fills` decides, also for a closed line
        const empty: ShapeLines = { ...one, fills: [[]] }
        expect(run(empty)).toBe(empty)
        const missing: ShapeLines = { ...one, fills: [] }
        expect(run(missing)).toBe(missing)
    })

    it('hatches no shape whose `fills` stay open, and keeps its lines, also with Hatch Only', () => {
        const row = [10, 20, 20, 12, 30, 20, 40, 12]
        const open: ShapeLines = { count: 1, lines: [{ part: 0, points: row }], hides: true, fills: [[row]] }
        expect(run(open)).toBe(open)
        expect(run({ ...open, fills: [[A, row]] }).lines).toEqual(open.lines)
        const v: ShapeLines = { ...open, count: 2, lines: [...open.lines, { part: 1, points: A }], fills: [[row], [A]] }
        expect(run(v, { headingStyle: 'hatchOnly' }).lines.map((l) => l.points)).toEqual([row, ...rows(A)])
    })

    it('hatches a row that a second contour closes below', () => {
        const row = [10, 20, 20, 12, 30, 20, 40, 12]
        const area = [row, edgesBelow(row, ctx.frame)]
        const v: ShapeLines = { count: 1, lines: [{ part: 0, points: row }], hides: true, fills: [area] }
        const want = hatch(area, 1, 0)
        expect(want.length).toBeGreaterThan(50)
        expect(run(v).lines.map((l) => l.points)).toEqual([row, ...want])
    })

    it('gives every line an integer pen after Spread Pens in multi mode', async () => {
        const source = defineNode({
            type: 'two-squares',
            name: 'Two Squares',
            category: 'source',
            inputs: [],
            output: 'shapes',
            params: {},
            lineArt: () => ({ count: 2, lines: [A, B].map((points, part) => ({ part, points })), hides: false }),
        })
        const lookup: NodeLookup = (t) => (t === source.type ? source : getNodeType(t))
        const types = [source.type, 'spread-pens', 'hatch', 'ramp-colours', 'plot']
        const wires = types.slice(1).map((to, i) => ({ from: types[i], to, input: lookup(to)!.inputs[0].key }))
        const tool = compileGraph({ nodes: types.map((t) => ({ id: t, type: t })), wires }, lookup)
        const p = { ...defaultParams(tool.params), penMode: 'multi', pens: [2, 3] }
        const art = tool.lineArt(p, ctx, await tool.prepare!(p, ctx))
        expect(art.length).toBeGreaterThan(2)
        expect(art.every((l) => Number.isInteger(l.pen))).toBe(true)
        expect(new Set(art.map((l) => l.pen))).toEqual(new Set([1, 2, 3]))
    })

    it('puts the hatch of each shape after its lines and keeps the parts, shapes and pens', () => {
        const v: ShapeLines = {
            count: 3,
            shapeCount: 2,
            // not in shape order
            lines: [
                { part: 2, shape: 1, points: B },
                { part: 0, shape: 0, points: A },
            ],
            hides: false,
            whole: true,
            cut: true,
            pens: [4, 5, 6],
        }
        const out = run(v)
        expect(out.lines).toEqual([
            { part: 0, shape: 0, points: A },
            ...rows(A).map((points) => ({ part: 3, shape: 0, points })),
            { part: 2, shape: 1, points: B },
            ...rows(B).map((points) => ({ part: 3, shape: 1, points })),
        ])
        expect(out).toMatchObject({ count: 4, shapeCount: 2, cut: true, pens: [4, 5, 6, 1] })
        expect(out).not.toHaveProperty('whole')
    })

    describe('then Hidden Lines, on two overlapping squares that hide', () => {
        const lines = [
            { part: 0, points: A },
            { part: 1, points: B },
        ]
        const plain: ShapeLines = { count: 2, lines, hides: true }
        const cases: [string, ShapeLines][] = [
            ['no fills, no shape marks', plain],
            ['fills', { ...plain, fills: [[A], [B]] }],
            ['shape marks', { ...plain, shapeCount: 2, lines: lines.map((l) => ({ ...l, shape: l.part })) }],
        ]
        const inside = (l: number[]) => {
            const [x, y] = [(l[0] + l[2]) / 2, (l[1] + l[3]) / 2]
            return x > 20.2 && x < 39.8 && y > 10.2 && y < 29.8
        }

        it.each(cases)('%s: the front square cuts the hatch of the back one, and keeps its own', (_, v) => {
            const pieces = hidden(run(v)).lines.filter((l) => l.part === 2)
            // 20 whole rows of the front square, 20 rows of the back one that end at it
            expect(pieces).toHaveLength(40)
            const [front, back] = [pieces.slice(0, 20), pieces.slice(20)]
            for (const { points } of front) expect(Math.abs(points[0] - points[2])).toBeCloseTo(20)
            for (const { points } of back) {
                expect(Math.max(points[0], points[2])).toBeLessThan(20.2)
                expect(Math.min(points[0], points[2])).toBeCloseTo(10)
            }
            expect(front.every((l) => inside(l.points))).toBe(true)
        })

        it.each(cases)('%s: the outlines are cut as without Hatch, for any hatch angle', (_, v) => {
            const outlines = (o: ShapeLines) => o.lines.filter((l) => l.part < 2)
            expect(outlines(hidden(run(v, { headingStyle: 'cross', hatchAngle: 30 })))).toEqual(outlines(hidden(v)))
        })

        it.each(cases)('%s: Hatch Only still hides with the whole area', (_, v) => {
            const hatched = (o: ShapeLines) => o.lines.filter((l) => l.part === 2)
            const only = hidden(run(v, { headingStyle: 'hatchOnly', hatchAngle: 30 }))
            expect(only.lines).toEqual(hatched(hidden(run(v, { hatchAngle: 30 }))))
        })
    })

    it('keeps the flag of shapes that hide the area below them', () => {
        const lines = [A, OPEN].map((points, part) => ({ part, points }))
        const out = run({ count: 2, lines, hides: true, below: true })
        expect(out.lines.length).toBeGreaterThan(2)
        expect(out.below).toBe(true)
    })

    it('throws in prepare when the hatch is too large', () => {
        const big = square(0, 0, 1e12)
        const v: ShapeLines = { count: 1, lines: [{ part: 0, points: big }], hides: false }
        expect(() => prepare(v, params())).toThrow(RangeError)
    })

    it('limits the hatch lines of all shapes together', () => {
        // 30,000 rows in each square, far below the limit of one shape
        const squares = (n: number): ShapeLines => ({
            count: n,
            lines: Array.from({ length: n }, (_, part) => ({ part, points: square(0, 0, 30_000) })),
            hides: false,
        })
        expect(prepare(squares(33), params())!.counts.reduce((a, b) => a + b)).toBe(990_000)
        expect(() => prepare(squares(34), params())).toThrow(/^Hatch is too large or detailed\./)
    })
})

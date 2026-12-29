import { packGeometry } from '@xpen/vector/packed'
import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamValue } from '../define'
import { compileGraph } from '../graph/compile'
import { getNodeType } from '../graph/nodes'
import { noRun, testTypes } from '../graph/test-nodes'
import type { ShapeLines } from '../graph/types'
import { joinByPen, packParts, unpackParts } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { hiddenLinesNode } from './hidden-lines'
import { joinEdgesNode } from './join-edges'
import { kindPensNode } from './kind-pens'
import { shapeGeometry } from './ramp-colours'
import { spreadPensNode } from './spread-pens'

const frame = { w: 100, h: 50 }
const ctx = { frame }
const shapes = (over: Partial<ShapeLines>): ShapeLines => ({ count: 2, lines: [], hides: false, ...over })
const join = (v: ShapeLines) => joinEdgesNode.lineArt({}, ctx, { shapes: v }, undefined as never) as ShapeLines

/** Two pieces of part 0 that share an end point, and one piece of part 1 that touches them. */
const PIECES = [
    { part: 0, points: [0, 0, 10, 0, 20, 5] },
    { part: 0, points: [20, 5, 30, 5] },
    { part: 1, points: [30, 5, 40, 9] },
]

describe('join edges', () => {
    it('joins the lines on one pen into one line, across the parts', () => {
        const out = join(shapes({ lines: PIECES, pens: [1, 1] }))
        expect(out.lines).toEqual([{ part: 0, points: [0, 0, 10, 0, 20, 5, 30, 5, 40, 9] }])
        expect(out).toMatchObject({ count: 2, hides: false, pens: [1, 1] })
        expect(out).not.toHaveProperty('prepared')
        expect(out).not.toHaveProperty('fills')
    })

    it('never joins across pens: each joined line has the part of the first line on its pen', () => {
        const out = join(shapes({ lines: PIECES, pens: [2, 3] }))
        expect(out.lines).toEqual([
            { part: 0, points: [0, 0, 10, 0, 20, 5, 30, 5] },
            { part: 1, points: [30, 5, 40, 9] },
        ])
    })

    it('keeps a joined line of 0.4 mm', () => {
        const out = join(shapes({ lines: [{ part: 0, points: [0, 0, 0.4, 0] }], pens: [1, 1] }))
        expect(out.lines).toEqual([{ part: 0, points: [0, 0, 0.4, 0] }])
    })

    it('joins also when nothing was cut, and keeps cut', () => {
        const v = shapes({ lines: PIECES, pens: [1, 1] })
        expect(v.cut).toBeUndefined()
        expect(join(v).lines).toHaveLength(1)
        expect(join({ ...v, cut: true }).cut).toBe(true)
    })

    it('passes shapes that still hide as they are', () => {
        const v = shapes({ lines: PIECES, pens: [1, 1], hides: true })
        expect(join(v)).toBe(v)
    })

    it('draws all lines on pen 1 with no pens', () => {
        const out = join(shapes({ lines: PIECES }))
        expect(out.lines).toHaveLength(1)
        expect(out.lines[0].part).toBe(0)
    })

    it('passes whole lines as they are, also two of one pen that share an end point', () => {
        const lines = PIECES.slice(0, 2)
        const v = shapes({ lines, pens: [1, 1], whole: true })
        expect(join(v)).toBe(v)
        expect(join({ ...v, whole: undefined }).lines).toHaveLength(1)
    })

    it('drops the shape marks of the lines it replaces', () => {
        const v = shapes({
            lines: PIECES.map((l) => ({ ...l, shape: 1 })),
            shapeCount: 2,
            fills: [[], []],
            prepared: true,
            pens: [1, 1],
        })
        const out = join(v)
        expect(out.lines.every((l) => !('shape' in l))).toBe(true)
        for (const key of ['shapeCount', 'fills', 'prepared']) expect(out).not.toHaveProperty(key)
    })

    it('gives an empty list for no lines', () => {
        expect(join(shapes({ pens: [1, 1] })).lines).toEqual([])
    })

    it('equals joinByPen of the unpacked parts that Knot and Fabric draw with', () => {
        const pieces = [
            { part: 0, points: [0, 0, 5, 0] },
            { part: 1, points: [5, 0, 5, 5] },
            { part: 0, points: [5, 5, 10, 5] },
            { part: 1, points: [10, 5, 10, 0] },
            { part: 0, points: [20, 20, 25, 20] },
            { part: 1, points: [25, 20, 25, 25] },
            { part: 1, points: [0, 0, 0, 5] },
            { part: 0, points: [0, 5, 0, 9] },
        ]
        const packed = packParts(pieces.map((l) => ({ pen: l.part, points: l.points })))
        for (const pens of [
            [1, 1],
            [2, 3],
            [2, 2],
        ]) {
            const out = join(shapes({ lines: pieces, pens }))
            expect(shapeGeometry(out)).toEqual(joinByPen(unpackParts(packed, pens), 0.25))
        }
    })
})

describe('pens by line kind', () => {
    const specs = {
        aPen: { kind: 'pen', label: 'A Pen', hint: 'A.', section: 'Pens', default: 1 },
        bPen: { kind: 'pen', label: 'B Pen', hint: 'B.', section: 'Pens', default: 1 },
    } as const
    const node = kindPensNode('test-pens', 'Test Pens', ['aPen', 'bPen'], specs)
    const run = (p: Record<string, ParamValue>, v: ShapeLines) => node.lineArt(p, ctx, { shapes: v }, undefined)

    it('has the two pen params under its keys, as given but for the rule', () => {
        expect(Object.keys(node.params)).toEqual(['aPen', 'bPen'])
        for (const key of ['aPen', 'bPen'] as const) {
            const { visibleWhen: _rule, ...rest } = node.params[key]
            expect(rest).toEqual(specs[key])
        }
        expect(node).toMatchObject({ type: 'test-pens', name: 'Test Pens', category: 'modify', output: 'shapes' })
    })

    it('shows its pens only in multi mode, also in a graph with no sheet', () => {
        const tool = compileGraph(
            {
                nodes: [
                    { id: 'd', type: 'dots' },
                    { id: 'p', type: 'fabric-pens' },
                    { id: 'i', type: 'ink' },
                    { id: 'o', type: 'plot' },
                ],
                wires: [
                    { from: 'd', to: 'p', input: 'shapes' },
                    { from: 'p', to: 'i', input: 'shapes' },
                    { from: 'i', to: 'o', input: 'art' },
                ],
            },
            (type) => testTypes(type) ?? getNodeType(type)
        )
        const shown = (penMode: string) =>
            visibleParams(tool.params, { ...defaultParams(tool.params), penMode }, 'lineArt')
        expect(shown('single')).not.toContain('rowPen')
        expect(shown('single')).not.toContain('columnPen')
        expect(shown('multi')).toEqual(expect.arrayContaining(['rowPen', 'columnPen']))
    })

    it('gives pen 1 for both kinds in single mode', () => {
        expect(run({ penMode: 'single', aPen: 2, bPen: 3 }, shapes({}))).toMatchObject({ pens: [1, 1] })
    })

    it('gives the two values in multi mode and changes nothing else', () => {
        const v = shapes({ lines: PIECES, cut: true, pens: [9, 9] })
        const out = run({ penMode: 'multi', aPen: 2, bPen: 3 }, v)
        expect(out).toEqual({ ...v, pens: [2, 3] })
        expect(out.lines).toBe(v.lines)
    })

    it('gives every part a pen: the even parts the first, the odd the second; pen 1 in single mode', () => {
        const v = shapes({ count: 5, lines: PIECES })
        expect(run({ penMode: 'multi', aPen: 2, bPen: 3 }, v).pens).toEqual([2, 3, 2, 3, 2])
        expect(run({ penMode: 'single', aPen: 2, bPen: 3 }, v).pens).toEqual([1, 1, 1, 1, 1])
    })

    it('goes through three keys in turn', () => {
        const cPen = { kind: 'pen', label: 'C Pen', hint: 'C.', section: 'Pens', default: 1 } as const
        const three = kindPensNode('test-pens', 'Test Pens', ['aPen', 'bPen', 'cPen'], { ...specs, cPen })
        const pens = (penMode: string) =>
            three.lineArt({ penMode, aPen: 2, bPen: 3, cPen: 4 }, ctx, { shapes: shapes({ count: 5 }) }, undefined).pens
        expect(pens('multi')).toEqual([2, 3, 4, 2, 3])
        expect(pens('single')).toEqual([1, 1, 1, 1, 1])
    })

    it('gives a pen for each key also when the source has fewer parts', () => {
        expect(run({ penMode: 'multi', aPen: 2, bPen: 3 }, shapes({ count: 1 })).pens).toEqual([2, 3])
    })
})

describe('whole lines', () => {
    it('stay whole through a kind pens node and Spread Pens', () => {
        const specs = {
            aPen: { kind: 'pen', label: 'A Pen', hint: 'A.', section: 'Pens', default: 1 },
            bPen: { kind: 'pen', label: 'B Pen', hint: 'B.', section: 'Pens', default: 1 },
        } as const
        const v = shapes({ lines: PIECES, whole: true })
        const kind = kindPensNode('test-pens', 'Test Pens', ['aPen', 'bPen'], specs)
        const p = { penMode: 'multi', aPen: 2, bPen: 3 }
        expect(kind.lineArt(p, ctx, { shapes: v }, undefined)).toMatchObject({ whole: true })
        const spread = spreadPensNode.lineArt(
            { penMode: 'multi', pens: [2, 3] } as never,
            ctx,
            { shapes: v },
            null as never
        )
        expect(spread).toMatchObject({ whole: true })
    })

    it('are no longer marked in the result of Hidden Lines from its data', () => {
        const v = shapes({ lines: PIECES, hides: true, whole: true })
        const data = hiddenLinesNode.prepare!({} as never, ctx, { shapes: v }, noRun)
        expect(data).not.toBeNull()
        const out = hiddenLinesNode.lineArt({} as never, ctx, { shapes: v }, data as never)
        expect(out).not.toHaveProperty('whole')
    })
})

describe('pens by line kind in a graph', () => {
    const keys: Record<string, [string, string]> = {
        'knot-pens': ['ringPen', 'lengthPen'],
        'fabric-pens': ['rowPen', 'columnPen'],
    }
    for (const pensType of ['knot-pens', 'fabric-pens']) {
        it(`gives every line of Twist Stack an integer pen after ${pensType} in multi mode`, async () => {
            for (const types of [
                ['twist-stack', pensType, 'twist-colours', 'plot'],
                ['twist-stack', 'hidden-lines', pensType, 'join-edges', 'twist-colours', 'plot'],
            ]) {
                const tool = compileGraph(
                    {
                        nodes: types.map((t) => ({ id: t, type: t })),
                        wires: types
                            .slice(1)
                            .map((to, i) => ({ from: types[i], to, input: getNodeType(to)!.inputs[0].key })),
                    },
                    getNodeType
                )
                const [first, second] = keys[pensType]
                const p = { ...defaultParams(tool.params), penMode: 'multi', [first]: 2, [second]: 3 }
                const data = await tool.prepare?.(p, ctx)
                const art = tool.lineArt(p, ctx, data)
                expect(art.length).toBeGreaterThan(0)
                expect(art.every((l) => Number.isInteger(l.pen))).toBe(true)
                expect(new Set(art.map((l) => l.pen))).toEqual(new Set([2, 3]))
                expect(() => packGeometry(art)).not.toThrow()
            }
        })
    }
})

describe('join edges in a graph', () => {
    it('runs Swirly Rings through Join Edges and Ramp Colours in both modes', () => {
        const types = ['swirly-rings', 'join-edges', 'ramp-colours', 'plot']
        const tool = compileGraph(
            {
                nodes: types.map((t) => ({ id: t, type: t })),
                wires: types.slice(1).map((to, i) => ({ from: types[i], to, input: getNodeType(to)!.inputs[0].key })),
            },
            getNodeType
        )
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, pens: [1, 2] }
            const data = tool.prepare?.(p, ctx)
            expect(tool.lineArt(p, ctx, data).length).toBeGreaterThan(0)
            const calls: unknown[] = []
            const f = (...a: unknown[]) => void calls.push(a)
            tool.color!({ rect: f, path: f, ellipse: f } as unknown as VectorTarget, p, ctx, data)
            expect(calls.length).toBeGreaterThan(0)
        }
    })
})

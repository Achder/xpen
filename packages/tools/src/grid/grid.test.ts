import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it, vi } from 'vitest'
import { draftPrepare } from '../draft'
import { computeDisplacement } from './field'
import type { ParamSchema, ParamValue, Tool } from '../define'
import { compileGraph } from '../graph/compile'
import { structureOf } from '../graph/graph'
import { gridChain } from '../graph/splits'
import type { GraphStructure, ShapeLines, Wire } from '../graph/types'
import type { PackedParts } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { gridTool, toolFor, tools } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches } from '../test-variants'
import { colorRamp } from '../color/mix'
import { gridColoursNode, gridSheet, warpedGridNode } from './grid'

// counts the noise computations; the real function still runs
vi.mock('./field', async (importOriginal) => {
    const field = await importOriginal<typeof import('./field')>()
    return { ...field, computeDisplacement: vi.fn(field.computeDisplacement) }
})

type Params = Parameters<typeof gridTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(gridTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 150 }
/** The prepared data of a node of the Grid template. */
const dataOf = (data: unknown, id: string) => (data as Record<string, unknown>)[id]
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)

describe('grid noise cache', () => {
    it('keeps a draft field and a full field, so a drag on a param that is not noise computes no noise', () => {
        // a seed no other test uses, so nothing is cached yet
        const p = defaults({ seed: 0.1234 })
        const ctx = { frame }
        vi.mocked(computeDisplacement).mockClear()
        for (const xOffset of [0, 0.01, 0.02]) {
            const q = { ...p, xOffset }
            draftPrepare(() => gridTool.prepare!(q, ctx))
            gridTool.prepare!(q, ctx)
        }
        const octaves = vi.mocked(computeDisplacement).mock.calls.map((c) => c[3])
        // the draft leaves out fine octaves, so the two fields differ, and each is computed once
        expect(octaves).toHaveLength(2)
        expect(octaves[0]).toBeLessThan(octaves[1]!)
    })
})

describe('computeDisplacement', () => {
    it('keeps the recorded field', () => {
        const noise = {
            xShapes: 4,
            yShapes: 3,
            noiseFreq: 0.78821,
            lacunarity: 2.231,
            gain: 0.357,
            time: 0.8924,
            seed: 0.4242,
            octaves: 13,
        }
        // recorded from the seam-free simplex3 (radius² 0.5); the homepage field used the 0.6 kernels, which have seams
        const expected = [
            -0.512693763, -0.00357261836, -0.200795487, -0.0368480347, 0.0882081464, -0.0402275659, 0.306060165,
            -0.00998868514, -0.03994615, 0.294341624, -0.111407652, 0.385956585, 0.199688926, 0.112840511, 0.352917135,
            0.065397948, 0.050836917, 0.220821768, 0.00778382691, 0.41601634, -0.0731379613, 0.255815476, -0.0733236149,
            -0.00430717692,
        ]
        const out = computeDisplacement(noise, 0, 3)
        expect(out).toHaveLength(expected.length)
        expected.forEach((v, i) => expect(out[i]).toBeCloseTo(v, 6))
    })
})

describe('gridTool', () => {
    it('is registered first', () => {
        expect(tools[0].id).toBe('grid')
        expect(gridTool.id).toBe('grid')
        expect(gridTool.name).toBe('Grid')
        expect(gridTool.worker).toBe(true)
    })

    describe('line art', () => {
        // the plain grid; Fill has its own tests
        const run = (p: Params, fill = false) => {
            const q = { ...p, fill }
            return gridTool.lineArt(q, { frame }, gridTool.prepare!(q, { frame }) as any)
        }

        it('Fill (default on) hides what folded rows in front cover', () => {
            expect(defaults().fill).toBe(true)
            const p = defaults({ xShapes: 40, yShapes: 60, yStrokeWidth: 0.1 })
            const filled = run(p, true)
            expect(length(filled)).toBeGreaterThan(0)
            expect(length(filled)).toBeLessThan(length(run(p)) - 1)
            expect(filled.every(({ points }) => points.every(Number.isFinite))).toBe(true)
        })

        it('Fill keeps a grid without folds whole and joins its column pieces', () => {
            const p = defaults({ xShapes: 10, yShapes: 12, yStrokeWidth: 0.1, xAmp: 0, yAmp: 0 })
            const filled = run(p, true)
            const plain = run(p)
            // only gaps of a mask pixel at most, where a column piece meets the front band at a T-joint
            expect(Math.abs(length(filled) - length(plain))).toBeLessThan(length(plain) * 0.001)
            // 12 rows + 10 columns, some joined end to start: never one piece per cell
            expect(filled.length).toBeLessThanOrEqual(plain.length)
        })

        it('draws only rows while the column stroke width is 0', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3 }))
            expect(g).toHaveLength(3)
            for (const line of g) {
                expect(line.pen).toBe(1)
                expect(Array.isArray(line.points)).toBe(true)
                expect(line.points).toHaveLength(8)
            }
        })

        it('adds columns when yStrokeWidth > 0', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3, yStrokeWidth: 0.1 }))
            expect(g).toHaveLength(7)
            expect(g.slice(3).every((l) => l.points.length === 6)).toBe(true)
        })

        it('never emits single-point lines when a direction has one shape', () => {
            // One column: every row is a single point; one row: every column is.
            const oneColumn = run(defaults({ xShapes: 1, yShapes: 3, yStrokeWidth: 0.1 }))
            expect(oneColumn).toHaveLength(1)
            expect(oneColumn[0].points).toHaveLength(6)
            const oneRow = run(defaults({ xShapes: 4, yShapes: 1, yStrokeWidth: 0.1 }))
            expect(oneRow).toHaveLength(1)
            expect(oneRow[0].points).toHaveLength(8)
        })

        it('omits rows when xStrokeWidth is 0', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3, xStrokeWidth: 0, yStrokeWidth: 0.1 }))
            expect(g).toHaveLength(4)
        })

        it('places an undisplaced grid on the frame', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3, scale: 1, xAmp: 0, yAmp: 0, xOffset: 0, yOffset: 0 }))
            expect(g[1].points[0]).toBeCloseTo(0)
            expect(g[1].points[1]).toBeCloseTo(50)
        })
    })

    describe('color', () => {
        it('draws a gradient background, then rows and columns', () => {
            const calls: { kind: string; args: unknown[] }[] = []
            const target = {
                rect: (...args: unknown[]) => calls.push({ kind: 'rect', args }),
                path: (...args: unknown[]) => calls.push({ kind: 'path', args }),
                ellipse: () => {},
                text: () => {},
            } as unknown as VectorTarget
            const p = defaults({ xShapes: 4, yShapes: 3 })
            gridTool.color!(target, p, { frame }, gridTool.prepare!(p, { frame }) as any)

            expect(calls.map((c) => c.kind)).toEqual(['rect', 'path', 'path'])
            const [x, y, w, h, style] = calls[0].args as [number, number, number, number, Style]
            expect([x, y, w, h]).toEqual([0, 0, 100, 150])
            expect(style.fill).toMatchObject({
                stops: [
                    { offset: 0, color: '#3d0000' },
                    { offset: 1, color: '#1b0029' },
                ],
            })
            expect((calls[1].args[2] as Style).strokeWidth).toBeCloseTo(0.159)
            expect((calls[1].args[0] as unknown[]).length).toBe(3)
            expect((calls[2].args[0] as unknown[]).length).toBe(4)
        })
    })

    describe('messages', () => {
        it('warns when both stroke widths are 0', () => {
            const p = defaults({ xStrokeWidth: 0, yStrokeWidth: 0 })
            expect(gridTool.messages!(p, undefined as any)).toEqual(['Both stroke widths are 0 — nothing to draw.'])
        })
        it('is quiet otherwise', () => {
            expect(gridTool.messages!(defaults(), undefined as any)).toEqual([])
        })
    })
})

describe('gridTool pen visibility', () => {
    const shown = (over: Record<string, unknown>) =>
        visibleParams(gridTool.params, defaults({ penMode: 'multi', ...over } as never), 'lineArt')
    it('shows a direction pen only when that direction draws lines', () => {
        expect(shown({ xStrokeWidth: 0.2, yStrokeWidth: 0 })).toContain('rowPen')
        expect(shown({ xStrokeWidth: 0.2, yStrokeWidth: 0 })).not.toContain('columnPen')
        expect(shown({ xStrokeWidth: 0, yStrokeWidth: 0.2 })).toContain('columnPen')
        expect(shown({ xStrokeWidth: 0, yStrokeWidth: 0.2 })).not.toContain('rowPen')
    })
})

describe('gridTool pens', () => {
    const run = (over: Record<string, unknown>) => {
        const p = defaults({ xShapes: 12, yShapes: 12, penMode: 'multi', rowPen: 2, columnPen: 3, ...over } as never)
        const { prepare } = gridTool
        const data = prepare!(p, { frame })
        return gridTool.lineArt(p, { frame }, data as never)
    }
    const pens = (g: { pen: number }[]) => new Set(g.map((l) => l.pen))

    it('draws rows and columns on their own pens, filled or not', () => {
        for (const fill of [false, true]) {
            expect(pens(run({ fill, xStrokeWidth: 0.2, yStrokeWidth: 0.2 }))).toEqual(new Set([2, 3]))
            expect(pens(run({ fill, xStrokeWidth: 0.2, yStrokeWidth: 0 }))).toEqual(new Set([2]))
            expect(pens(run({ fill, xStrokeWidth: 0, yStrokeWidth: 0.2 }))).toEqual(new Set([3]))
        }
    })

    it('in single mode rows and columns share a pen', () => {
        expect(pens(run({ penMode: 'single', fill: true, xStrokeWidth: 0.2, yStrokeWidth: 0.2 }))).toEqual(new Set([1]))
    })
})

describe('the Grid chain', () => {
    const sourceKeys = Object.keys(gridSheet).slice(0, 16)
    const colourKeys = ['gridAngle', 'gridStart', 'gridEnd', 'bgAngle', 'bgStart', 'bgEnd']
    const sourceLines = (over: Record<string, ParamValue>): ShapeLines => {
        const p = { ...defaultParams(warpedGridNode.params), ...over } as never
        return warpedGridNode.lineArt(p, { frame }, {}, warpedGridNode.prepare!(p, { frame }, {}, () => '') as never)
    }

    it('Warped Grid has the 16 noise, grid and stroke keys of the sheet, Grid Colours the 6 colour keys, same specs', () => {
        expect(sourceKeys[0]).toBe('noiseFreq')
        expect(sourceKeys[15]).toBe('yStrokeWidth')
        expect(Object.keys(warpedGridNode.params)).toEqual(sourceKeys)
        expect(Object.keys(gridColoursNode.params)).toEqual(colourKeys)
        expect(Object.keys(gridSheet)).toEqual([...sourceKeys, ...colourKeys, 'rowPen', 'columnPen'])
        const sheet = gridSheet as ParamSchema
        for (const [key, spec] of Object.entries(warpedGridNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(gridColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset, hint and the rule of the pens', () => {
        expect(sharedSpecMismatches(gridSheet, gridChain)).toEqual({ checked: 8, mismatches: [] })
    })

    it('the compiled tool runs in the worker', () => {
        expect(gridTool.worker).toBe(true)
    })

    it('prepares the noise in Warped Grid; with Fill off Hidden Lines keeps no copy of the lines', async () => {
        const data = await gridTool.prepare!(defaults({ fill: false }), { frame })
        expect(Object.keys(data as object)).toEqual(['core', 'core-hidden'])
        expect(Object.keys(dataOf(data, 'core') as object)).toEqual(['displacement'])
        expect(dataOf(data, 'core-hidden')).toBeNull()
        expect(dataOf(await gridTool.prepare!(defaults(), { frame }), 'core-hidden')).toMatchObject({ cut: true })
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        for (const fill of [true, false]) {
            const p = defaults({ fill })
            expect(() => gridTool.lineArt(p, { frame }, undefined)).toThrow()
            expect(() => gridTool.color!(target, p, { frame }, undefined)).toThrow()
        }
    })

    it('with Fill on each band is a shape: its row, then its column pieces, and its cells hide', () => {
        const v = sourceLines({ xShapes: 4, yShapes: 3, yStrokeWidth: 0.2 })
        expect(v).toMatchObject({ count: 2, shapeCount: 3, hides: true, prepared: true })
        expect(v.whole).toBeUndefined()
        // a row and 4 column pieces for each band; the last band has its row only
        const band = (shape: number) => [[0, shape], ...Array.from({ length: 4 }, () => [1, shape])]
        expect(v.lines.map((l) => [l.part, l.shape])).toEqual([...band(0), ...band(1), [0, 2]])
        expect(v.lines.map((l) => l.points.length)).toEqual([8, 4, 4, 4, 4, 8, 4, 4, 4, 4, 8])
        expect(v.fills!.map((f) => f.map((cell) => cell.length))).toEqual([[10, 10, 10], [10, 10, 10], []])
        // one build behind both getters
        expect(v.lines).toBe(v.lines)
        expect(v.fills).toBe(v.fills)
    })

    it('with Fill off the lines are whole rows, then whole columns, with no shapes', () => {
        const v = sourceLines({ xShapes: 4, yShapes: 3, yStrokeWidth: 0.2, fill: false })
        expect(v).toMatchObject({ count: 2, hides: false, prepared: true, whole: true })
        expect(v.shapeCount).toBeUndefined()
        expect(v.fills).toBeUndefined()
        expect(v.lines.map((l) => l.part)).toEqual([0, 0, 0, 1, 1, 1, 1])
        expect(v.lines.every((l) => l.shape === undefined)).toBe(true)
        expect(v.lines).toBe(v.lines)
    })

    it('shows the pens as before: in multi mode, for the directions drawn, also with one added node', () => {
        const s = structureOf(getTemplate('grid')!.graph)
        const added = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(added.id.startsWith('graph:')).toBe(true)
        for (const tool of [gridTool, added]) {
            for (const penMode of ['single', 'multi']) {
                for (const xStrokeWidth of [0, 0.2]) {
                    for (const yStrokeWidth of [0, 0.2]) {
                        const values = { ...defaultParams(tool.params), penMode, xStrokeWidth, yStrokeWidth }
                        const visible = visibleParams(tool.params, values, 'lineArt')
                        expect(visible.includes('rowPen')).toBe(penMode === 'multi' && xStrokeWidth > 0)
                        expect(visible.includes('columnPen')).toBe(penMode === 'multi' && yStrokeWidth > 0)
                    }
                }
            }
        }
    })

    it('Review Focus 1: with Fill off rows and columns on one pen stay whole lines', async () => {
        for (const pens of [{ penMode: 'single' }, { penMode: 'multi', rowPen: 2, columnPen: 2 }]) {
            const p = defaults({ fill: false, yStrokeWidth: 0.2, ...pens } as never)
            const data = await gridTool.prepare!(p, { frame })
            expect(dataOf(data, 'core-hidden')).toBeNull()
            const g = gridTool.lineArt(p, { frame }, data)
            const [columns, rows] = [135, 371]
            expect(g).toHaveLength(rows + columns)
            expect(g.slice(0, rows).every((l) => l.points.length === columns * 2)).toBe(true)
            expect(g.slice(rows).every((l) => l.points.length === rows * 2)).toBe(true)
        }
    })

    it('Review Focus 1: with Fill on lines under 1 mm stay', async () => {
        const p = defaults({ yStrokeWidth: 0.2 })
        const g = gridTool.lineArt(p, { frame }, await gridTool.prepare!(p, { frame }))
        expect(g.some((l) => polylineLength(l.points) < 1)).toBe(true)
    })
})

describe('the Grid nodes in odd graphs', () => {
    const ctx = { frame }
    const small = { xShapes: 20, yShapes: 30, yStrokeWidth: 0.2 }
    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const arts: { pen: number; points: number[] }[][] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, pens: [1, 2], rowPen: 2, columnPen: 3, ...over }
            arts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)))
        }
        for (const l of arts.flat()) expect(l.points.every(Number.isFinite)).toBe(true)
        const p = { ...defaultParams(tool.params), ...over }
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) =>
                    void calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style }),
        })
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return {
            counts: arts.map((a) => a.length),
            pens: arts.map((a) => new Set(a.map((l) => l.pen))),
            kinds: calls.map((c) => c.kind),
            calls,
        }
    }
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'position', 'border', 'plot']
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }
    /** The Grid template with the node `id` and its wires removed and `wires` added. */
    function without(id: string, wires: Wire[]): GraphStructure {
        const s = structureOf(getTemplate('grid')!.graph)
        return {
            nodes: s.nodes.filter((n) => n.id !== id),
            wires: [...s.wires.filter((w) => w.from !== id && w.to !== id), ...wires],
        }
    }
    /** The lines of the source: whole lines with Fill off, a row and column pieces for each band with Fill on. */
    const sourceCount = (fill: boolean) => (fill ? 30 + 29 * 20 : 30 + 20)

    it('Review Focus 3: runs Warped Grid straight into Grid Colours: every line of the source on pen 1', async () => {
        for (const fill of [true, false]) {
            const { counts, pens, kinds } = await run(chain('warped-grid', 'grid-colours'), { ...small, fill })
            expect(counts).toEqual([sourceCount(fill), sourceCount(fill)])
            expect(pens).toEqual([new Set([1]), new Set([1])])
            expect(kinds).toEqual(['rect', 'path', 'path'])
        }
    })

    it('Review Focus 3: runs the chain without Join Edges: one line for each piece', async () => {
        const tool = toolFor(without('core-join', [{ from: 'core-pens', to: 'core-colours', input: 'shapes' }]))
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens, kinds } = await run(tool, over)
            const data = await tool.prepare!({ ...defaultParams(tool.params), ...over }, ctx)
            const hidden = dataOf(data, 'core-hidden') as { lines: PackedParts } | null
            const pieces = hidden ? hidden.lines.ends.length : sourceCount(false)
            expect(counts).toEqual([pieces, pieces])
            expect(pens).toEqual([new Set([1]), new Set([2, 3])])
            expect(kinds).toEqual(['rect', 'path', 'path'])
            if (fill) expect(pieces).toBeGreaterThan((await run(gridTool, over)).counts[0])
        }
    })

    it('Review Focus 3: runs the chain without the pens node: all on pen 1, as in single mode', async () => {
        const tool = toolFor(without('core-pens', [{ from: 'core-hidden', to: 'core-join', input: 'shapes' }]))
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens, kinds } = await run(tool, over)
            const before = (await run(gridTool, over)).counts[0]
            expect(counts).toEqual([before, before])
            expect(pens).toEqual([new Set([1]), new Set([1])])
            expect(kinds).toEqual(['rect', 'path', 'path'])
        }
    })

    it('Review Focus 3: runs the chain with Spread Pens in place of the pens node: the pens of the list', async () => {
        const s = structureOf(getTemplate('grid')!.graph)
        const tool = toolFor({
            nodes: s.nodes.map((n) => (n.id === 'core-pens' ? { id: n.id, type: 'spread-pens' } : n)),
            wires: s.wires,
        })
        for (const fill of [true, false]) {
            const { pens, kinds } = await run(tool, { ...small, fill })
            expect(pens).toEqual([new Set([1]), new Set([1, 2])])
            expect(kinds).toEqual(['rect', 'path', 'path'])
        }
    })

    it('Review Focus 4: Ramp Colours paints rows and columns in the end colours of its stroke ramp, see-through', async () => {
        const tool = chain('warped-grid', 'hidden-lines', 'fabric-pens', 'join-edges', 'ramp-colours')
        const p = defaultParams(tool.params)
        const ramp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd] as string[], p.colorSpace as string)
        expect(p.strokeAlpha).toBeLessThan(1)
        for (const fill of [true, false]) {
            const over = { ...small, fill }
            const { counts, pens, calls } = await run(tool, over)
            expect(counts).toEqual((await run(gridTool, over)).counts)
            expect(pens).toEqual([new Set([1]), new Set([2, 3])])
            expect(calls.map((c) => c.kind)).toEqual(['path', 'path'])
            // the widths stay those of the source (0.159 and 0.2, times 1 % of the frame width)
            expect(calls.map((c) => Object.entries(c.style))).toEqual(
                [0, 1].map((t) => [
                    ['stroke', ramp(t)],
                    ['strokeWidth', t === 0 ? 0.159 : 0.2],
                    ['strokeOpacity', p.strokeAlpha],
                ])
            )
        }
    })

    it('fills the faces of Fabric Sheet with the background colour, so they hide and the lines show', async () => {
        const tool = chain('fabric-sheet', 'hidden-lines', 'fabric-pens', 'join-edges', 'grid-colours')
        const { calls } = await run(tool, { rows: 8, bgStart: '#123456', gridStart: '#abcdef' })
        const faces = calls.filter((c) => c.kind === 'path' && c.style.fill !== undefined)
        expect(faces.length).toBeGreaterThan(0)
        expect(new Set(faces.map((c) => c.style.fill))).toEqual(new Set(['#123456']))
        expect(calls.some((c) => c.style.fill === '#abcdef')).toBe(false)
    })

    it('has no GPU preview with a GPU source, while the Fabric template keeps it', () => {
        const tool = chain('fabric-sheet', 'hidden-lines', 'fabric-pens', 'join-edges', 'grid-colours')
        expect(tool.gpuPreview).toBe(false)
        expect(toolFor(structureOf(getTemplate('fabric')!.graph)).gpuPreview).toBe(true)
    })

    it('Review Focus 4: runs Swirly Rings into Grid Colours: rings with the gradient as stroke, no fill', async () => {
        const tool = chain('swirly-rings', 'hidden-lines', 'spread-pens', 'grid-colours')
        const { counts, calls } = await run(tool)
        expect(counts[0]).toBeGreaterThan(0)
        expect(calls[0].kind).toBe('rect')
        expect(calls.length).toBeGreaterThan(1)
        for (const { style } of calls.slice(1)) {
            expect(style.stroke).toMatchObject({
                stops: [
                    { offset: 0, color: '#a6ff00' },
                    { offset: 1, color: '#00ffe1' },
                ],
            })
            expect(style.strokeWidth).toBeGreaterThan(0)
            expect(style.fillOpacity ?? 0).toBe(0)
        }
    })

    it('Review Focus 5: shapes that draw nothing or little run with no error, also as a draft', async () => {
        const cases: [Record<string, ParamValue>, number][] = [
            // [values, lines with Fill off]
            [{ xShapes: 1 }, 1],
            [{ yShapes: 1 }, 1],
            [{ xShapes: 1, yShapes: 1 }, 0],
            [{ xStrokeWidth: 0, yStrokeWidth: 0 }, 0],
            [{ xAmp: 0, yAmp: 0 }, 50],
        ]
        for (const [over, lines] of cases) {
            for (const fill of [true, false]) {
                const { counts, kinds } = await run(gridTool, { ...small, ...over, fill })
                if (!fill || lines === 0) expect(counts).toEqual([lines, lines])
                expect(kinds).toEqual(['rect', 'path', 'path'])
                // reach 0 in a draft: no octave of noise
                const p = defaults({ ...small, ...over, fill } as never)
                const draft = draftPrepare(() => gridTool.prepare!(p, ctx))
                expect(draft.coarse).toBe(true)
                const art = gridTool.lineArt(p, ctx, await draft.value)
                expect(art.every((l) => l.points.length >= 4 && l.points.every(Number.isFinite))).toBe(true)
                const calls: string[] = []
                const target = new Proxy({} as VectorTarget, { get: (_, k: string) => () => void calls.push(k) })
                gridTool.color!(target, p, ctx, await draft.value)
                expect(calls).toEqual(['rect', 'path', 'path'])
            }
        }
    })
})

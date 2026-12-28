// @vitest-environment jsdom
import { geometryBounds } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { sanitizeGraph, structureOf, withoutFiles } from '../graph/graph'
import { getNodeType } from '../graph/nodes'
import { noRun } from '../graph/test-nodes'
import { valuesOf } from '../graph/values'
import { defaultParams } from '../params'
import { getTool, gridTool, toolFor } from '../registry'
import { getTemplate } from '../templates'
import { MAX_LINES, TOO_LARGE } from '../text/hatch'
import { importNode } from './tool'

type P = Parameters<NonNullable<typeof importNode.prepare>>[0]

const frame = { w: 180, h: 267 }
const ctx = { frame }
const square =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 1000 1000"><rect x="0" y="0" width="1000" height="1000" stroke="#000"/></svg>'
const twoLayers =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">' +
    '<line x1="0" y1="0" x2="10" y2="0" stroke="#000"/>' +
    '<line x1="0" y1="0" x2="0" y2="10" stroke="#f00"/><line x1="0" y1="5" x2="10" y2="5" stroke="#f00"/></svg>'

async function run(over: Record<string, unknown>) {
    const p = { ...defaultParams(importNode.params), ...over } as P
    const data = await importNode.prepare!(p, ctx, {}, noRun)
    return {
        data,
        lineArt: importNode.lineArt(p, ctx, {}, data),
        messages: importNode.messages!(p, data),
        options: importNode.dynamicOptions!(data),
    }
}

describe('importNode', () => {
    it('is registered after grid', () => {
        expect(getTool('import')?.id).toBe(importNode.type)
    })

    it('opts out of frame clipping so an oversized import is never cut silently', () => {
        expect(importNode.clipToFrame).toBe(false)
    })

    it('asks for a file when there is none', async () => {
        const r = await run({ file: null })
        expect(r.lineArt).toEqual([])
        expect(r.messages).toEqual(['Open an SVG or HPGL file to start.'])
    })

    it('imports a 100 mm square at 100 mm in actual size', async () => {
        const r = await run({ file: { name: 'sq.svg', text: square }, fit: 'actual' })
        const b = geometryBounds(r.lineArt)!
        expect(b.w).toBeCloseTo(100, 6)
        expect(b.h).toBeCloseTo(100, 6)
    })

    it('hides layers', async () => {
        const file = { name: 'two.svg', text: twoLayers }
        const all = await run({ file, fit: 'actual' })
        expect(all.data.drawing!.layers.map((l) => l.id)).toEqual(['layer-1', 'layer-2'])
        const r = await run({ file, fit: 'actual', hiddenLayers: ['layer-1'] })
        expect(r.lineArt).toHaveLength(2)
    })

    it('labels layers with their shape counts', async () => {
        const r = await run({ file: { name: 'two.svg', text: twoLayers } })
        const opts = r.options.hiddenLayers
        expect(opts.map((o) => o.value)).toEqual(['layer-1', 'layer-2'])
        expect(opts[0].label).toMatch(/\(1\)$/)
        expect(opts[1].label).toMatch(/\(2\)$/)
    })

    it('rejects unsupported types', async () => {
        const r = await run({ file: { name: 'a.png', text: 'x' } })
        expect(r.messages).toEqual([{ text: 'Unsupported file type: .png (use SVG or HPGL).', tone: 'error' }])
        expect(r.lineArt).toEqual([])
    })

    it('matches extensions case-insensitively and reports a missing one', async () => {
        const ok = await run({ file: { name: 'SQ.SVG', text: square } })
        expect(ok.data.drawing).not.toBeNull()
        const none = await run({ file: { name: 'README', text: 'x' } })
        expect(none.messages).toEqual([{ text: 'Unsupported file type (use SVG or HPGL).', tone: 'error' }])
    })

    it('reports an empty svg', async () => {
        const r = await run({ file: { name: 'e.svg', text: '' } })
        expect(r.messages).toEqual([{ text: 'This file is not a readable SVG.', tone: 'error' }])
        expect(r.lineArt).toEqual([])
    })

    it('warns when every layer is hidden', async () => {
        const r = await run({
            file: { name: 'two.svg', text: twoLayers },
            hiddenLayers: ['layer-1', 'layer-2'],
        })
        expect(r.messages).toEqual(['All layers are hidden.'])
        expect(r.lineArt).toEqual([])
    })

    describe('layer pens', () => {
        const hpgl = { name: 'p.hpgl', text: 'IN;SP2;PU0,0;PD400,0;PU;SP9;PU0,0;PD0,400;' }
        const pensOf = (g: { pen: number }[]) => g.map((x) => x.pen)

        it('starts HPGL layers on their own pen, capped at 8', async () => {
            const r = await run({ file: hpgl, fit: 'actual' })
            expect(r.options.layerPens).toEqual([
                { value: 'layer-1', label: 'Pen 2 (1)', defaultPen: 2 },
                { value: 'layer-2', label: 'Pen 9 (1)', defaultPen: 8 },
            ])
            expect(pensOf(r.lineArt)).toEqual([2, 8])
        })

        it('starts SVG layers on pen 1', async () => {
            const r = await run({ file: { name: 'two.svg', text: twoLayers } })
            expect(r.options.layerPens.map((o) => o.defaultPen)).toEqual([1, 1])
            expect(new Set(pensOf(r.lineArt))).toEqual(new Set([1]))
        })

        it('uses the chosen pen of a layer over its default', async () => {
            const r = await run({ file: hpgl, fit: 'actual', layerPens: { 'layer-1': 5 } })
            expect(pensOf(r.lineArt)).toEqual([5, 8])
        })
    })
})

describe('SVG fill hatching', () => {
    const file = {
        name: 'fill.svg',
        text: '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><path fill="#f00" fill-rule="evenodd" d="M0 0H10V10H0Z M3 3H7V7H3Z"/></svg>',
    }
    const settings = {
        file,
        fit: 'actual',
        align: 'top-left',
        fillStyle: 'hatch',
        hatchSpacing: 1,
        hatchAngle: 0,
        drawOutlines: false,
    }

    it('hatches a colored shape and leaves evenodd holes empty', async () => {
        const r = await run(settings)
        expect(r.lineArt).toHaveLength(14)
        for (const { points: p } of r.lineArt.filter((g) => g.points[1] > 3 && g.points[1] < 7)) {
            expect(Math.max(p[0], p[2]) <= 3 || Math.min(p[0], p[2]) >= 7).toBe(true)
        }
        expect(r.options.layerPens.some((l) => l.label.includes('Fill #ff0000'))).toBe(true)
    })

    it('keeps output spacing at 1 mm when scaled, rotated or fitted', async () => {
        for (const placement of [{ fit: 'scale', scalePct: 200 }, { fit: 'fit' }, { rotation: '90' }]) {
            const r = await run({ ...settings, ...placement })
            const ys = [...new Set(r.lineArt.map((g) => g.points[1]))].sort((a, b) => a - b)
            for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeCloseTo(1)
        }
    })

    it('adds perpendicular lines for cross hatch and optional original contours', async () => {
        const single = await run(settings)
        const cross = await run({ ...settings, fillStyle: 'cross' })
        expect(cross.lineArt.length).toBe(single.lineArt.length * 2)
        const outline = await run({ ...settings, drawOutlines: true })
        expect(outline.lineArt.length).toBe(single.lineArt.length + 2)
        const angled = await run({ ...settings, hatchAngle: 45 })
        for (const { points: p } of angled.lineArt) expect(p[3] - p[1]).toBeCloseTo(p[2] - p[0])
    })

    it('assigns fill pens and hides fill layers independently', async () => {
        const r = await run({ ...settings, layerPens: { 'fill-layer-1': 4 } })
        expect(new Set(r.lineArt.map((g) => g.pen))).toEqual(new Set([4]))
        expect((await run({ ...settings, hiddenLayers: ['fill-layer-1'] })).lineArt).toEqual([])
    })

    it('does not change HPGL when SVG hatch settings are enabled', async () => {
        const r = await run({ ...settings, file: { name: 'a.plt', text: 'IN;SP2;PU0,0;PD400,0;' } })
        expect(r.lineArt).toEqual([{ pen: 2, points: [0, 0, 10, 0] }])
    })
})

it('keeps hatch spacing and direction when the position node scales and turns the art', async () => {
    const tool = getTool('import')!
    const p = {
        ...defaultParams(tool.params),
        file: { name: 'sq.svg', text: square },
        fit: 'actual',
        fillStyle: 'hatch',
        hatchSpacing: 1,
        hatchAngle: 0,
        drawOutlines: false,
        placeScale: 200,
        placeRotation: 45,
    }
    const data = await tool.prepare!(p, ctx)
    const geometry = tool.lineArt(p, ctx, data)
    const ys = [...new Set(geometry.map((g) => Math.round(g.points[1] * 1e6) / 1e6))].sort((a, b) => a - b)
    expect(ys.length).toBeGreaterThan(100)
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeCloseTo(1)
    for (const { points } of geometry) expect(points[1]).toBeCloseTo(points[3])
})

describe('the Import node in graphs', () => {
    it('has the template Import → Position → Border → Plot with every param exposed', () => {
        const node = (id: string, type: string, x: number) => ({
            id,
            type,
            x,
            y: 0,
            params: defaultParams(getNodeType(type)!.params),
        })
        const nodes = [
            node('core', 'import', 0),
            node('place', 'position', 220),
            node('plot', 'plot', 660),
            node('border', 'border', 440),
        ]
        expect(getTemplate('import')!.graph).toStrictEqual({
            version: 1,
            nodes,
            wires: [
                { from: 'core', to: 'place', input: 'art' },
                { from: 'place', to: 'border', input: 'art' },
                { from: 'border', to: 'plot', input: 'art' },
            ],
            exposed: nodes.flatMap((n) => Object.keys(n.params).map((key) => `${n.id}.${key}`)),
        })
    })

    it('draws with Grid through Merge, without colour mode and on the main thread', async () => {
        const grid = getTemplate('grid')!.graph
        const last = grid.wires.find((w) => w.to === 'place')!
        const defaults = (type: string) => defaultParams(getNodeType(type)!.params)
        const graph = {
            ...grid,
            nodes: [
                ...grid.nodes,
                {
                    id: 'n1',
                    type: 'import',
                    x: 0,
                    y: 0,
                    params: { ...defaults('import'), file: { name: 'sq.svg', text: square } },
                },
                { id: 'n2', type: 'merge', x: 0, y: 0, params: {} },
            ],
            wires: [
                ...grid.wires.filter((w) => w !== last),
                { from: last.from, to: 'n2', input: 'back' },
                { from: 'n1', to: 'n2', input: 'front' },
                { from: 'n2', to: 'place', input: 'art' },
            ],
        }
        const tool = toolFor(structureOf(graph))
        expect(tool.color).toBeUndefined()
        expect(tool.worker).toBe(false)
        const p = valuesOf(graph)
        const lines = tool.lineArt(p, ctx, await tool.prepare!(p, ctx))
        const gridValues = defaultParams(gridTool.params)
        const gridLines = gridTool.lineArt(gridValues, ctx, await gridTool.prepare?.(gridValues, ctx))
        expect(gridLines.length).toBeGreaterThan(0)
        expect(lines.slice(0, gridLines.length)).toEqual(gridLines)
        expect(lines).toHaveLength(gridLines.length + 1)
        // the 100 × 100 mm square, fitted to the 180 mm width of the frame and centred in its height of 267 mm
        const b = geometryBounds(lines.slice(gridLines.length))!
        expect(b.x).toBeCloseTo(0)
        expect(b.x + b.w).toBeCloseTo(180)
        expect(b.y).toBeCloseTo(43.5)
        expect(b.y + b.h).toBeCloseTo(223.5)
    })

    it('loads a stored graph with its values and without a file', () => {
        const template = getTemplate('import')!.graph
        const used = {
            ...template,
            nodes: template.nodes.map((n) =>
                n.id === 'core'
                    ? { ...n, params: { ...n.params, fit: 'actual', file: { name: 'sq.svg', text: square } } }
                    : n
            ),
        }
        const loaded = sanitizeGraph(JSON.parse(JSON.stringify(withoutFiles(used))))!
        expect(loaded.nodes.find((n) => n.type === 'import')!.params).toMatchObject({ fit: 'actual', file: null })
    })
})

describe('importNode limits', () => {
    const svgOf = (body: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 1000 1000">${body}</svg>`

    it('draws a layer with more outlines than one call can take as arguments', async () => {
        const squares = Array.from(
            { length: 150_000 },
            (_, i) => `M${(i % 750) * 2} ${Math.floor(i / 750) * 2}h1v1h-1z`
        )
        const file = { name: 'many.svg', text: svgOf(`<path fill="#000" d="${squares.join('')}"/>`) }
        // A wide, low grid at angle 0 keeps this one fill inside the hatch budget.
        const spacing = importNode.params.hatchSpacing.max
        const r = await run({ file, fillStyle: 'hatch', hatchSpacing: spacing, hatchAngle: 0 })
        expect(r.lineArt.length).toBeGreaterThanOrEqual(150_000)
    }, 60_000)

    // 100 mm tall and 0.1 mm wide: a hatch across the bars gives about 333 lines for each.
    const bars = (count: number) => Array.from({ length: count }, (_, i) => `M${i * 2} 0h1v1000h-1z`).join('')
    const barHatch = (count: number) => ({
        file: { name: 'bars.svg', text: svgOf(`<path fill="#000" d="${bars(count)}"/>`) },
        fit: 'actual',
        hatchSpacing: 0.3,
    })

    it.each([
        { pass: 'first', fillStyle: 'hatch', hatchAngle: 0 },
        { pass: 'cross', fillStyle: 'cross', hatchAngle: 90 },
    ])('takes a $pass hatch pass with more lines than one call can take as arguments', async (over) => {
        const r = await run({ ...barHatch(500), ...over, drawOutlines: false })
        expect(r.lineArt.length).toBeGreaterThanOrEqual(150_000)
    })

    it('does not count outlines toward the hatch limit', async () => {
        const r = await run({ ...barHatch(2990), fillStyle: 'hatch', hatchAngle: 0 })
        expect(r.lineArt.length).toBeGreaterThan(MAX_LINES)
    })

    it('rejects fills whose hatch lines pass the limit together', async () => {
        // above MAX_LINES lines together, but inside the hatch budget, which gives the same message
        const rects = '<rect width="1000" height="1000" fill="#000"/>'.repeat(700)
        const file = { name: 'stacked.svg', text: svgOf(rects) }
        await expect(run({ file, fillStyle: 'cross', hatchSpacing: 0.3 })).rejects.toThrow(new RangeError(TOO_LARGE))
    }, 60_000)
})

describe('hatch of a finely flattened drawing', () => {
    it('hatches a traced compound path that the finer curves give more edges', async () => {
        // 4000 curves: a grid of 32 x 32 round blobs, about 100 mm wide, as a tracing program writes them.
        const blobs = Array.from({ length: 1000 }, (_, i) => {
            const x = (i % 32) * 3
            const y = Math.floor(i / 32) * 3
            return `M${x + 4} ${y + 2}C${x + 4} ${y + 3.1} ${x + 3.1} ${y + 4} ${x + 2} ${y + 4}C${x + 0.9} ${y + 4} ${x} ${y + 3.1} ${x} ${y + 2}C${x} ${y + 0.9} ${x + 0.9} ${y} ${x + 2} ${y}C${x + 3.1} ${y} ${x + 4} ${y + 0.9} ${x + 4} ${y + 2}Z`
        })
        const file = {
            name: 'traced.svg',
            text: `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100"><path fill="#000" d="${blobs.join('')}"/></svg>`,
        }
        const r = await run({ file, fit: 'fit', fillStyle: 'hatch', hatchAngle: 45, drawOutlines: false })
        expect(r.lineArt.length).toBeGreaterThan(500)
    })
})

describe('the hatch budget of one run', () => {
    // The budget of `lineArt` in crossings + rows, as the tool declares it.
    const budget = 4_000_000

    // One filled path for each entry of `paths`, on a sheet of 1000 x 1000 units.
    const fills = (...paths: string[]) => ({
        name: 'budget.svg',
        text: `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 1000 1000">${paths.map((d) => `<path fill="#000" d="${d}"/>`).join('')}</svg>`,
    })
    // Squares on top of each other: each row crosses the two upright edges of every one. Fitted, their side is
    // 180 mm, which is 225 rows at a spacing of 0.8 mm.
    const stack = (count: number) => 'M0 0h1000v1000h-1000z'.repeat(count)
    const hatched = (file: { name: string; text: string }, over: Record<string, unknown> = {}) =>
        run({ file, fillStyle: 'hatch', hatchSpacing: 0.8, hatchAngle: 0, drawOutlines: false, ...over })
    const tooLarge = new RangeError(TOO_LARGE)

    it('hatches a large traced path', async () => {
        // 20,000 round blobs of 4 curves each, 100 across and 200 down.
        const blobs = Array.from({ length: 20_000 }, (_, i) => {
            const x = (i % 100) * 5
            const y = Math.floor(i / 100) * 5
            return `M${x + 4} ${y + 2}C${x + 4} ${y + 3.1} ${x + 3.1} ${y + 4} ${x + 2} ${y + 4}C${x + 0.9} ${y + 4} ${x} ${y + 3.1} ${x} ${y + 2}C${x} ${y + 0.9} ${x + 0.9} ${y} ${x + 2} ${y}C${x + 3.1} ${y} ${x + 4} ${y + 0.9} ${x + 4} ${y + 2}Z`
        })
        const r = await hatched(fills(blobs.join('')), { hatchSpacing: 0.3, hatchAngle: 45 })
        expect(r.lineArt.length).toBeGreaterThan(20_000)
    }, 60_000)

    it('refuses a fill of thousands of stacked shapes', async () => {
        // 37,500 bars of the full height, each 0.02 units beside the last: 265 rows cross all of them.
        const bars = Array.from({ length: 37_500 }, (_, i) => `M${i / 50} 0h100v1000h-100z`).join('')
        await expect(hatched(fills(bars))).rejects.toThrow(tooLarge)
    }, 60_000)

    it('counts all fills of a run together', async () => {
        // Each fill: 2,000 squares x 2 edges x 225 rows = 900,000 crossings. Five pass the budget.
        const one = stack(2000)
        expect((await hatched(fills(one))).lineArt).toHaveLength(225)
        await expect(hatched(fills(one, one, one, one, one))).rejects.toThrow(tooLarge)
    }, 60_000)

    it('counts rows as well as crossings', async () => {
        // Two squares of 1 mm at the top and the bottom of the frame: 890 rows at 0.3 mm, few of them crossed.
        // 5,000 such fills have 4,450,000 rows.
        const pair = 'M0 0h1v1h-1zM0 266h1v1h-1z'
        const file = (count: number) => ({
            name: 'rows.svg',
            text: `<svg xmlns="http://www.w3.org/2000/svg" width="180mm" height="267mm" viewBox="0 0 180 267">${`<path fill="#000" d="${pair}"/>`.repeat(count)}</svg>`,
        })
        const one = await hatched(file(1), { hatchSpacing: 0.3 })
        // a line of one square takes two crossings, so the crossings alone are far inside the budget
        expect(one.lineArt.length * 2 * 5000).toBeLessThan(budget)
        await expect(hatched(file(5000), { hatchSpacing: 0.3 })).rejects.toThrow(tooLarge)
    }, 60_000)

    it('shares the budget between the two cross passes', async () => {
        // 6,000 squares x 2 edges x 225 rows = 2,700,000 crossings in each direction.
        const file = fills(stack(6000))
        expect((await hatched(file)).lineArt).toHaveLength(225)
        await expect(hatched(file, { fillStyle: 'cross' })).rejects.toThrow(tooLarge)
    }, 60_000)
})

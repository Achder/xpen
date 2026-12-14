// @vitest-environment jsdom
import { geometryBounds } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { defaultParams } from '../params'
import { getTool } from '../registry'
import { importTool } from './tool'

type P = Parameters<NonNullable<typeof importTool.prepare>>[0]

const frame = { w: 180, h: 267 }
const ctx = { frame }
const square =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 1000 1000"><rect x="0" y="0" width="1000" height="1000" stroke="#000"/></svg>'
const twoLayers =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">' +
    '<line x1="0" y1="0" x2="10" y2="0" stroke="#000"/>' +
    '<line x1="0" y1="0" x2="0" y2="10" stroke="#f00"/><line x1="0" y1="5" x2="10" y2="5" stroke="#f00"/></svg>'

async function run(over: Record<string, unknown>) {
    const p = { ...defaultParams(importTool.params), ...over } as P
    const data = await importTool.prepare!(p, ctx)
    return {
        data,
        lineArt: importTool.lineArt(p, ctx, data),
        messages: importTool.messages!(p, data),
        options: importTool.dynamicOptions!(data),
    }
}

describe('importTool', () => {
    it('is registered after grid', () => {
        expect(getTool('import')?.id).toBe(importTool.id)
    })

    it('opts out of frame clipping so an oversized import is never cut silently', () => {
        expect(importTool.clipToFrame).toBe(false)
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

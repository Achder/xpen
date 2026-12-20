import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import { defineTool, type ToolContext } from './define'
import { chainTool } from './graph/test-nodes'
import { defaultParams, prepareKey } from './params'
import { tools } from './registry'

const frame = { w: 100, h: 50 }
const frames: ToolContext['frame'][] = []
// Draws a line along the full frame diagonal, so the art edge is the frame edge it is given.
const base = defineTool({
    id: 'base',
    name: 'Base',
    params: { n: { kind: 'number', label: 'N', min: 0, max: 1, step: 1, default: 0 } },
    prepareUsesFrame: true,
    prepare: (_p, ctx) => {
        frames.push(ctx.frame)
        return ctx.frame
    },
    lineArt: (_p, ctx) => [{ pen: 1, points: [0, 0, ctx.frame.w, ctx.frame.h] }],
    color: (target, _p, ctx) =>
        target.rect(0, 0, ctx.frame.w, ctx.frame.h, {
            fill: { x1: 0, y1: 0, x2: ctx.frame.w, y2: 0, stops: [] },
        }),
})
const tool = chainTool(base, ['border'])
const off = defaultParams(tool.params)
const on = { ...off, border: true, borderInset: 5 }

describe('border and plot nodes', () => {
    it('gives every studio tool the border params, off by default', () => {
        for (const t of tools) expect(defaultParams(t.params)).toMatchObject({ border: false })
    })

    it('leaves the art unchanged when off', () => {
        expect(tool.lineArt(off, { frame }, undefined)).toEqual([{ pen: 1, points: [0, 0, 100, 50] }])
    })

    it('draws the art inside the border, so the art edge is the border', () => {
        expect(tool.lineArt(on, { frame }, undefined)).toEqual([
            { pen: 1, points: [5, 5, 95, 45] },
            { pen: 1, points: [5, 5, 95, 5, 95, 45, 5, 45, 5, 5] },
        ])
    })

    it('puts every line, border included, on the single pen', () => {
        const art = tool.lineArt({ ...on, pen: 4 }, { frame }, undefined)
        expect(art.map((l) => l.pen)).toEqual([4, 4])
    })

    it('in multi mode keeps the tool pens and puts the border on its own pen', () => {
        const multi = chainTool(
            {
                ...base,
                lineArt: () => [
                    { pen: 3, points: [0, 0, 1, 1] },
                    { pen: 5, points: [1, 1, 2, 2] },
                ],
            },
            ['border']
        )
        const p = { ...defaultParams(multi.params), border: true, penMode: 'multi', pen: 7, borderPen: 2 }
        expect(multi.lineArt(p, { frame }, undefined).map((l) => l.pen)).toEqual([3, 5, 2])
    })

    it('defaults to every line on pen 1', () => {
        expect(defaultParams(tool.params)).toMatchObject({ penMode: 'single', pen: 1, borderPen: 1 })
        expect(tool.lineArt(on, { frame }, undefined).map((l) => l.pen)).toEqual([1, 1])
    })

    it('prepares in the inner frame and keys the prepare on the border', async () => {
        frames.length = 0
        await tool.prepare!(on, { frame })
        expect(frames).toEqual([{ w: 90, h: 40 }])
        expect(prepareKey(tool, on, frame)).not.toBe(prepareKey(tool, off, frame))
    })

    it('moves the color drawing inside the border and strokes the border', () => {
        const calls: unknown[][] = []
        const target = {
            rect: (...a: unknown[]) => calls.push(['rect', ...a]),
            path: (...a: unknown[]) => calls.push(['path', ...a]),
        } as unknown as VectorTarget
        tool.color!(target, { ...on, borderColor: '#ff0000' }, { frame }, undefined)
        expect(calls).toEqual([
            ['rect', 5, 5, 90, 40, { fill: { x1: 5, y1: 5, x2: 95, y2: 5, stops: [] } }],
            ['path', [[5, 5, 95, 5, 95, 45, 5, 45, 5, 5]], false, { stroke: '#ff0000', strokeWidth: 0.3 }],
        ])
    })

    it('limits the inset to a quarter of the short side', () => {
        const art = tool.lineArt({ ...on, borderInset: 50 }, { frame }, undefined)
        expect(art[0].points).toEqual([12.5, 12.5, 87.5, 37.5])
    })

    it('gives the gestures the inner frame and moves their centers by the inset', () => {
        const turning = chainTool(
            {
                ...base,
                canvas: (_p, f) => [
                    { kind: 'rotate', label: 'R', key: 'n', sign: 1, center: { x: f.w, y: f.h } },
                    { kind: 'drag', label: 'D', x: { key: 'n', per: 1 / f.w } },
                ],
            },
            ['border']
        )
        expect(turning.canvas!(on, frame, undefined)).toEqual([
            { kind: 'rotate', label: 'R', key: 'n', sign: 1, center: { x: 95, y: 45 } },
            { kind: 'drag', label: 'D', x: { key: 'n', per: 1 / 90 } },
        ])
    })

    it('gives a tool param that shares a key with the border its own key', () => {
        const clash = { ...base, params: { border: { kind: 'toggle', label: 'B', default: true } } } as const
        const keys = Object.keys(chainTool(clash, ['border']).params)
        expect(keys).toContain('border')
        expect(keys).toContain('border.border')
    })
})

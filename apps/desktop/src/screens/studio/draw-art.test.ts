import { defaultParams, gridTool, type ParamValue } from '@xpen/tools'
import type { Style, VectorTarget } from '@xpen/vector/types'
import { packGeometry } from '@xpen/vector/packed'
import { expect, test, vi } from 'vitest'
import { drawArt } from './draw-art'
import type { AnyTool } from './prepare-runner'

function recorder() {
    const calls: { op: string; args: unknown[] }[] = []
    const target: VectorTarget = {
        rect: (...args) => calls.push({ op: 'rect', args }),
        ellipse: (...args) => calls.push({ op: 'ellipse', args }),
        path: (...args) => calls.push({ op: 'path', args }),
        text: (...args) => calls.push({ op: 'text', args }),
        composite: (...args) => calls.push({ op: 'composite', args }),
    }
    return { calls, target }
}

const frame = { x: 15, y: 20, w: 100, h: 80 }
const red = { color: '#ff0000', widthMm: 0.5 }
const pens = [{ color: '#1d1d1f', widthMm: 0.3 }, red]
const paper = '#f0e8d8'

/** Path points come as typed sub-arrays: compare their values. */
const plainCalls = (calls: { op: string; args: unknown[] }[]) =>
    calls.map((c) =>
        c.op === 'path' ? { ...c, args: [(c.args[0] as Float64Array[]).map((p) => [...p]), ...c.args.slice(1)] } : c
    )

test('line art fills the frame with the paper, then draws polylines as paths and dots as ellipses in frame-local mm, multiplied', () => {
    const { calls, target } = recorder()
    drawArt(target, {
        pens,
        paper,
        mode: 'lineArt',
        tool: gridTool as AnyTool,
        params: defaultParams(gridTool.params),
        frame,
        dataFrame: { w: 100, h: 80 },
        data: undefined,
        geometry: packGeometry([
            { pen: 1, points: [15, 20, 30, 40, 35, 45] },
            { pen: 1, points: [50, 60] },
            { pen: 2, points: [1, 2, 3, 4] },
        ]),
    })
    const line = { stroke: '#1d1d1f', strokeWidth: 0.3 } satisfies Style
    expect(plainCalls(calls)).toEqual([
        { op: 'rect', args: [0, 0, 100, 80, { fill: paper } satisfies Style] },
        { op: 'composite', args: ['multiply'] },
        { op: 'path', args: [[[15, 20, 30, 40, 35, 45]], false, line] },
        { op: 'ellipse', args: [50, 60, 0.15, 0.15, 0, { fill: '#1d1d1f' } satisfies Style] },
        { op: 'path', args: [[[1, 2, 3, 4]], false, { stroke: '#ff0000', strokeWidth: 0.5 } satisfies Style] },
    ])
})

test('one-pen line art is not multiplied; several pens are, once, after the paper', () => {
    const base = {
        pens,
        paper,
        mode: 'lineArt' as const,
        tool: gridTool as AnyTool,
        params: {},
        frame,
        dataFrame: { w: 100, h: 80 },
        data: undefined,
    }
    const one = recorder()
    drawArt(one.target, {
        ...base,
        geometry: packGeometry([
            { pen: 2, points: [1, 2, 3, 4] },
            { pen: 2, points: [5, 6] },
        ]),
    })
    expect(one.calls.some((c) => c.op === 'composite')).toBe(false)
    const two = recorder()
    drawArt(two.target, {
        ...base,
        geometry: packGeometry([
            { pen: 1, points: [1, 2, 3, 4] },
            { pen: 2, points: [5, 6] },
        ]),
    })
    expect(two.calls.filter((c) => c.op === 'composite')).toEqual([{ op: 'composite', args: ['multiply'] }])
    expect(two.calls.findIndex((c) => c.op === 'composite')).toBe(1)
    expect(two.calls[0].op).toBe('rect')
})

test("each line draws in its pen's color and width, a dot at half its width; an unknown pen in the default pen", () => {
    const { calls, target } = recorder()
    drawArt(target, {
        mode: 'lineArt',
        tool: gridTool as AnyTool,
        params: {},
        frame,
        dataFrame: { w: 100, h: 80 },
        data: undefined,
        pens: [red, { color: '#00ff00', widthMm: 0.8 }],
        paper,
        geometry: packGeometry([
            { pen: 2, points: [1, 2, 3, 4] },
            { pen: 2, points: [5, 6] },
            { pen: 1, points: [7, 8] },
            { pen: 3, points: [1, 2, 3, 4] },
            { pen: 0, points: [9, 9] },
        ]),
    })
    expect(plainCalls(calls).slice(2)).toEqual([
        { op: 'path', args: [[[1, 2, 3, 4]], false, { stroke: '#00ff00', strokeWidth: 0.8 }] },
        { op: 'ellipse', args: [5, 6, 0.4, 0.4, 0, { fill: '#00ff00' }] },
        { op: 'ellipse', args: [7, 8, 0.25, 0.25, 0, { fill: '#ff0000' }] },
        { op: 'path', args: [[[1, 2, 3, 4]], false, { stroke: '#000000', strokeWidth: 0.3 }] },
        { op: 'ellipse', args: [9, 9, 0.15, 0.15, 0, { fill: '#000000' }] },
    ])
})

test('color mode calls tool.color with the params and frame size the data was prepared with', () => {
    const { calls, target } = recorder()
    const color = vi.fn()
    const tool = { ...gridTool, color } as unknown as AnyTool
    const params: Record<string, ParamValue> = defaultParams(gridTool.params)
    const data = { displacement: new Float32Array(4) }
    drawArt(target, {
        mode: 'color',
        tool,
        params,
        frame,
        dataFrame: { w: 90, h: 70 },
        data,
        pens,
        paper,
        geometry: packGeometry([{ pen: 1, points: [1, 2, 3, 4] }]),
    })
    expect(color).toHaveBeenCalledWith(target, params, { frame: { w: 90, h: 70 } }, data)
    expect(calls).toEqual([])
})

test('color mode draws nothing before a tool with prepare has data', () => {
    const { target } = recorder()
    const color = vi.fn()
    const tool = { ...gridTool, color } as unknown as AnyTool
    drawArt(target, {
        mode: 'color',
        tool,
        params: {},
        frame,
        dataFrame: { w: 100, h: 80 },
        data: undefined,
        pens,
        paper,
        geometry: packGeometry([]),
    })
    expect(color).not.toHaveBeenCalled()
})

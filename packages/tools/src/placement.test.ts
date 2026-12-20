import { expect, test } from 'vitest'
import type { VectorTarget } from '@xpen/vector/types'
import { defineTool } from './define'
import { chainTool } from './graph/test-nodes'
import { placementMatrix, transformTarget } from './placement'
import { defaultParams } from './params'

const frame = { w: 100, h: 50 }
const base = defineTool({
    id: 'line',
    name: 'Line',
    params: {},
    lineArt: () => [{ pen: 1, points: [50, 25, 60, 25] }],
})
const tool = chainTool(base, ['place'])
const run = (over: Record<string, number>) =>
    tool.lineArt({ ...defaultParams(tool.params), ...over }, { frame }, undefined)

test('at the defaults the line art is the same array', () => {
    const p = defaultParams(tool.params)
    expect(placementMatrix(p, frame)).toBeNull()
    const art = run({})
    expect(art).toEqual([{ pen: 1, points: [50, 25, 60, 25] }])
})

test('rotation turns clockwise on screen around the frame center, then the move applies', () => {
    const [line] = run({ placeRotation: 90, placeX: 5, placeY: -3 })
    const pts = line.points.map((v) => Math.round(v * 1e9) / 1e9)
    // (50,25) is the center: it only moves. (60,25) is 10 mm right of it: turned 90° clockwise it is 10 mm below.
    expect(pts).toEqual([55, 22, 55, 32])
})

test('the color target maps rects to turned paths and adds the turn to ellipses and gradients', () => {
    const calls: unknown[] = []
    const rec: VectorTarget = {
        rect: (...a) => calls.push(['rect', ...a]),
        ellipse: (...a) => calls.push(['ellipse', ...a]),
        path: (lines, closed) => calls.push(['path', lines.map((l) => Array.from(l, Math.round)), closed]),
        text: (...a) => calls.push(['text', ...a]),
    }
    const m = placementMatrix({ placeRotation: 90, placeX: 0, placeY: 0 }, frame)!
    const t = transformTarget(rec, m)
    t.rect(50, 25, 10, 0, {})
    t.ellipse(50, 25, 3, 2, 10, {})
    expect(calls[0]).toEqual(['path', [[50, 25, 50, 35, 50, 35, 50, 25]], true])
    expect(calls[1]).toEqual(['ellipse', 50, 25, 3, 2, 100, {}])
    const moved = transformTarget(rec, placementMatrix({ placeRotation: 0, placeX: 2, placeY: 1 }, frame)!)
    moved.rect(0, 0, 4, 4, { fill: { x1: 0, y1: 0, x2: 1, y2: 0, stops: [] } })
    expect(calls[2]).toEqual(['rect', 2, 1, 4, 4, { fill: { x1: 2, y1: 1, x2: 3, y2: 1, stops: [] } }])
})

test('scale grows the drawing around the frame center; the color target scales sizes and fonts, not line widths', () => {
    const [line] = run({ placeScale: 200 })
    expect(line.points).toEqual([50, 25, 70, 25])
    const calls: unknown[] = []
    const rec: VectorTarget = {
        rect: (...a) => calls.push(['rect', ...a]),
        ellipse: (...a) => calls.push(['ellipse', ...a]),
        path: () => {},
        text: (...a) => calls.push(['text', ...a]),
    }
    const t = transformTarget(rec, placementMatrix({ placeScale: 50, placeRotation: 0, placeX: 0, placeY: 0 }, frame)!)
    t.rect(50, 25, 10, 4, { strokeWidth: 0.3 })
    t.ellipse(60, 25, 4, 2, 0, {})
    t.text('a', 50, 25, 0, { family: 'x', exportFamily: 'x', size: 10, weight: '400' }, {})
    expect(calls).toEqual([
        ['rect', 50, 25, 5, 2, { strokeWidth: 0.3 }],
        ['ellipse', 55, 25, 2, 1, 0, {}],
        ['text', 'a', 50, 25, 0, { family: 'x', exportFamily: 'x', size: 5, weight: '400' }, {}],
    ])
})

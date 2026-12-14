import { defaultParams, gridTool } from '@xpen/tools'
import { GlMeshError, type GlTarget } from '@xpen/vector'
import { packGeometry } from '@xpen/vector/packed'
import type { VectorTarget } from '@xpen/vector/types'
import { expect, test, vi } from 'vitest'
import { lineArtGeometry } from './line-art'
import type { AnyTool } from './prepare-runner'
import { renderFrame, type FrameArt, type FrameView } from './render-frame'

const tool = gridTool as AnyTool
const frame = { x: 15, y: 15, w: 180, h: 267 }
// 2 px per mm at device pixel ratio 2, sheet mm 0 at (40, 40) device px: the frame origin is at 40 + 15 × 4 = 100.
const view: FrameView = { w: 920, h: 1268, scale: 4, offset: { x: 40, y: 40 } }

/** A canvas whose 2D context records the calls the drawing makes. */
function recordingCanvas() {
    const calls: { op: string; args: unknown[] }[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
        get: (target, prop: string) =>
            prop in target ? target[prop] : (...args: unknown[]) => void calls.push({ op: prop, args }),
        set: (target, prop: string, value) => {
            target[prop] = value
            calls.push({ op: `${prop}=`, args: [value] })
            return true
        },
    })
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
    return { calls, canvas }
}

const red = { color: '#ff0000', widthMm: 0.5 }
/** What the drawing sets and fills: the styles, the composite operation and the filled rects. */
const paints = (calls: { op: string; args: unknown[] }[]) =>
    calls
        .filter(
            (c) => /^(fillStyle|strokeStyle|lineWidth|globalCompositeOperation)=$/.test(c.op) || c.op === 'fillRect'
        )
        .map((c) => `${c.op}${c.args.join(',')}`)

const lineArt = (over: Partial<FrameArt> = {}): FrameArt => ({
    mode: 'lineArt',
    tool,
    params: {},
    frame,
    dataFrame: { w: 180, h: 267 },
    data: undefined,
    pens: [],
    paper: '#f7f5f0',
    geometry: packGeometry([{ pen: 1, points: [0, 0, 10, 0] }]),
    ...over,
})

test('line art maps frame-local mm onto the frame in device px, without a clip', () => {
    const { calls, canvas } = recordingCanvas()
    renderFrame(canvas, lineArt(), view)
    expect([canvas.width, canvas.height]).toEqual([920, 1268])
    expect(calls.filter((c) => c.op === 'setTransform').at(-1)?.args).toEqual([4, 0, 0, 4, 100, 100])
    expect(calls.filter((c) => c.op === 'lineTo')).toEqual([{ op: 'lineTo', args: [10, 0] }])
    expect(calls.some((c) => c.op === 'clip')).toBe(false)
})

test('color mode clips to the frame and puts its top-left at the origin', () => {
    const { calls, canvas } = recordingCanvas()
    const color = vi.fn()
    const params = { ...defaultParams(tool.params), xShapes: 7 }
    const data = { displacement: new Float32Array(0) }
    renderFrame(
        canvas,
        {
            mode: 'color',
            tool: { ...tool, color } as unknown as AnyTool,
            params,
            frame,
            dataFrame: { w: 170, h: 250 },
            data,
            pens: [red],
            paper: '#000000',
            geometry: null,
        },
        view
    )
    expect(calls.find((c) => c.op === 'rect')?.args).toEqual([100, 100, 720, 1068])
    expect(calls.some((c) => c.op === 'clip')).toBe(true)
    expect(calls.filter((c) => c.op === 'setTransform').at(-1)?.args).toEqual([4, 0, 0, 4, 100, 100])
    expect(color).toHaveBeenCalledWith(expect.anything(), params, { frame: { w: 170, h: 250 } }, data)
})

test('the clip of one frame does not stay for the next', () => {
    const { calls, canvas } = recordingCanvas()
    renderFrame(canvas, lineArt({ mode: 'color', geometry: null }), view)
    const ops = calls.map((c) => c.op)
    expect(ops.indexOf('save')).toBeLessThan(ops.indexOf('clip'))
    expect(ops.lastIndexOf('restore')).toBeGreaterThan(ops.indexOf('clip'))
})

test('the clip is undone when drawing throws', () => {
    const { calls, canvas } = recordingCanvas()
    const color = () => {
        throw new Error('Gradient stops are invalid.')
    }
    const art = lineArt({ mode: 'color', tool: { ...tool, color } as unknown as AnyTool, data: {}, geometry: null })
    expect(() => renderFrame(canvas, art, view)).toThrow('Gradient stops are invalid.')
    expect(calls.at(-1)?.op).toBe('restore')
})

test('line art paints the frame in the paper color, then multiplies each pen over it', () => {
    const { calls, canvas } = recordingCanvas()
    const geometry = packGeometry([
        { pen: 2, points: [0, 0, 10, 0] },
        { pen: 2, points: [5, 5, 6, 6] },
        { pen: 1, points: [1, 1, 2, 2] },
    ])
    renderFrame(canvas, lineArt({ pens: [{ color: '#00ff00', widthMm: 0.2 }, red], paper: '#eeddcc', geometry }), view)
    expect(paints(calls).slice(paints(calls).indexOf('fillStyle=#eeddcc'))).toEqual([
        'fillStyle=#eeddcc',
        'fillRect0,0,180,267',
        'globalCompositeOperation=multiply',
        // Set when the pen changes only.
        'strokeStyle=#ff0000',
        'lineWidth=0.5',
        'strokeStyle=#00ff00',
        'lineWidth=0.2',
    ])
})

test('color mode paints no paper and keeps the normal composite operation', () => {
    const { calls, canvas } = recordingCanvas()
    const color = vi.fn()
    renderFrame(
        canvas,
        lineArt({
            mode: 'color',
            tool: { ...tool, color } as unknown as AnyTool,
            data: {},
            geometry: null,
            paper: '#eeddcc',
        }),
        view
    )
    expect(paints(calls).filter((p) => p.includes('eeddcc') || p.includes('multiply'))).toEqual([])
})

test('a coarse draft in line art mode draws the geometry that lineArtGeometry gives', () => {
    const params = { ...defaultParams(gridTool.params), xShapes: 2, yShapes: 2, octaves: 1 }
    const dataFrame = { w: 30, h: 20 }
    const data = gridTool.prepare!(params as never, { frame: dataFrame })
    const draft = lineArt({ params, dataFrame, data, geometry: null })
    const exact = lineArt({ params, dataFrame, data, geometry: lineArtGeometry(tool, params, dataFrame, data) })

    const a = recordingCanvas()
    renderFrame(a.canvas, draft, view)
    const b = recordingCanvas()
    renderFrame(b.canvas, exact, view)
    const lines = (calls: { op: string }[]) => calls.filter((c) => c.op === 'lineTo' || c.op === 'moveTo')
    expect(lines(a.calls).length).toBeGreaterThan(0)
    expect(lines(a.calls)).toEqual(lines(b.calls))
    // On the paper, in the pens: the same as the exact line art.
    expect(paints(a.calls)).toEqual(paints(b.calls))
})

test('the line art of a coarse draft is made once for redraws with the same line-art inputs', () => {
    const lineArtFn = vi.fn(() => [{ pen: 1, points: [0, 0, 1, 1] }])
    const counted = { ...tool, lineArt: lineArtFn } as unknown as AnyTool
    const data = {}
    const { canvas } = recordingCanvas()
    renderFrame(canvas, lineArt({ tool: counted, data, geometry: null }), view)
    // A resize and a fresh params object with the same values: no new line art.
    renderFrame(canvas, lineArt({ tool: counted, data, geometry: null, params: {} }), { ...view, w: 900 })
    expect(lineArtFn).toHaveBeenCalledTimes(1)
    renderFrame(canvas, lineArt({ tool: counted, data: {}, geometry: null }), view)
    expect(lineArtFn).toHaveBeenCalledTimes(2)
})

/** A WebGL2 target that records its frames; `fail` makes its drawing throw like the mesh does. */
function fakeGl(fail: (() => never) | null = null, lost = false) {
    const ended: unknown[][] = []
    const draw = () => fail?.()
    const gl = {
        canvas: { width: 0, height: 0 } as OffscreenCanvas,
        begin() {},
        rect: draw,
        ellipse: draw,
        path: draw,
        text: draw,
        end: (...args: unknown[]) => void ended.push(args),
        isLost: () => lost,
    } satisfies GlTarget
    return { gl, ended }
}

const colorArt = (gpuPreview = true) => {
    const color = (target: VectorTarget) => target.rect(0, 0, 10, 10, { fill: '#336699' })
    return lineArt({
        mode: 'color',
        tool: { ...tool, color, prepare: undefined, gpuPreview } as unknown as AnyTool,
        geometry: null,
    })
}

test('a color frame of a tool with gpuPreview goes to the WebGL2 target when one is given', () => {
    const { calls, canvas } = recordingCanvas()
    const { gl, ended } = fakeGl()
    expect(renderFrame(canvas, colorArt(), view, gl)).toBe(gl.canvas)
    expect([gl.canvas.width, gl.canvas.height]).toEqual([920, 1268])
    expect(ended).toEqual([[{ x: 100, y: 100, w: 720, h: 1068 }, [4, 0, 0, 4, 100, 100]]])
    expect(calls.some((c) => c.op === 'fillRect')).toBe(false)
})

test('a color frame falls back to Canvas 2D when the WebGL2 target cannot draw it or is lost', () => {
    const unsupported = fakeGl(() => {
        throw new GlMeshError('The WebGL2 preview does not draw text')
    })
    for (const { gl, ended } of [unsupported, fakeGl(null, true)]) {
        const { calls, canvas } = recordingCanvas()
        expect(renderFrame(canvas, colorArt(), view, gl)).toBe(canvas)
        // The whole frame on the 2D canvas; nothing of the WebGL2 frame is drawn.
        expect(calls.find((c) => c.op === 'fillRect')?.args).toEqual([0, 0, 10, 10])
        expect(ended).toEqual([])
    }
})

test('other errors of a color frame are not hidden by the fallback', () => {
    const { gl } = fakeGl(() => {
        throw new Error('Gradient stops are invalid.')
    })
    expect(() => renderFrame(recordingCanvas().canvas, colorArt(), view, gl)).toThrow('Gradient stops are invalid.')
})

test('line art does not use the WebGL2 target', () => {
    const { canvas } = recordingCanvas()
    const { gl, ended } = fakeGl()
    expect(renderFrame(canvas, lineArt(), view, gl)).toBe(canvas)
    expect(ended).toEqual([])
})

test('a color frame of a tool without gpuPreview draws with Canvas 2D even when the WebGL2 target exists', () => {
    const { calls, canvas } = recordingCanvas()
    const { gl, ended } = fakeGl()
    expect(renderFrame(canvas, colorArt(false), view, gl)).toBe(canvas)
    expect(calls.find((c) => c.op === 'fillRect')?.args).toEqual([0, 0, 10, 10])
    expect(ended).toEqual([])
})

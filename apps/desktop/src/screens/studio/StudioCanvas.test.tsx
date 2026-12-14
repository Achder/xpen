import { render, screen } from '@testing-library/react'
import { defaultParams, gridTool, type ParamValue } from '@xpen/tools'
import { packGeometry } from '@xpen/vector/packed'
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { RenderedFrame } from './frame-renderer'
import type { StudioFrame } from './frame'
import { SupersededError, type AnyTool } from './prepare-runner'
import { previewProbe, type PreviewFrame } from './preview-probe'
import type { FrameArt, FrameView } from './render-frame'
import { StudioCanvas } from './StudioCanvas'

const sheet = { preset: 'a4' as const, w: 210, h: 297 }
const frame: StudioFrame = { rect: { x: 15, y: 15, w: 180, h: 267 }, kind: 'sheet', note: null }
const tool = gridTool as AnyTool

/** A 2D context that records the calls the drawing makes. */
function recordingContext() {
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
    return { calls, ctx }
}

let rec: ReturnType<typeof recordingContext>
beforeEach(() => {
    rec = recordingContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        () => rec.ctx as unknown as CanvasRenderingContext2D
    )
    // viewBox [-10, -10, 230, 317] in a 460 × 634 box: 2 px per mm, mm 0 at (20, 20).
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 460, height: 634 } as DOMRect)
    vi.stubGlobal('devicePixelRatio', 3)
})
afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

test('without a render worker the canvas draws the frame itself at device pixel ratio (capped at 2)', () => {
    render(
        <StudioCanvas
            sheet={sheet}
            frame={frame}
            reachable={null}
            art={{
                mode: 'lineArt',
                tool,
                params: {},
                dataFrame: { w: 180, h: 267 },
                data: undefined,
                pens: [],
                paper: '#f7f5f0',
                geometry: packGeometry([{ pen: 1, points: [0, 0, 10, 0] }]),
            }}
            computing={false}
            renderer={null}
        />
    )
    const canvas = screen.getByLabelText<HTMLCanvasElement>('Artwork')
    expect([canvas.width, canvas.height]).toEqual([920, 1268])
    // Frame origin: (20 + 15 × 2) × 2 = 100 device px.
    expect(rec.calls.filter((c) => c.op === 'setTransform').at(-1)?.args).toEqual([4, 0, 0, 4, 100, 100])
    expect(rec.calls.filter((c) => c.op === 'lineTo')).toEqual([{ op: 'lineTo', args: [10, 0] }])
})

test('without a 2D context nothing is drawn and nothing throws', () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    render(
        <StudioCanvas
            sheet={sheet}
            frame={{ ...frame, note: 'Not calibrated — the frame is the sheet minus the margin.' }}
            reachable={[0, 0, 200, 0, 200, 280, 0, 280]}
            art={{
                mode: 'lineArt',
                tool,
                params: {},
                dataFrame: { w: 180, h: 267 },
                data: undefined,
                pens: [],
                paper: '#f7f5f0',
                geometry: packGeometry([{ pen: 1, points: [0, 0, 10, 0] }]),
            }}
            computing
        />
    )
    expect(screen.getByText('Computing…')).toBeInTheDocument()
    expect(screen.getByText('Not calibrated — the frame is the sheet minus the margin.')).toBeInTheDocument()
    expect(rec.calls).toEqual([])
})

test('a throwing color() shows a readable caption, cleared by the next successful draw', () => {
    const art = (color: () => void) => ({
        mode: 'color' as const,
        tool: { ...tool, color } as unknown as AnyTool,
        params: defaultParams(tool.params),
        dataFrame: { w: 180, h: 267 },
        data: { displacement: new Float32Array(0) },
        pens: [],
        paper: '#f7f5f0',
        geometry: packGeometry([]),
    })
    const failing = () => {
        throw new Error('Gradient stops are invalid.')
    }
    const { rerender } = render(
        <StudioCanvas sheet={sheet} frame={frame} reachable={null} art={art(failing)} computing={false} />
    )
    expect(screen.getByText('Drawing failed: Gradient stops are invalid.')).toBeInTheDocument()
    rerender(<StudioCanvas sheet={sheet} frame={frame} reachable={null} art={art(() => {})} computing={false} />)
    expect(screen.queryByText(/Drawing failed/)).toBeNull()
})

/** A render client whose frames arrive when the test says so. */
function fakeRenderer() {
    const jobs: {
        art: FrameArt
        view: FrameView
        resolve(f: RenderedFrame): void
        reject(e: unknown): void
    }[] = []
    return {
        jobs,
        render(art: FrameArt, view: FrameView) {
            return new Promise<RenderedFrame>((resolve, reject) => jobs.push({ art, view, resolve, reject }))
        },
        /** Answers job `i` with a bitmap; `n` is its sequence number (by default, later jobs have higher ones). */
        async answer(i: number, n = i + 1) {
            const bitmap = { width: 30, height: 20, close: vi.fn() } as unknown as ImageBitmap & { close: () => void }
            await act(async () => jobs[i].resolve({ seq: n, bitmap }))
            return bitmap
        },
    }
}

const lineArtGeometry = packGeometry([{ pen: 1, points: [0, 0, 10, 0] }])
const red = { color: '#ff0000', widthMm: 0.5 }
const lineArtOf = (params: Record<string, ParamValue>, over: Partial<FrameArt> = {}) => ({
    mode: 'lineArt' as const,
    tool,
    params,
    dataFrame: { w: 180, h: 267 },
    data: undefined,
    pens: [red],
    paper: '#f7f5f0',
    geometry: lineArtGeometry,
    ...over,
})

test('a frame from the render worker is presented at its size, closed, and reported to the probe', async () => {
    const frames: PreviewFrame[] = []
    previewProbe.onFrame = (f) => void frames.push(f)
    try {
        const renderer = fakeRenderer()
        const params = { a: 1 }
        render(
            <StudioCanvas
                sheet={sheet}
                frame={frame}
                reachable={null}
                art={lineArtOf(params)}
                computing
                renderer={renderer}
            />
        )
        expect(renderer.jobs).toHaveLength(1)
        expect(renderer.jobs[0].view).toEqual({ w: 920, h: 1268, scale: 4, offset: { x: 40, y: 40 } })
        expect(rec.calls.some((c) => c.op === 'lineTo')).toBe(false)
        const bitmap = await renderer.answer(0)
        const canvas = screen.getByLabelText<HTMLCanvasElement>('Artwork')
        expect([canvas.width, canvas.height]).toEqual([30, 20])
        expect(rec.calls.filter((c) => c.op === 'drawImage')).toEqual([{ op: 'drawImage', args: [bitmap, 0, 0] }])
        expect(bitmap.close).toHaveBeenCalled()
        expect(frames).toEqual([{ toolId: 'grid', mode: 'lineArt', params, computing: true, canvas, rastered: true }])
    } finally {
        previewProbe.onFrame = null
    }
})

test('a frame older than the one on screen is closed without being presented', async () => {
    const renderer = fakeRenderer()
    const props = { sheet, frame, reachable: null, computing: false, renderer }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 2 })} />)
    await renderer.answer(1, 2)
    const old = await renderer.answer(0, 1)
    expect(old.close).toHaveBeenCalled()
    expect(rec.calls.filter((c) => c.op === 'drawImage')).toHaveLength(1)
})

test('a frame that arrives after unmount is closed', async () => {
    const renderer = fakeRenderer()
    const { unmount } = render(
        <StudioCanvas
            sheet={sheet}
            frame={frame}
            reachable={null}
            art={lineArtOf({})}
            computing={false}
            renderer={renderer}
        />
    )
    unmount()
    const bitmap = await renderer.answer(0)
    expect(bitmap.close).toHaveBeenCalled()
    expect(rec.calls.some((c) => c.op === 'drawImage')).toBe(false)
})

test("the worker's draw error shows the caption until the next frame; a superseded request shows nothing", async () => {
    const renderer = fakeRenderer()
    const props = { sheet, frame, reachable: null, computing: false, renderer }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    await act(async () => renderer.jobs[0].reject(new Error('Gradient stops are invalid.')))
    expect(screen.getByText('Drawing failed: Gradient stops are invalid.')).toBeInTheDocument()
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 2 })} />)
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 3 })} />)
    await act(async () => renderer.jobs[1].reject(new SupersededError()))
    expect(screen.getByText('Drawing failed: Gradient stops are invalid.')).toBeInTheDocument()
    await renderer.answer(2)
    expect(screen.queryByText(/Drawing failed/)).toBeNull()
})

test('a params object with the same values asks for no new frame; a changed value does', () => {
    const renderer = fakeRenderer()
    const handles = [{ x: 1, y: 2, radius: 3 }]
    const props = { sheet, frame, reachable: null, computing: false, renderer }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({ a: 1, handles })} />)
    // A fresh object with equal values (a stale draw merges params into a new object on every change).
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 1, handles })} />)
    expect(renderer.jobs).toHaveLength(1)
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 2, handles })} />)
    expect(renderer.jobs).toHaveLength(2)
    // Non-primitive values compare by identity.
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 2, handles: [{ x: 1, y: 2, radius: 3 }] })} />)
    expect(renderer.jobs).toHaveLength(3)
})

test('after a failed frame the same inputs are asked for again', async () => {
    const renderer = fakeRenderer()
    const props = { sheet, frame, reachable: null, computing: false, renderer }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    await act(async () => renderer.jobs[0].reject(new Error('The render worker stopped: crashed')))
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    expect(renderer.jobs).toHaveLength(2)
})

test('without a render worker a params object with the same values does not draw again', () => {
    const props = { sheet, frame, reachable: null, computing: false, renderer: null }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    const draws = () => rec.calls.filter((c) => c.op === 'lineTo').length
    expect(draws()).toBe(1)
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    expect(draws()).toBe(1)
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 2 })} />)
    expect(draws()).toBe(2)
})

test('pens with the same values ask for no new frame; another pen or paper color does', () => {
    const renderer = fakeRenderer()
    const props = { sheet, frame, reachable: null, computing: false, renderer }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({ a: 1 })} />)
    // A new pens array with the same pens (the pen cache can hand out one after it writes).
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 1 }, { pens: [{ ...red }] })} />)
    expect(renderer.jobs).toHaveLength(1)
    rerender(<StudioCanvas {...props} art={lineArtOf({ a: 1 }, { pens: [{ ...red, widthMm: 0.4 }] })} />)
    expect(renderer.jobs).toHaveLength(2)
    expect(renderer.jobs[1].art.pens).toEqual([{ ...red, widthMm: 0.4 }])
    rerender(
        <StudioCanvas {...props} art={lineArtOf({ a: 1 }, { pens: [{ ...red, widthMm: 0.4 }], paper: '#eeddcc' })} />
    )
    expect(renderer.jobs).toHaveLength(3)
    expect(renderer.jobs[2].art.paper).toBe('#eeddcc')
})

test('the sheet is the paper color in line art, the UI paper in color mode', () => {
    const props = { sheet, frame, reachable: null, computing: false, renderer: null }
    const { rerender } = render(<StudioCanvas {...props} art={lineArtOf({}, { paper: '#eeddcc' })} />)
    const paper = () => screen.getByTestId('paper').querySelector('rect')!.getAttribute('fill')
    expect(paper()).toBe('#eeddcc')
    rerender(<StudioCanvas {...props} art={lineArtOf({}, { mode: 'color', paper: '#eeddcc' })} />)
    expect(paper()).toBe('var(--color-paper)')
})

test('the offset copies draw in their pens, multiplied over each other like ink, and the canvas over the artwork', () => {
    const copy = packGeometry([
        { pen: 2, points: [0, 0, 10, 0] },
        { pen: 1, points: [5, 5] },
    ])
    render(
        <StudioCanvas
            sheet={sheet}
            frame={frame}
            reachable={null}
            computing={false}
            renderer={null}
            art={lineArtOf({}, { pens: [{ color: '#00ff00', widthMm: 0.2 }, red] })}
            copy={copy}
        />
    )
    const canvas = screen.getByLabelText<HTMLCanvasElement>('Offset copy')
    expect(canvas.className).toContain('mix-blend-multiply')
    // The art draws first (pen 1 lines only); the copy after it.
    const sets = rec.calls.map((c) => (c.op.endsWith('=') ? `${c.op}${String(c.args[0])}` : c.op))
    const copyStart = sets.lastIndexOf('globalCompositeOperation=source-over')
    expect(sets.slice(copyStart)).toEqual(
        expect.arrayContaining(['strokeStyle=#ff0000', 'lineWidth=0.5', 'fillStyle=#00ff00'])
    )
    expect(sets.slice(copyStart)).not.toContain('fillStyle=#f7f5f0')
    // Several pens: a darker pen stays dark under a lighter one, as on paper.
    expect(sets.slice(copyStart)).toContain('globalCompositeOperation=multiply')
    expect(rec.calls.find((c) => c.op === 'ellipse')?.args.slice(0, 4)).toEqual([5, 5, 0.1, 0.1])
})

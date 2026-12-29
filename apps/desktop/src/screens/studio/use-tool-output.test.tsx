import { act, renderHook, waitFor } from '@testing-library/react'
import { clipToRect, preparePlot, type Matrix } from '@xpen/plot'
import { defaultParams, defineTool, gridTool, importTool, type ParamValue } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { packGeometry, unpackGeometry, type PackedGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import { expect, test, vi } from 'vitest'
import { fakeProfile } from '../../test/fake-client'
import { createPrepareRunner, type AnyTool } from './prepare-runner'
import { REFINE_DELAY_MS, useToolOutput } from './use-tool-output'

type Params = Record<string, ParamValue>
const frame: Rect = { x: 15, y: 20, w: 100, h: 80 }
const tiny = (over: Params = {}): Params => ({
    ...defaultParams(gridTool.params),
    xShapes: 2,
    yShapes: 3,
    octaves: 1,
    yStrokeWidth: 0.1,
    ...over,
})

/** Grid's packed line art for `params` in `size`, clipped to the frame; frame-local mm. */
function expectedGrid(params: Params, size: Size) {
    const data = gridTool.prepare!(params as never, { frame: size }) as Parameters<typeof gridTool.lineArt>[2]
    const local = clipToRect(gridTool.lineArt(params as never, { frame: size }, data), {
        x: 0,
        y: 0,
        w: size.w,
        h: size.h,
    }).geometry
    return packGeometry(local)
}

/** A runner whose prepares resolve only when the test says so; inline, so it returns no line art. */
function manualRunner() {
    const calls: { params: Params; resolve: (d: unknown) => void; reject: (e: unknown) => void }[] = []
    const inline = createPrepareRunner(null)
    return {
        calls,
        run(tool: AnyTool, params: Params, size: Size) {
            return new Promise<unknown>((resolve, reject) => calls.push({ params, resolve, reject })).then(() =>
                inline.run(tool, params, size)
            )
        },
    }
}

const NO_GEOMETRY = packGeometry([])
const NO_PARAMS: Params = {}

type Props = { tool: AnyTool; params: Params }

test('geometry is the packed frame-local tool output', async () => {
    const runner = createPrepareRunner(null)
    const params = tiny()
    const { result } = renderHook(() => useToolOutput(gridTool, params, frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.error).toBeNull()
    expect(result.current.geometry!.ends.length).toBeGreaterThan(0)
    expect(result.current.geometry).toEqual(expectedGrid(params, frame))
    expect(result.current.data).toHaveProperty('core-displace.displacement')
})

test('the last geometry stays while a newer prepare runs', async () => {
    const runner = manualRunner()
    const p1 = tiny()
    const p2 = tiny({ xShapes: 4 })
    const { result, rerender } = renderHook(({ tool, params }: Props) => useToolOutput(tool, params, frame, runner), {
        initialProps: { tool: gridTool, params: p1 },
    })
    expect(result.current.computing).toBe(true)
    expect(result.current.geometry).toEqual(NO_GEOMETRY)
    await act(async () => runner.calls[0].resolve(null))
    expect(result.current.computing).toBe(false)
    const g1 = expectedGrid(p1, frame)
    expect(result.current.geometry).toEqual(g1)

    rerender({ tool: gridTool, params: p2 })
    expect(runner.calls).toHaveLength(2)
    expect(result.current.computing).toBe(true)
    expect(result.current.geometry).toEqual(g1)

    await act(async () => runner.calls[1].resolve(null))
    expect(result.current.computing).toBe(false)
    expect(result.current.geometry).toEqual(expectedGrid(p2, frame))
})

test('during a drag a finished result newer than the shown one replaces it', async () => {
    const runner = manualRunner()
    const p0 = tiny()
    const p1 = tiny({ xShapes: 4 })
    const p2 = tiny({ xShapes: 5, gridAngle: 90 })
    const { result, rerender } = renderHook(({ tool, params }: Props) => useToolOutput(tool, params, frame, runner), {
        initialProps: { tool: gridTool, params: p0 },
    })
    await act(async () => runner.calls[0].resolve(null))
    rerender({ tool: gridTool, params: p1 })
    rerender({ tool: gridTool, params: p2 })
    expect(runner.calls).toHaveLength(3)

    // p1's data, drawn with p2's values for the params prepare does not read
    await act(async () => runner.calls[1].resolve(null))
    expect(result.current.geometry).toEqual(expectedGrid({ ...p2, xShapes: 4 }, frame))
    expect(result.current.dataParams).toEqual({ ...p2, xShapes: 4 })
    expect(result.current.computing).toBe(true)

    await act(async () => runner.calls[2].resolve(null))
    expect(result.current.geometry).toEqual(expectedGrid(p2, frame))
    expect(result.current.computing).toBe(false)
})

/** A tool whose prepare reads `n`, whose line art also reads `len`, and whose `hue` is for color mode only. */
const ticks = defineTool({
    id: 'ticks',
    name: 'Ticks',
    params: {
        n: { kind: 'number', label: 'N', min: 1, max: 10, step: 1, default: 2 },
        len: { kind: 'number', label: 'Length', min: 1, max: 10, step: 1, default: 5 },
        hue: { kind: 'color', label: 'Hue', only: 'color', default: '#000000' },
    },
    worker: true,
    prepareDeps: ['n'],
    prepare: (p) => ({ n: p.n }),
    lineArt: (p, _ctx, data) => Array.from({ length: data.n }, (_, i) => ({ pen: 1, points: [i, 0, i, p.len] })),
}) as unknown as AnyTool
const tickParams = (over: Params = {}): Params => ({ n: 2, len: 5, hue: '#000000', ...over })
const tickGeometry = (n: number, len: number) =>
    packGeometry(Array.from({ length: n }, (_, i) => ({ pen: 1, points: [i, 0, i, len] })))

/** Like the worker: answers each prepare with a stand-in geometry, so a test can tell it from the hook's own. */
function workerRunner() {
    const sent: PackedGeometry[] = []
    return {
        sent,
        run: async (_tool: AnyTool, params: Params) => {
            const geometry = packGeometry([{ pen: 2, points: [Number(params.n), 0, 0, 0] }])
            sent.push(geometry)
            return { data: { n: params.n }, coarse: false, geometry }
        },
    }
}

test("the worker's geometry is used after a prepare", async () => {
    const runner = workerRunner()
    const { result } = renderHook(() => useToolOutput(ticks, tickParams(), frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.geometry).toBe(runner.sent[0])
})

test('a color-only param change keeps the same geometry object', async () => {
    const runner = manualRunner()
    const { result, rerender } = renderHook(
        ({ params }: { params: Params }) => useToolOutput(ticks, params, frame, runner),
        { initialProps: { params: tickParams() } }
    )
    await act(async () => runner.calls[0].resolve(null))
    const g1 = result.current.geometry
    expect(g1).toEqual(tickGeometry(2, 5))
    rerender({ params: tickParams({ hue: '#ff0000' }) })
    expect(result.current.geometry).toBe(g1)
    expect(result.current.dataParams.hue).toBe('#ff0000')
})

test("a color-only param change keeps the worker's geometry", async () => {
    const runner = workerRunner()
    const { result, rerender } = renderHook(
        ({ params }: { params: Params }) => useToolOutput(ticks, params, frame, runner),
        { initialProps: { params: tickParams() } }
    )
    await waitFor(() => expect(result.current.computing).toBe(false))
    rerender({ params: tickParams({ hue: '#ff0000' }) })
    expect(result.current.geometry).toBe(runner.sent[0])
    expect(runner.sent).toHaveLength(1)
})

test('a line-art param change with valid data gives new geometry without a new prepare', async () => {
    const runner = workerRunner()
    const { result, rerender } = renderHook(
        ({ params }: { params: Params }) => useToolOutput(ticks, params, frame, runner),
        { initialProps: { params: tickParams() } }
    )
    await waitFor(() => expect(result.current.computing).toBe(false))
    rerender({ params: tickParams({ len: 7 }) })
    expect(runner.sent).toHaveLength(1)
    expect(result.current.computing).toBe(false)
    expect(result.current.geometry).toEqual(tickGeometry(2, 7))

    // Back to the params the worker drew: its geometry again.
    rerender({ params: tickParams() })
    expect(result.current.geometry).toBe(runner.sent[0])
})

test('a new frame size redraws the line art when the prepare does not use the frame', async () => {
    const runner = workerRunner()
    const sized: AnyTool = { ...ticks, lineArt: (_p, { frame: f }) => [{ pen: 1, points: [0, 0, f.w, f.h] }] }
    const { result, rerender } = renderHook(({ f }: { f: Rect }) => useToolOutput(sized, tickParams(), f, runner), {
        initialProps: { f: frame },
    })
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.geometry).toBe(runner.sent[0])
    rerender({ f: { ...frame, w: 60 } })
    expect(runner.sent).toHaveLength(1)
    expect(result.current.geometry).toEqual(packGeometry([{ pen: 1, points: [0, 0, 60, 80] }]))
})

test('a line-art error from the worker shows with the data kept', async () => {
    const runner = {
        run: async () => ({ data: { n: 2 }, coarse: false, lineArtError: 'No lines.' }),
    }
    const { result } = renderHook(() => useToolOutput(ticks, tickParams(), frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.error).toBe('No lines.')
    expect(result.current.data).toEqual({ n: 2 })
    expect(result.current.geometry).toEqual(NO_GEOMETRY)
})

test('a late result for an older key never replaces a newer one', async () => {
    const runner = manualRunner()
    const p1 = tiny()
    const p2 = tiny({ xShapes: 4 })
    const { result, rerender } = renderHook(({ tool, params }: Props) => useToolOutput(tool, params, frame, runner), {
        initialProps: { tool: gridTool, params: p1 },
    })
    rerender({ tool: gridTool, params: p2 })
    expect(runner.calls).toHaveLength(2)

    await act(async () => runner.calls[1].resolve(null))
    const g2 = expectedGrid(p2, frame)
    expect(result.current.geometry).toEqual(g2)
    expect(result.current.computing).toBe(false)

    await act(async () => runner.calls[0].resolve(null))
    expect(result.current.geometry).toEqual(g2)
    expect(result.current.computing).toBe(false)
})

test('thrown prepare errors become readable error text', async () => {
    const runner = manualRunner()
    const { result } = renderHook(() => useToolOutput(gridTool, tiny(), frame, runner))
    await act(async () => runner.calls[0].reject(new Error('The worker crashed.')))
    expect(result.current.error).toBe('The worker crashed.')
    expect(result.current.computing).toBe(false)
})

test('a tool without prepare runs line art directly with undefined data', () => {
    const runner = manualRunner()
    const dot: AnyTool = {
        id: 'dot',
        name: 'Dot',
        params: {},
        lineArt: (_p, _ctx, data) => [{ pen: 1, points: [data === undefined ? 1 : 0, 2] }],
    }
    const { result } = renderHook(() => useToolOutput(dot, {}, frame, runner))
    expect(runner.calls).toHaveLength(0)
    expect(result.current).toEqual({
        data: undefined,
        dataParams: {},
        dataFrame: { w: 100, h: 80 },
        geometry: packGeometry([{ pen: 1, points: [1, 2] }]),
        computing: false,
        error: null,
        messages: [],
        retry: expect.any(Function),
    })
})

test('importing an empty .svg gives a readable message, not an error', async () => {
    const runner = createPrepareRunner(null)
    const params = { ...defaultParams(importTool.params), file: { name: 'empty.svg', text: '' } }
    const { result } = renderHook(() => useToolOutput(importTool, params, frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.error).toBeNull()
    expect(result.current.geometry).toEqual(NO_GEOMETRY)
    expect(result.current.messages).toEqual([{ text: 'This file is not a readable SVG.', tone: 'error' }])
})

test('stale data comes with the params and frame size it was prepared with', async () => {
    const runner = manualRunner()
    const p1 = tiny()
    const { result, rerender } = renderHook(({ tool, params }: Props) => useToolOutput(tool, params, frame, runner), {
        initialProps: { tool: gridTool, params: p1 },
    })
    await act(async () => runner.calls[0].resolve(null))
    expect(result.current.dataParams).toEqual(p1)
    expect(result.current.dataFrame).toEqual({ w: 100, h: 80 })

    // A prepare dep (xShapes) and a non-dep (gridAngle) change; the new prepare is still running.
    const p2 = tiny({ xShapes: 4, gridAngle: 45 })
    rerender({ tool: gridTool, params: p2 })
    expect(result.current.computing).toBe(true)
    expect(result.current.dataParams).toEqual({ ...p2, xShapes: p1.xShapes })

    await act(async () => runner.calls[1].resolve(null))
    expect(result.current.dataParams).toEqual(p2)
})

test('stale data of a frame-dependent prepare keeps its frame size', async () => {
    const runner = manualRunner()
    const sized: AnyTool = {
        id: 'sized',
        name: 'Sized',
        params: {},
        prepareUsesFrame: true,
        prepare: (_p, { frame: f }) => f,
        lineArt: () => [],
    }
    const { result, rerender } = renderHook(({ f }: { f: Rect }) => useToolOutput(sized, {}, f, runner), {
        initialProps: { f: frame },
    })
    await act(async () => runner.calls[0].resolve(null))
    rerender({ f: { ...frame, w: 120 } })
    expect(result.current.computing).toBe(true)
    expect(result.current.dataFrame).toEqual({ w: 100, h: 80 })
    await act(async () => runner.calls[1].resolve(null))
    expect(result.current.dataFrame).toEqual({ w: 120, h: 80 })
})

/** True when every point of `geometry` lies inside `r` (boundary inclusive, float noise allowed). */
function inside(geometry: { points: number[] }[], r: Rect) {
    const eps = 1e-9
    return geometry.every((l) =>
        l.points.every((v, i) =>
            i % 2 === 0 ? v >= r.x - eps && v <= r.x + r.w + eps : v >= r.y - eps && v <= r.y + r.h + eps
        )
    )
}

const crossing: AnyTool = {
    id: 'crossing',
    name: 'Crossing',
    params: {},
    // From the frame's middle to 50 mm past its right edge.
    lineArt: (_p, { frame: f }) => [{ pen: 1, points: [f.w / 2, f.h / 2, f.w + 50, f.h / 2] }],
}

test('line art is clipped to the frame', () => {
    const { result } = renderHook(() => useToolOutput(crossing, {}, frame, manualRunner()))
    expect(result.current.geometry).toEqual(packGeometry([{ pen: 1, points: [50, 40, 100, 40] }]))
})

test('a tool that opts out of frame clipping is passed through unchanged', () => {
    const tool: AnyTool = { ...crossing, clipToFrame: false }
    const { result } = renderHook(() => useToolOutput(tool, {}, frame, manualRunner()))
    expect(result.current.geometry).toEqual(packGeometry([{ pen: 1, points: [50, 40, 150, 40] }]))
})

test('default Grid line art stays inside the frame and plots without a cut', async () => {
    const sheet = { w: 210, h: 297 }
    const marginMm = 10
    // Uncalibrated layout: the frame is the sheet minus the margin.
    const a4: Rect = { x: marginMm, y: marginMm, w: sheet.w - 2 * marginMm, h: sheet.h - 2 * marginMm }
    const runner = createPrepareRunner(null)
    const params = defaultParams(gridTool.params)
    const { result } = renderHook(() => useToolOutput(gridTool, params, a4, runner))
    // the default of 1 s is too short on a busy machine
    await waitFor(() => expect(result.current.computing).toBe(false), { timeout: 10_000 })
    // Plot unpacks with the frame origin.
    const geometry = unpackGeometry(result.current.geometry!, a4.x, a4.y)
    expect(geometry.length).toBeGreaterThan(0)
    expect(inside(geometry, a4)).toBe(true)
    const plan = preparePlot({
        geometry,
        sheet,
        marginMm,
        profile: fakeProfile(),
        calibration: [40, 0, 0, 40, 0, 0] as Matrix,
        limits: { xmin: 0, ymin: 0, xmax: 20000, ymax: 20000 },
    })
    expect(plan.clipped.sheetMm).toBeLessThan(0.05)
}, 15_000)

/** A runner that logs each request (draft or full) and answers at once with a marker as data. */
function draftRunner() {
    const log: string[] = []
    const answer = (kind: string, params: Params) => {
        log.push(`${kind}:${params.xShapes}`)
        return { kind, xShapes: params.xShapes }
    }
    return {
        log,
        run: async (_tool: AnyTool, params: Params) => ({ data: answer('full', params), coarse: false }),
        runDraft: async (_tool: AnyTool, params: Params) => ({ data: answer('draft', params), coarse: true }),
    }
}

test('a new key shows its draft first; the full result follows only once the key stays', async () => {
    vi.useFakeTimers()
    try {
        const runner = draftRunner()
        const { result, rerender } = renderHook(
            ({ params }: { params: Params }) => useToolOutput(gridTool, params, frame, runner),
            { initialProps: { params: tiny({ xShapes: 2 }) } }
        )
        await act(async () => {})
        expect(result.current.data).toEqual({ kind: 'draft', xShapes: 2 })
        expect(result.current.computing).toBe(true)

        // a drag: the key moves on before the delay, so only drafts run
        await act(async () => vi.advanceTimersByTime(REFINE_DELAY_MS - 50))
        rerender({ params: tiny({ xShapes: 3 }) })
        await act(async () => {})
        await act(async () => vi.advanceTimersByTime(REFINE_DELAY_MS - 50))
        expect(runner.log).toEqual(['draft:2', 'draft:3'])

        await act(async () => vi.advanceTimersByTime(100))
        expect(runner.log).toEqual(['draft:2', 'draft:3', 'full:3'])
        expect(result.current.data).toEqual({ kind: 'full', xShapes: 3 })
        expect(result.current.computing).toBe(false)

        // back to the first key: its draft is cached, so only the full prepare runs, after the delay
        rerender({ params: tiny({ xShapes: 2 }) })
        expect(result.current.data).toEqual({ kind: 'draft', xShapes: 2 })
        await act(async () => vi.advanceTimersByTime(REFINE_DELAY_MS))
        expect(runner.log.at(-1)).toBe('full:2')
    } finally {
        vi.useRealTimers()
    }
})

test('a full result for an older key that arrives after the draft of a newer key never replaces it', async () => {
    vi.useFakeTimers()
    try {
        // Draft and full prepares run in separate workers, so they can finish in any order.
        const pending = new Map<string, () => void>()
        const answer = (kind: string, params: Params) =>
            new Promise<unknown>((resolve) =>
                pending.set(`${kind}:${params.xShapes}`, () => resolve({ kind, xShapes: params.xShapes }))
            )
        const runner = {
            run: async (_tool: AnyTool, params: Params) => ({ data: await answer('full', params), coarse: false }),
            runDraft: async (_tool: AnyTool, params: Params) => ({ data: await answer('draft', params), coarse: true }),
        }
        const { result, rerender } = renderHook(
            ({ params }: { params: Params }) => useToolOutput(gridTool, params, frame, runner),
            { initialProps: { params: tiny({ xShapes: 2 }) } }
        )
        await act(async () => pending.get('draft:2')!())
        await act(async () => vi.advanceTimersByTime(REFINE_DELAY_MS))
        expect([...pending.keys()]).toEqual(['draft:2', 'full:2'])

        // A drag: key 3's draft is shown; key 4's draft is still running when key 2's full result comes in.
        rerender({ params: tiny({ xShapes: 3 }) })
        await act(async () => pending.get('draft:3')!())
        expect(result.current.data).toEqual({ kind: 'draft', xShapes: 3 })
        rerender({ params: tiny({ xShapes: 4 }) })
        await act(async () => pending.get('full:2')!())
        expect(result.current.data).toEqual({ kind: 'draft', xShapes: 3 })
        expect(result.current.computing).toBe(true)

        // The late full result is kept for its key.
        rerender({ params: tiny({ xShapes: 2 }) })
        expect(result.current.data).toEqual({ kind: 'full', xShapes: 2 })
        expect(result.current.computing).toBe(false)
    } finally {
        vi.useRealTimers()
    }
})

test('a draft that is not coarse is the final result: no second prepare', async () => {
    const log: string[] = []
    const runner = {
        run: async () => (log.push('full'), { data: 'full', coarse: false }),
        runDraft: async () => (log.push('draft'), { data: 'exact', coarse: false }),
    }
    const { result } = renderHook(() => useToolOutput(gridTool, tiny(), frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    await new Promise((r) => setTimeout(r, REFINE_DELAY_MS + 50))
    expect(result.current.data).toBe('exact')
    expect(log).toEqual(['draft'])
})

test('a coarse draft has no geometry: the render worker makes its line art', async () => {
    vi.useFakeTimers()
    try {
        const runner = {
            run: async () => ({ data: { n: 3 }, coarse: false, geometry: tickGeometry(3, 5) }),
            runDraft: async () => ({ data: { n: 2 }, coarse: true }),
        }
        const { result } = renderHook(() => useToolOutput(ticks, tickParams({ n: 3 }), frame, runner))
        await act(async () => {})
        expect(result.current.data).toEqual({ n: 2 })
        expect(result.current.computing).toBe(true)
        expect(result.current.geometry).toBeNull()
        expect(result.current.error).toBeNull()

        await act(async () => vi.advanceTimersByTime(REFINE_DELAY_MS))
        expect(result.current.computing).toBe(false)
        expect(result.current.geometry).toEqual(tickGeometry(3, 5))
    } finally {
        vi.useRealTimers()
    }
})

test("a draft that is not coarse comes with the worker's geometry", async () => {
    const geometry = tickGeometry(2, 5)
    const runner = {
        run: async () => ({ data: 'full', coarse: false }),
        runDraft: async () => ({ data: { n: 2 }, coarse: false, geometry }),
    }
    const { result } = renderHook(() => useToolOutput(ticks, tickParams(), frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.geometry).toBe(geometry)
})

test('stale coarse draft data has no geometry either, even after a line-art param change', async () => {
    const pending: (() => void)[] = []
    const runner = {
        run: () => new Promise<never>(() => {}),
        runDraft: async (_tool: AnyTool, params: Params) => {
            if (params.n === 3) await new Promise<void>((resolve) => pending.push(resolve))
            return { data: { n: params.n }, coarse: true }
        },
    }
    const { result, rerender } = renderHook(
        ({ params }: { params: Params }) => useToolOutput(ticks, params, frame, runner),
        { initialProps: { params: tickParams() } }
    )
    await act(async () => {})
    rerender({ params: tickParams({ n: 3, len: 7 }) })
    expect(result.current.data).toEqual({ n: 2 })
    expect(result.current.geometry).toBeNull()
})

test('the shown results of at most 16 tools are kept; the oldest goes first', async () => {
    const tools = Array.from(
        { length: 17 },
        (_, i) =>
            defineTool({
                id: `t${i}`,
                name: `T${i}`,
                params: { n: { kind: 'number', label: 'N', min: 1, max: 99, step: 1, default: 1 } },
                prepare: (p) => ({ n: p.n }),
                lineArt: () => [],
            }) as unknown as AnyTool
    )
    const runner = createPrepareRunner(null)
    const { result, rerender } = renderHook(({ tool, params }: Props) => useToolOutput(tool, params, frame, runner), {
        initialProps: { tool: tools[0], params: { n: 1 } as Params },
    })
    await waitFor(() => expect(result.current.computing).toBe(false))
    for (const tool of tools.slice(1)) {
        rerender({ tool, params: { n: 1 } })
        await waitFor(() => expect(result.current.computing).toBe(false))
    }

    // A new key of the 17th tool still shows its last result; the first tool's was dropped.
    rerender({ tool: tools[16], params: { n: 2 } })
    expect(result.current.data).toEqual({ n: 1 })
    rerender({ tool: tools[0], params: { n: 2 } })
    expect(result.current.data).toBeUndefined()
    expect(result.current.computing).toBe(true)
})

/** A tool whose message says how the load behind `data` went. */
const loading = defineTool({
    id: 'loading',
    name: 'Loading',
    params: {},
    prepare: () => null,
    lineArt: () => [],
    messages: (_p, data) => [data === 'ok' ? 'Credit' : { text: 'Network error: offline', tone: 'error', retry: true }],
})

test('retry prepares the same params again and replaces the error result', async () => {
    const answers = ['error', 'ok']
    let runs = 0
    const runner = { run: async () => ({ data: answers[runs++], coarse: false }) }
    const { result } = renderHook(() => useToolOutput(loading, NO_PARAMS, frame, runner))
    await waitFor(() => expect(result.current.computing).toBe(false))
    expect(result.current.messages).toEqual([{ text: 'Network error: offline', tone: 'error', retry: true }])

    await act(async () => result.current.retry())
    expect(runs).toBe(2)
    expect(result.current.messages).toEqual(['Credit'])
    expect(result.current.computing).toBe(false)
})

test('retry also asks again for a key whose prepare failed', async () => {
    let runs = 0
    const runner = {
        run: async () => {
            if (runs++ === 0) throw new Error('worker lost')
            return { data: 'ok', coarse: false }
        },
    }
    const { result } = renderHook(() => useToolOutput(loading, NO_PARAMS, frame, runner))
    await waitFor(() => expect(result.current.error).toBe('worker lost'))

    await act(async () => result.current.retry())
    expect(result.current.error).toBeNull()
    expect(result.current.messages).toEqual(['Credit'])
})

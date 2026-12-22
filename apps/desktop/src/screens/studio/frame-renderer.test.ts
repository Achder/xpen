import { defaultParams, gridTool } from '@xpen/tools'
import { packGeometry } from '@xpen/vector/packed'
import { expect, test, vi } from 'vitest'
import { createFrameRenderer, type RenderRequest } from './frame-renderer'
import { SupersededError, type AnyTool, type WorkerLike } from './prepare-runner'
import type { FrameArt, FrameView } from './render-frame'

/** Holds posted messages until the test answers them. */
class FakeWorker implements WorkerLike {
    renders: RenderRequest[] = []
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: ((e: { message?: string }) => void) | null = null
    onmessageerror: ((e: unknown) => void) | null = null
    terminated = false
    postMessage(m: unknown) {
        this.renders.push(m as RenderRequest)
    }
    terminate() {
        this.terminated = true
    }
    /** Answers the newest render request (or the one with `seq`) with a frame; returns the bitmap. */
    frame(seq = this.renders.at(-1)!.seq) {
        const bitmap = { width: 4, height: 3, close: vi.fn() }
        this.onmessage?.({ data: { type: 'frame', seq, bitmap } })
        return bitmap
    }
    reply(data: unknown) {
        this.onmessage?.({ data })
    }
}

function setup() {
    const workers: FakeWorker[] = []
    const renderer = createFrameRenderer(() => {
        const w = new FakeWorker()
        workers.push(w)
        return w
    })
    return { renderer, workers }
}

const tool = gridTool as AnyTool
const view: FrameView = { w: 400, h: 300, scale: 2, offset: { x: 10, y: 20 } }
const params = defaultParams(gridTool.params)
const geometry = packGeometry([{ pen: 1, points: [0, 0, 10, 10] }])
const data = { displacement: new Float32Array(4) }
const pens = [{ color: '#ff0000', widthMm: 0.5 }]

function art(over: Partial<FrameArt> = {}): FrameArt {
    return {
        mode: 'lineArt',
        tool,
        params,
        frame: { x: 15, y: 15, w: 180, h: 267 },
        dataFrame: { w: 180, h: 267 },
        data,
        pens,
        paper: '#f7f5f0',
        geometry,
        ...over,
    }
}

test('one request in flight; the newest waiting request wins', async () => {
    const { renderer, workers } = setup()
    const a = renderer.render(art(), view)
    const b = renderer.render(art(), { ...view, w: 401 })
    const c = renderer.render(art(), { ...view, w: 402 })
    await expect(b).rejects.toBeInstanceOf(SupersededError)
    expect(workers[0].renders.map((r) => r.view.w)).toEqual([400])

    const bitmapA = workers[0].frame()
    await expect(a).resolves.toEqual({ seq: workers[0].renders[0].seq, bitmap: bitmapA })
    expect(workers[0].renders.map((r) => r.view.w)).toEqual([400, 402])
    const bitmapC = workers[0].frame()
    await expect(c).resolves.toEqual({ seq: workers[0].renders[1].seq, bitmap: bitmapC })
})

test('line art with geometry sends the geometry once and no data; color sends the data once', async () => {
    const { renderer, workers } = setup()
    const first = renderer.render(art(), view)
    workers[0].frame()
    await first
    const second = renderer.render(art(), view)
    workers[0].frame()
    await second
    const [r1, r2] = workers[0].renders
    expect(r1.geometry).toEqual(geometry)
    expect(r1.geometryId).toBe(r2.geometryId)
    expect(r2.geometry).toBeUndefined()
    expect([r1.dataId, r1.data, r2.data]).toEqual([null, undefined, undefined])

    const third = renderer.render(art({ mode: 'color' }), view)
    workers[0].frame()
    await third
    const fourth = renderer.render(art({ mode: 'color' }), view)
    const [, , r3, r4] = workers[0].renders
    expect(r3.data).toEqual(data)
    expect([r3.geometryId, r3.geometry]).toEqual([null, undefined])
    expect(r3.params).toEqual(params)
    expect(r4.dataId).toBe(r3.dataId)
    expect(r4.data).toBeUndefined()
    workers[0].frame()
    await fourth
})

test('every frame carries the structure of the tool', async () => {
    const { renderer, workers } = setup()
    const first = renderer.render(art(), view)
    expect(workers[0].renders[0].structure).toEqual(gridTool.structure)
    workers[0].frame()
    await first
})

test('every frame carries the pens and the paper color', async () => {
    const { renderer, workers } = setup()
    const first = renderer.render(art(), view)
    workers[0].frame()
    await first
    const second = renderer.render(art({ geometry: null, paper: '#eeddcc' }), view)
    workers[0].frame()
    await second
    expect(workers[0].renders.map((r) => [r.pens, r.paper])).toEqual([
        [pens, '#f7f5f0'],
        [pens, '#eeddcc'],
    ])
})

test('a coarse draft in line art mode sends its data (no geometry) for the worker to make line art', async () => {
    const { renderer, workers } = setup()
    const p = renderer.render(art({ geometry: null }), view)
    const [r] = workers[0].renders
    expect(r.data).toEqual(data)
    expect(r.dataId).not.toBeNull()
    expect(r.geometryId).toBeNull()
    expect(r.params).toEqual(params)
    workers[0].frame()
    await p
})

test('a miss reply sends the request again with its payloads', async () => {
    const { renderer, workers } = setup()
    const first = renderer.render(art({ mode: 'color' }), view)
    workers[0].frame()
    await first
    const second = renderer.render(art({ mode: 'color' }), view)
    const r2 = workers[0].renders[1]
    expect(r2.data).toBeUndefined()
    workers[0].reply({ type: 'miss', seq: r2.seq })
    const r3 = workers[0].renders[2]
    expect(r3.seq).toBe(r2.seq)
    expect(r3.dataId).toBe(r2.dataId)
    expect(r3.data).toEqual(data)
    const bitmap = workers[0].frame()
    await expect(second).resolves.toEqual({ seq: r2.seq, bitmap })
})

test('a draw error rejects with its message and the queue moves on', async () => {
    const { renderer, workers } = setup()
    const a = renderer.render(art(), view)
    const b = renderer.render(art(), { ...view, w: 401 })
    workers[0].reply({ type: 'error', seq: workers[0].renders[0].seq, error: 'Gradient stops are invalid.' })
    await expect(a).rejects.toThrow('Gradient stops are invalid.')
    expect(workers[0].renders).toHaveLength(2)
    workers[0].frame()
    await b
})

test('a restarted worker gets every payload again', async () => {
    const { renderer, workers } = setup()
    const first = renderer.render(art(), view)
    workers[0].frame()
    await first

    const crashed = renderer.render(art(), view)
    expect(workers[0].renders[1].geometry).toBeUndefined()
    workers[0].onerror?.({ message: 'Uncaught RangeError: Out of memory' })
    await expect(crashed).rejects.toThrow('Out of memory')
    await expect(crashed).rejects.not.toBeInstanceOf(SupersededError)
    expect(workers[0].terminated).toBe(true)

    const next = renderer.render(art(), view)
    expect(workers).toHaveLength(2)
    expect(workers[1].renders[0].geometry).toEqual(geometry)
    workers[1].frame()
    await next
})

test('an older frame that arrives after a newer one is dropped and its bitmap closed', async () => {
    const { renderer, workers } = setup()
    const a = renderer.render(art(), view)
    const seqA = workers[0].renders[0].seq
    workers[0].frame()
    await a
    const b = renderer.render(art(), view)
    workers[0].frame()
    await b
    const late = workers[0].frame(seqA)
    expect(late.close).toHaveBeenCalled()
})

test('a frame from a stopped worker is closed and does not settle the new request', async () => {
    const { renderer, workers } = setup()
    const a = renderer.render(art(), view)
    const seqA = workers[0].renders[0].seq
    workers[0].onerror?.({})
    await expect(a).rejects.toThrow()
    const b = renderer.render(art(), view)
    const late = workers[0].frame(seqA)
    expect(late.close).toHaveBeenCalled()
    const bitmap = workers[1].frame()
    await expect(b).resolves.toEqual({ seq: workers[1].renders[0].seq, bitmap })
})

test('a worker that cannot start rejects the request and the next request tries again', async () => {
    let fail = true
    const workers: FakeWorker[] = []
    const renderer = createFrameRenderer(() => {
        if (fail) throw new Error('module script failed')
        const w = new FakeWorker()
        workers.push(w)
        return w
    })
    await expect(renderer.render(art(), view)).rejects.toThrow('module script failed')
    fail = false
    const p = renderer.render(art(), view)
    workers[0].frame()
    await p
})

test('color mode for a tool without color sends neither data nor params (an import holds a whole file)', () => {
    const { renderer, workers } = setup()
    const noColor = { ...tool, color: undefined } as unknown as AnyTool
    void renderer.render(art({ mode: 'color', tool: noColor }), view)
    const [r] = workers[0].renders
    expect([r.dataId, r.data, r.geometryId, r.geometry]).toEqual([null, undefined, null, undefined])
    expect(r.params).toEqual({})
})

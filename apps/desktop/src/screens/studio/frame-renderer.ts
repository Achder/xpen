import type { GraphStructure, Mode, ParamValue } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import type { PenStyle } from '@xpen/vector/line-art-svg'
import type { PackedGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import { errorMessage } from '../../lib/errors'
import { SupersededError, type WorkerLike } from './prepare-runner'
import type { FrameArt, FrameView } from './render-frame'

/** Payloads the render worker keeps by id (least recently used out); the client mirrors it to skip resending. */
export const RENDER_CACHE_SIZE = 6

/**
 * Main -> render worker: draw one frame. `dataId` / `geometryId` name payloads by id; `data` / `geometry` carry them
 * when the worker may not have them. Line art with geometry needs neither data nor params; a coarse draft (line art
 * without geometry) and color need both (a tool without color: neither). A non-object data value has no id and always
 * comes along.
 */
export interface RenderRequest {
    type: 'render'
    seq: number
    /** The graph of the tool to draw with; the worker answers an error without it. */
    structure?: GraphStructure
    mode: Mode
    params: Record<string, ParamValue>
    frame: Rect
    dataFrame: Size
    view: FrameView
    dataId: number | null
    data?: unknown
    geometryId: number | null
    geometry?: PackedGeometry
    /** What line art draws in and on (a few plain values: sent with every frame). */
    pens: readonly PenStyle[]
    paper: string
}
/** Render worker -> main: the frame (bitmap transferred), why drawing failed, or an id it does not have. */
export type RenderResponse =
    | { type: 'frame'; seq: number; bitmap: ImageBitmap }
    | { type: 'error'; seq: number; error: string }
    | { type: 'miss'; seq: number }

/** A presented-to-be frame: newer frames have a higher `seq`. */
export interface RenderedFrame {
    seq: number
    bitmap: ImageBitmap
}

interface Job {
    seq: number
    art: FrameArt
    view: FrameView
    /** Posted with every payload (after a miss): another miss is a bug, not a cache gap. */
    full: boolean
    resolve(frame: RenderedFrame): void
    reject(e: unknown): void
}

export type FrameRenderer = ReturnType<typeof createFrameRenderer>

/** Marks `id` as the most recently used in `ids`, dropping the oldest beyond the worker's cache size. */
function touch(ids: Set<number>, id: number) {
    ids.delete(id)
    ids.add(id)
    if (ids.size > RENDER_CACHE_SIZE) ids.delete(ids.values().next().value!)
}

/**
 * The main-thread client of the render worker: it asks the worker to draw a frame (`render`) and resolves with the
 * bitmap. One request is in flight; while it is, only the newest waiting request is kept (the replaced one rejects
 * with `SupersededError`). Payloads (prepared data, packed geometry) are copied to the worker once per worker
 * instance and named by id after that. A worker that fails to load or crashes rejects the request in flight and is
 * started again, with every payload, on the next request.
 */
export function createFrameRenderer(createWorker: () => WorkerLike) {
    let worker: WorkerLike | null = null
    // Ids the current worker has (mirrors its LRU cache).
    const sent = new Set<number>()
    let inFlight: Job | null = null
    let waiting: Job | null = null
    let nextSeq = 1
    const ids = new WeakMap<object, number>()
    let nextId = 1

    const idOf = (value: object) => {
        let id = ids.get(value)
        if (id === undefined) ids.set(value, (id = nextId++))
        return id
    }

    function request(job: Job): RenderRequest {
        const { art, view } = job
        const geometry = art.mode === 'lineArt' ? art.geometry : null
        // What the worker draws from: line art with geometry needs only that; a coarse draft and color need the data
        // and params (in color mode, a tool without color draws nothing). An import's params hold the whole file.
        const readsData = art.mode === 'lineArt' ? !geometry : art.tool.color !== undefined
        const dataObject = readsData && typeof art.data === 'object' && art.data !== null
        const dataId = dataObject ? idOf(art.data as object) : null
        const geometryId = geometry ? idOf(geometry) : null
        const req: RenderRequest = {
            type: 'render',
            seq: job.seq,
            structure: art.tool.structure,
            mode: art.mode,
            params: readsData ? art.params : {},
            frame: art.frame,
            dataFrame: art.dataFrame,
            view,
            dataId,
            geometryId,
            pens: art.pens,
            paper: art.paper,
        }
        if (readsData && (dataId === null || job.full || !sent.has(dataId))) req.data = art.data
        if (geometry && geometryId !== null && (job.full || !sent.has(geometryId))) req.geometry = geometry
        return req
    }

    /** Rejects the request in flight (if any) and moves the queue on. */
    function failInFlight(error: Error) {
        const done = inFlight
        inFlight = null
        done?.reject(error)
        pump()
    }

    function stopWorker() {
        worker?.terminate()
        worker = null
        sent.clear()
    }

    function onWorkerStopped(reason: string) {
        stopWorker()
        failInFlight(new Error(`The render worker stopped: ${reason}`))
    }

    function onMessage(res: RenderResponse) {
        const job = inFlight
        if (!job || res.seq !== job.seq) {
            // Not the frame in flight (older, or from a stopped worker): never shown.
            if (res.type === 'frame') res.bitmap.close()
            return
        }
        if (res.type === 'miss') {
            if (job.full) return failInFlight(new Error('The render worker lost a frame it was sent.'))
            job.full = true
            post(job)
            return
        }
        inFlight = null
        if (res.type === 'frame') job.resolve({ seq: job.seq, bitmap: res.bitmap })
        else job.reject(new Error(res.error))
        pump()
    }

    function startWorker(): WorkerLike {
        const w = createWorker()
        // Only the current worker counts: a stopped one never delivers a frame.
        w.onmessage = (e) => {
            const res = e.data as RenderResponse
            if (worker === w) onMessage(res)
            else if (res.type === 'frame') res.bitmap.close()
        }
        w.onerror = (e) => {
            if (worker === w) onWorkerStopped(e?.message || 'it failed to load or crashed.')
        }
        w.onmessageerror = () => {
            if (worker === w) onWorkerStopped('a frame could not be read.')
        }
        worker = w
        return w
    }

    function post(job: Job) {
        let w: WorkerLike
        try {
            w = worker ?? startWorker()
        } catch (e) {
            stopWorker()
            failInFlight(new Error(`The render worker could not start: ${errorMessage(e)}`))
            return
        }
        try {
            const req = request(job)
            w.postMessage(req)
            // The worker has the payloads only once the post succeeded.
            for (const id of [req.dataId, req.geometryId]) if (id !== null) touch(sent, id)
        } catch (e) {
            failInFlight(new Error(`The render worker could not take the frame: ${errorMessage(e)}`))
        }
    }

    function pump() {
        if (inFlight || !waiting) return
        inFlight = waiting
        waiting = null
        post(inFlight)
    }

    return {
        /** Draws `art` at `view` in the worker; resolves with the bitmap (the caller closes it). */
        render(art: FrameArt, view: FrameView): Promise<RenderedFrame> {
            return new Promise((resolve, reject) => {
                waiting?.reject(new SupersededError())
                waiting = { seq: nextSeq++, art, view, full: false, resolve, reject }
                pump()
            })
        },
    }
}

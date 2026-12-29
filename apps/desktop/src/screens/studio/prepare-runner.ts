import { draftPrepare, prepareKey, type GraphStructure, type ParamValue, type tools } from '@xpen/tools'
import type { PackedGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import { errorMessage } from '../../lib/errors'

export interface WorkerLike {
    postMessage(m: unknown): void
    onmessage: ((e: { data: unknown }) => void) | null
    /** The worker failed to load or threw outside a request. */
    onerror: ((e: { message?: string }) => void) | null
    /** A message from the worker could not be deserialized. */
    onmessageerror: ((e: unknown) => void) | null
    terminate(): void
}

/** A request replaced by a newer one (or dropped by `dispose`); callers drop it quietly. */
export class SupersededError extends Error {
    name = 'SupersededError'
    constructor() {
        super('A newer request replaced this one.')
    }
}

export interface PrepareRequest {
    id: number
    /** The graph of the tool: the worker builds the tool from it. */
    structure: GraphStructure
    params: Record<string, ParamValue>
    frame: Size
    /** Run a fast, coarser prepare (see `draftPrepare`). */
    draft?: boolean
}
/**
 * A worker's answer: the prepared data and its line art (`lineArtGeometry`), or why line art failed. A coarse draft
 * comes without line art: the render worker makes it where it draws.
 */
export type PrepareResponse =
    | { id: number; ok: true; data: unknown; coarse?: boolean; geometry?: PackedGeometry; lineArtError?: string }
    | { id: number; ok: false; error: string }

/** A prepare result; `coarse` = a draft that differs from the full-quality result. */
export interface Prepared {
    data: unknown
    coarse: boolean
    /**
     * From a worker: the line art of `data` for the request's params and frame size (frame-local mm), or
     * `lineArtError` when it threw. Absent for inline prepares and coarse drafts.
     */
    geometry?: PackedGeometry
    lineArtError?: string
}

/** Any tool from the registry, whatever its param schema and data. */
export type AnyTool = (typeof tools)[number]

interface Pending {
    request: PrepareRequest
    /** The request's `prepareKey`: requests with the same key give the same result. */
    key: string
    /** A warm-up run of the refine worker: nobody waits for it; only a request for another structure stops it. */
    warmUp?: true
    /** Drafts: warms up the refine worker; called when the answer is coarse, so that a full prepare will follow. */
    warm?(): void
    resolve(result: Prepared): void
    reject(e: unknown): void
}

/** A worker with its own in-flight request and newest-wins waiting slot. */
interface Lane {
    worker: WorkerLike | null
    inFlight: Pending | null
    waiting: Pending | null
    /** Tool ids this worker has been warmed up with (refine lane); cleared when the worker stops. */
    warmed: Set<string>
}

export type PrepareRunner = ReturnType<typeof createPrepareRunner>

/**
 * Runs `tool.prepare`. Worker tools run in two workers by role: drafts (`runDraft`) in the interactive lane, full
 * prepares (`run`) in the refine lane, so a draft never waits behind a slow full prepare. Each lane runs one request
 * at a time; while a request is in flight only the newest waiting request is kept (newest request wins). A full
 * prepare for other inputs than the one in flight does not wait: the refine worker is stopped and a new one starts.
 * The same holds for a draft of another graph structure than the draft in flight, in the interactive lane.
 * Each worker has its own JIT, so after the first coarse draft of a tool the same draft also runs, unseen, in an idle
 * refine worker: the full prepare that follows the drag then runs warm code. A draft that is not coarse is the final
 * result, so it starts no warm-up. A full prepare of the same structure waits for the warm-up; a request for another
 * structure, in either lane, stops it. A worker also runs the line-art step for a result that is not coarse and
 * returns its geometry.
 * Other tools, or all tools when `createWorker` is null, run inline (prepare only).
 */
export function createPrepareRunner(createWorker: (() => WorkerLike) | null) {
    const interactive: Lane = { worker: null, inFlight: null, waiting: null, warmed: new Set() }
    const refine: Lane = { worker: null, inFlight: null, waiting: null, warmed: new Set() }
    // Shared by both lanes, so a message can only ever match its own request.
    let nextId = 1

    function onMessage(lane: Lane, e: { data: unknown }) {
        const res = e.data as PrepareResponse
        if (!lane.inFlight || res.id !== lane.inFlight.request.id) return
        const done = lane.inFlight
        lane.inFlight = null
        if (res.ok) {
            // Before the caller gets the draft, so the warm-up is posted before the full request that follows.
            if (res.coarse) done.warm?.()
            done.resolve({
                data: res.data,
                coarse: res.coarse === true,
                geometry: res.geometry,
                lineArtError: res.lineArtError,
            })
        } else done.reject(new Error(res.error))
        pump(lane)
    }

    /** Rejects the lane's in-flight request (if any) and moves its queue on. */
    function failInFlight(lane: Lane, error: Error) {
        const done = lane.inFlight
        lane.inFlight = null
        done?.reject(error)
        pump(lane)
    }

    /** Ends the lane's worker; the next request starts a fresh one. */
    function stopWorker(lane: Lane) {
        lane.worker?.terminate()
        lane.worker = null
        lane.warmed.clear()
    }

    /** The lane's worker is gone: drop it and fail what it was running. */
    function onWorkerStopped(lane: Lane, reason: string) {
        stopWorker(lane)
        failInFlight(lane, new Error(`The preview worker stopped: ${reason}`))
    }

    function startWorker(lane: Lane, create: () => WorkerLike): WorkerLike {
        const w = create()
        // Only the lane's current worker counts: a stopped one never delivers a result.
        w.onmessage = (e) => {
            if (lane.worker === w) onMessage(lane, e)
        }
        w.onerror = (e) => {
            if (lane.worker === w) onWorkerStopped(lane, e?.message || 'it failed to load or crashed.')
        }
        w.onmessageerror = () => {
            if (lane.worker === w) onWorkerStopped(lane, 'a result could not be read.')
        }
        return w
    }

    function pump(lane: Lane) {
        if (lane.inFlight || !lane.waiting || !createWorker) return
        const next = lane.waiting
        lane.inFlight = next
        lane.waiting = null
        let worker: WorkerLike
        try {
            worker = lane.worker ??= startWorker(lane, createWorker)
        } catch (e) {
            failInFlight(lane, new Error(`The preview worker could not start: ${errorMessage(e)}`))
            return
        }
        try {
            worker.postMessage(next.request)
        } catch (e) {
            failInFlight(lane, new Error(`The preview worker could not take the request: ${errorMessage(e)}`))
        }
    }

    /** Stops the lane's in-flight request, which a newer one made stale. */
    function supersedeInFlight(lane: Lane) {
        const stale = lane.inFlight
        lane.inFlight = null
        stopWorker(lane)
        stale?.reject(new SupersededError())
    }

    /** Runs a tool's draft, unseen, in the refine worker, once per tool and worker. */
    function warmUp(toolId: string, key: string, draft: Omit<PrepareRequest, 'id'>) {
        // Only an idle refine worker is warmed: one that is busy cannot be. So after a stale full prepare was stopped,
        // the new refine worker runs its full prepare cold.
        if (refine.warmed.has(toolId) || refine.inFlight || refine.waiting) return
        refine.waiting = {
            request: { id: nextId++, ...draft },
            key,
            warmUp: true,
            // Its result and any failure are dropped.
            resolve: () => {},
            reject: () => {},
        }
        pump(refine)
        if (refine.worker) refine.warmed.add(toolId)
    }

    async function request(
        tool: AnyTool,
        params: Record<string, ParamValue>,
        frame: Size,
        draft: boolean
    ): Promise<Prepared> {
        if (!tool.prepare) return { data: undefined, coarse: false }
        const { structure } = tool
        // A tool without a graph structure cannot be rebuilt by a worker.
        if (!tool.worker || !createWorker || !structure) {
            const prepare = tool.prepare
            const { value, coarse } = draft
                ? draftPrepare(() => prepare(params, { frame }))
                : { value: prepare(params, { frame }), coarse: false }
            return { data: await value, coarse }
        }
        const lane = draft ? interactive : refine
        const key = prepareKey(tool, params, frame)
        const input = { structure, params, frame, draft }
        return new Promise<Prepared>((resolve, reject) => {
            lane.waiting?.reject(new SupersededError())
            lane.waiting = {
                request: { id: nextId++, ...input },
                key,
                warm: draft ? () => warmUp(tool.id, key, input) : undefined,
                resolve,
                reject,
            }
            // A warm-up of another tool is stale, whichever lane this request is for.
            const warming = refine.inFlight
            if (warming?.warmUp && warming.request.structure !== structure) {
                supersedeInFlight(refine)
                pump(refine)
            }
            // A full prepare for other inputs, or a draft of another tool, is stale: stop it rather than wait for it. A
            // warm-up of the same tool is not stopped: the full request waits for it.
            const stale = lane.inFlight
            if (stale && !stale.warmUp && (draft ? stale.request.structure !== structure : stale.key !== key)) {
                supersedeInFlight(lane)
            }
            pump(lane)
        })
    }

    return {
        /** The full-quality prepare, in the refine lane. */
        run(tool: AnyTool, params: Record<string, ParamValue>, frame: Size): Promise<Prepared> {
            return request(tool, params, frame, false)
        },
        /** Like `run`, but a fast draft when the tool supports one (`coarse` tells), in the interactive lane. */
        runDraft(tool: AnyTool, params: Record<string, ParamValue>, frame: Size): Promise<Prepared> {
            return request(tool, params, frame, true)
        },
        dispose() {
            for (const lane of [interactive, refine]) {
                stopWorker(lane)
                for (const p of [lane.inFlight, lane.waiting]) p?.reject(new SupersededError())
                lane.inFlight = null
                lane.waiting = null
            }
        },
    }
}

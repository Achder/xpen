// The tool worker module, started three times by role. The interactive and refine workers run `tool.prepare` (and
// the line-art step for results that are not coarse) for tools with `worker: true`; the render worker draws preview
// frames on its own OffscreenCanvas and sends them back as bitmaps.
import { draftPrepare, toolFor } from '@xpen/tools'
import { createGlTarget, type GlTarget } from '@xpen/vector'
import { packedBuffers, type PackedGeometry } from '@xpen/vector/packed'
import { RENDER_CACHE_SIZE, type RenderRequest, type RenderResponse } from './frame-renderer'
import { lineArtGeometry } from './line-art'
import type { AnyTool, PrepareRequest, PrepareResponse } from './prepare-runner'
import { renderFrame, usesGl } from './render-frame'

const isPlainObject = (v: unknown): v is object =>
    typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype

/**
 * The buffers of the typed arrays in `data` and in its plain objects down to three deep (data → graph node → field →
 * packed arrays), each once. Only for the reply of a prepare: they are moved, not copied, so the worker must not use
 * the data after it. The main thread keeps its data, so what it sends to the render worker is copied.
 */
export function transferList(data: unknown): ArrayBuffer[] {
    const buffers = new Set<ArrayBuffer>()
    const walk = (value: unknown, depth: number) => {
        if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.add(value.buffer)
        else if (depth > 0 && isPlainObject(value)) for (const v of Object.values(value)) walk(v, depth - 1)
    }
    if (isPlainObject(data)) walk(data, 3)
    return [...buffers]
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

function reply(res: PrepareResponse | RenderResponse, transfer: Transferable[] = []) {
    self.postMessage(res, { transfer })
}

async function prepare({ id, structure, params, frame, draft }: PrepareRequest) {
    try {
        if (!structure) throw new Error('The request has no graph structure.')
        const tool = toolFor(structure) as AnyTool
        const prepare = tool.prepare
        if (!prepare) throw new Error(`The tool ${tool.id} has nothing to prepare.`)
        const { value, coarse } = draft
            ? draftPrepare(() => prepare(params, { frame }))
            : { value: prepare(params, { frame }), coarse: false }
        const data: unknown = await value
        // A coarse draft's line art is made by the render worker, in parallel with the next draft.
        if (coarse) {
            reply({ id, ok: true, data, coarse }, transferList(data))
            return
        }
        // A line-art error keeps the prepared data: color mode can still draw it.
        let geometry: PackedGeometry
        try {
            geometry = lineArtGeometry(tool, params, frame, data)
        } catch (err) {
            reply({ id, ok: true, data, coarse, lineArtError: message(err) }, transferList(data))
            return
        }
        reply({ id, ok: true, data, coarse, geometry }, [...transferList(data), ...packedBuffers(geometry)])
    } catch (err) {
        reply({ id, ok: false, error: message(err) })
    }
}

// Render worker state: payloads by id (least recently used first) and the canvas, reused between frames.
const payloads = new Map<number, unknown>()
let canvas: OffscreenCanvas | null = null
// The WebGL2 target for color frames of tools with `gpuPreview`, on a canvas of its own: undefined until tried, null
// without WebGL2.
let glTarget: GlTarget | null | undefined

/** The WebGL2 target; a new one after a lost context. */
function colorTarget(): GlTarget | null {
    if (glTarget === undefined || glTarget?.isLost()) glTarget = createGlTarget(new OffscreenCanvas(1, 1))
    return glTarget
}

/** The payload `id` names, as the most recently used, stored from `value` when the request carries it. */
function payload(id: number, value: unknown): unknown {
    if (value === undefined) value = payloads.get(id)
    payloads.delete(id)
    payloads.set(id, value)
    if (payloads.size > RENDER_CACHE_SIZE) payloads.delete(payloads.keys().next().value!)
    return value
}

function render(req: RenderRequest) {
    const { seq, dataId, geometryId } = req
    // Ask again with the payloads rather than draw without them (evicted, or sent to a worker that has since stopped).
    const lacks = (id: number | null, value: unknown) => id !== null && value === undefined && !payloads.has(id)
    if (lacks(dataId, req.data) || lacks(geometryId, req.geometry)) {
        reply({ type: 'miss', seq })
        return
    }
    const data = dataId === null ? req.data : payload(dataId, req.data)
    const geometry = geometryId === null ? null : (payload(geometryId, req.geometry) as PackedGeometry)
    try {
        if (!req.structure) throw new Error('The request has no graph structure.')
        const tool = toolFor(req.structure) as AnyTool
        // 1 x 1 until the 2D path draws on it (`renderFrame` sizes it then): frames that go to WebGL2 never need it.
        canvas ??= new OffscreenCanvas(1, 1)
        const { mode, params, frame, dataFrame, view, pens, paper } = req
        const gl = usesGl({ mode, tool }) ? colorTarget() : null
        const art = { mode, tool, params, frame, dataFrame, data, geometry, pens, paper }
        const drawn = renderFrame(canvas, art, view, gl)
        const bitmap = drawn.transferToImageBitmap()
        reply({ type: 'frame', seq, bitmap }, [bitmap])
    } catch (err) {
        reply({ type: 'error', seq, error: message(err) })
    }
}

self.onmessage = async (e: MessageEvent<PrepareRequest | RenderRequest>) => {
    const m = e.data
    if ('type' in m) render(m)
    else await prepare(m)
}

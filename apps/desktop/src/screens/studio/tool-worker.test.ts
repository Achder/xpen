import { defaultParams, gridTool } from '@xpen/tools'
import { packedBuffers, packGeometry, type PackedGeometry } from '@xpen/vector/packed'
import { afterEach, expect, test, vi } from 'vitest'
import type { RenderRequest } from './frame-renderer'
import { lineArtGeometry } from './line-art'
import type { AnyTool } from './prepare-runner'
import { transferList } from './tool-worker'

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

async function send(data: unknown) {
    const post = vi.spyOn(self, 'postMessage').mockImplementation(() => {})
    // Only this message's replies.
    post.mockClear()
    await (self.onmessage as unknown as (e: { data: unknown }) => Promise<void>)({ data })
    return post.mock.calls
}

test('transferList collects the buffers of typed arrays down to three plain objects deep, once each', () => {
    const a = new Float32Array(4)
    const b = new Uint8Array(a.buffer)
    const c = new Float64Array(2)
    const d = new Float32Array(1)
    const nested = { deeper: { d, deepest: { e: new Float32Array(1) } } }
    expect(transferList({ a, b, c, n: 1, nested })).toEqual([a.buffer, c.buffer, d.buffer])
    expect(transferList(null)).toEqual([])
    expect(transferList('x')).toEqual([])
})

test('transferList also collects the typed arrays of each node in prepared graph data', () => {
    expect(transferList({ core: { a: new Float64Array(2), n: 1 }, x: null })).toHaveLength(1)
})

test('transferList collects the packed lines of a node', () => {
    // the shape of `packParts`
    const lines = { points: new Float64Array(4), ends: new Uint32Array(1), parts: new Uint16Array(1) }
    expect(transferList({ h: { lines, count: 1 } })).toEqual([
        lines.points.buffer,
        lines.ends.buffer,
        lines.parts.buffer,
    ])
})

/** The grid's prepared data, as a worker reply carries it. */
interface GridData {
    'core-displace': { displacement: Float32Array }
    'core-hidden': { lines: { points: Float64Array; ends: Uint32Array; parts: Uint16Array } }
}
/** The buffers of the grid's data, in the order `transferList` finds them. */
const gridBuffers = ({ 'core-displace': { displacement }, 'core-hidden': { lines } }: GridData) => [
    displacement.buffer,
    lines.points.buffer,
    lines.ends.buffer,
    lines.parts.buffer,
]

test('the worker answers with the prepared data and its line art, and transfers their buffers', async () => {
    const params = { ...defaultParams(gridTool.params), xShapes: 2, yShapes: 2, octaves: 1 }
    const frame = { w: 10, h: 10 }
    const calls = await send({ id: 7, structure: gridTool.structure!, params, frame })
    expect(calls).toHaveLength(1)
    const [msg, options] = calls[0] as unknown as [
        { id: number; ok: boolean; data: GridData; geometry: PackedGeometry },
        { transfer: ArrayBuffer[] },
    ]
    expect(msg.id).toBe(7)
    expect(msg.ok).toBe(true)
    expect(msg.data['core-displace'].displacement).toHaveLength(8)
    expect(msg.geometry).toEqual(lineArtGeometry(gridTool as AnyTool, params, frame, msg.data))
    expect(msg.geometry.ends.length).toBeGreaterThan(0)
    expect(options.transfer).toEqual([...gridBuffers(msg.data), ...packedBuffers(msg.geometry)])
})

test('a line-art error keeps the prepared data and says what went wrong', async () => {
    const params = { ...defaultParams(gridTool.params), xShapes: 2, yShapes: 2, octaves: 1 }
    vi.spyOn(gridTool, 'lineArt').mockImplementation(() => {
        throw new Error('No lines.')
    })
    const calls = await send({ id: 9, structure: gridTool.structure!, params, frame: { w: 10, h: 10 } })
    const [msg, options] = calls[0] as unknown as [
        { ok: boolean; data: GridData; geometry?: unknown; lineArtError: string },
        { transfer: ArrayBuffer[] },
    ]
    expect(msg.ok).toBe(true)
    expect(msg.data['core-displace'].displacement).toHaveLength(8)
    expect(msg.geometry).toBeUndefined()
    expect(msg.lineArtError).toBe('No lines.')
    expect(options.transfer).toEqual(gridBuffers(msg.data))
})

test('the worker answers a structure that does not compile with the error', async () => {
    const structure = { nodes: [{ id: 'a', type: 'nope' }], wires: [] }
    const calls = await send({ id: 8, structure, params: {}, frame: { w: 10, h: 10 } })
    expect(calls[0][0]).toMatchObject({ id: 8, ok: false, error: expect.stringContaining('Unknown node type: nope') })
})

test('the worker answers a request without a structure with an error', async () => {
    const calls = await send({ id: 11, params: {}, frame: { w: 10, h: 10 } })
    expect(calls[0][0]).toMatchObject({ id: 11, ok: false })
})

test('the worker prepares the structure it is sent: the grid plus an unwired merge node gives the grid geometry', async () => {
    const params = { ...defaultParams(gridTool.params), xShapes: 2, yShapes: 2, octaves: 1 }
    const frame = { w: 10, h: 10 }
    const structure = { ...gridTool.structure!, nodes: [...gridTool.structure!.nodes, { id: 'm', type: 'merge' }] }
    const [[plain]] = await send({ id: 12, structure: gridTool.structure!, params, frame })
    const [[merged]] = await send({ id: 13, structure, params, frame })
    expect(merged).toMatchObject({ id: 13, ok: true })
    expect((merged as { geometry: unknown }).geometry).toEqual((plain as { geometry: unknown }).geometry)
})

test('the render worker answers an error for a structure that does not compile or is missing', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    const bad = await send(renderRequest({ seq: 5, structure: { nodes: [{ id: 'a', type: 'nope' }], wires: [] } }))
    expect(bad[0][0]).toMatchObject({
        type: 'error',
        seq: 5,
        error: expect.stringContaining('Unknown node type: nope'),
    })
    const none = await send(renderRequest({ seq: 6, structure: undefined }))
    expect(none[0][0]).toMatchObject({ type: 'error', seq: 6 })
})

test('a coarse draft is answered with its data only: the render worker makes its line art', async () => {
    const params = defaultParams(gridTool.params)
    const calls = await send({ id: 10, structure: gridTool.structure!, params, frame: { w: 180, h: 267 }, draft: true })
    const [msg, options] = calls[0] as unknown as [
        { ok: boolean; coarse: boolean; data: GridData; geometry?: unknown },
        { transfer: ArrayBuffer[] },
    ]
    expect(msg.ok).toBe(true)
    expect(msg.coarse).toBe(true)
    expect(msg.geometry).toBeUndefined()
    expect(options.transfer).toEqual(gridBuffers(msg.data))
})

/** An OffscreenCanvas whose 2D context ignores every call and whose bitmaps are plain markers. */
class FakeOffscreenCanvas {
    width: number
    height: number
    constructor(w: number, h: number) {
        this.width = w
        this.height = h
    }
    /** The styles every fake canvas was given, in order. */
    static sets: string[] = []
    getContext() {
        return new Proxy(
            {},
            {
                get: () => () => {},
                set: (_, prop: string, value) => (FakeOffscreenCanvas.sets.push(`${prop}=${value}`), true),
            }
        )
    }
    transferToImageBitmap() {
        return { bitmapOf: [this.width, this.height] }
    }
}

const renderRequest = (over: Partial<RenderRequest>): RenderRequest => ({
    type: 'render',
    seq: 1,
    structure: gridTool.structure!,
    mode: 'lineArt',
    params: {},
    frame: { x: 15, y: 15, w: 180, h: 267 },
    dataFrame: { w: 180, h: 267 },
    view: { w: 40, h: 30, scale: 0.1, offset: { x: 0, y: 0 } },
    dataId: null,
    geometryId: null,
    pens: [],
    paper: '#f7f5f0',
    ...over,
})

test('the render worker draws a frame and transfers the bitmap; a payload it lacks is a miss', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    const geometry = packGeometry([{ pen: 1, points: [0, 0, 10, 10] }])
    const unknown = await send(renderRequest({ seq: 1, geometryId: 9001 }))
    expect(unknown[0][0]).toEqual({ type: 'miss', seq: 1 })

    const first = await send(renderRequest({ seq: 2, geometryId: 9001, geometry }))
    const bitmap = { bitmapOf: [40, 30] }
    expect(first[0]).toEqual([{ type: 'frame', seq: 2, bitmap }, { transfer: [bitmap] }])
    // Kept by id: the next frame needs no payload.
    const again = await send(
        renderRequest({ seq: 3, geometryId: 9001, view: { w: 20, h: 10, scale: 1, offset: { x: 0, y: 0 } } })
    )
    expect(again[0][0]).toEqual({ type: 'frame', seq: 3, bitmap: { bitmapOf: [20, 10] } })
})

test('the render worker draws the line art in the pens it is sent, on the paper color', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    FakeOffscreenCanvas.sets = []
    const geometry = packGeometry([
        { pen: 1, points: [0, 5, 10, 5] },
        { pen: 2, points: [0, 0, 10, 10] },
    ])
    const pens = [
        { color: '#00ff00', widthMm: 0.2 },
        { color: '#ff0000', widthMm: 0.5 },
    ]
    await send(renderRequest({ seq: 1, geometryId: 9100, geometry, pens, paper: '#eeddcc' }))
    expect(FakeOffscreenCanvas.sets).toEqual(
        expect.arrayContaining(['fillStyle=#eeddcc', 'globalCompositeOperation=multiply', 'strokeStyle=#ff0000'])
    )
})

test('the render worker keeps the most recently used payloads only', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    const geometry = packGeometry([])
    for (let id = 100; id < 107; id++) await send(renderRequest({ seq: id, geometryId: id, geometry }))
    // Seven payloads in a six-entry cache: the first one is gone, the others are kept.
    expect((await send(renderRequest({ seq: 200, geometryId: 101 })))[0][0]).toMatchObject({ type: 'frame' })
    expect((await send(renderRequest({ seq: 201, geometryId: 100 })))[0][0]).toEqual({ type: 'miss', seq: 201 })
})

test('a draw error is answered with its message', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    vi.spyOn(gridTool, 'color').mockImplementation(() => {
        throw new Error('Gradient stops are invalid.')
    })
    const calls = await send(
        renderRequest({ seq: 5, mode: 'color', dataId: 300, data: { core: { displacement: new Float32Array(0) } } })
    )
    expect(calls[0][0]).toEqual({ type: 'error', seq: 5, error: 'Gradient stops are invalid.' })
})

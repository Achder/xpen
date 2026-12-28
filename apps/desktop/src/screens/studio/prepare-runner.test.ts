import { defaultParams, defineTool, gridTool, swirlyTool, type GraphStructure } from '@xpen/tools'
import { packGeometry } from '@xpen/vector/packed'
import { expect, test } from 'vitest'
import { createPrepareRunner, SupersededError, type WorkerLike } from './prepare-runner'

interface Request {
    id: number
    structure: GraphStructure
    params: Record<string, unknown>
    frame: { w: number; h: number }
    draft?: boolean
}

/** Holds posted messages until the test answers them. */
class FakeWorker implements WorkerLike {
    posted: Request[] = []
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: ((e: { message?: string }) => void) | null = null
    onmessageerror: ((e: unknown) => void) | null = null
    terminated = false
    postMessage(m: unknown) {
        this.posted.push(m as Request)
    }
    terminate() {
        this.terminated = true
    }
    respond(data: unknown, index = this.posted.length - 1) {
        this.onmessage?.({ data: { id: this.posted[index].id, ok: true, data } })
    }
    /** Answers with a coarse draft. */
    rough(index = this.posted.length - 1) {
        this.onmessage?.({ data: { id: this.posted[index].id, ok: true, data: 'rough', coarse: true } })
    }
    fail(error: string, index = this.posted.length - 1) {
        this.onmessage?.({ data: { id: this.posted[index].id, ok: false, error } })
    }
}

function setup(opts: { failCreates?: number } = {}) {
    const workers: FakeWorker[] = []
    let failCreates = opts.failCreates ?? 0
    const runner = createPrepareRunner(() => {
        if (failCreates-- > 0) throw new Error('module script failed')
        const w = new FakeWorker()
        workers.push(w)
        return w
    })
    return {
        runner,
        workers,
        /** The next `n` worker starts fail. */
        failNextCreates(n: number) {
            failCreates = n
        },
    }
}

const frame = { w: 100, h: 50 }
const inlineTool = defineTool({
    id: 'inline',
    name: 'Inline',
    params: { n: { kind: 'number', label: 'N', min: 0, max: 10, step: 1, default: 1 } },
    prepare: (p, ctx) => ({ n: p.n, w: ctx.frame.w }),
    lineArt: () => [],
})

test('a non-worker tool runs inline', async () => {
    const { runner, workers } = setup()
    await expect(runner.run(inlineTool, { n: 3 }, frame)).resolves.toEqual({ data: { n: 3, w: 100 }, coarse: false })
    expect(workers).toHaveLength(0)
})

test('inline prepare errors reject', async () => {
    const { runner } = setup()
    const broken = { ...inlineTool, prepare: () => Promise.reject(new Error('boom')) }
    await expect(runner.run(broken, { n: 3 }, frame)).rejects.toThrow('boom')
})

test('a worker tool posts { id, structure, params, frame, draft } and resolves with the data', async () => {
    const { runner, workers } = setup()
    const p = runner.run(gridTool, { xShapes: 2 }, frame)
    expect(workers).toHaveLength(1)
    expect(workers[0].posted).toEqual([
        { id: expect.any(Number), structure: gridTool.structure!, params: { xShapes: 2 }, frame, draft: false },
    ])
    workers[0].respond('done')
    await expect(p).resolves.toEqual({ data: 'done', coarse: false })
})

test('runDraft asks the worker for a draft and passes on whether the result is coarse', async () => {
    const { runner, workers } = setup()
    const p = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    expect(workers[0].posted[0].draft).toBe(true)
    workers[0].onmessage?.({ data: { id: workers[0].posted[0].id, ok: true, data: 'rough', coarse: true } })
    await expect(p).resolves.toEqual({ data: 'rough', coarse: true })
})

test("the worker's line-art geometry and line-art error come with the data", async () => {
    const { runner, workers } = setup()
    const geometry = packGeometry([{ pen: 1, points: [1, 2, 3, 4] }])
    const a = runner.run(gridTool, { xShapes: 1 }, frame)
    workers[0].onmessage?.({ data: { id: workers[0].posted[0].id, ok: true, data: 'A', geometry } })
    await expect(a).resolves.toEqual({ data: 'A', coarse: false, geometry })
    const b = runner.run(gridTool, { xShapes: 1 }, frame)
    workers[0].onmessage?.({ data: { id: workers[0].posted[1].id, ok: true, data: 'B', lineArtError: 'bad' } })
    await expect(b).resolves.toEqual({ data: 'B', coarse: false, lineArtError: 'bad' })
})

test('a draft goes to the interactive worker while the refine worker is busy', async () => {
    const { runner, workers } = setup()
    const full = runner.run(gridTool, { xShapes: 1 }, frame)
    const draft = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    expect(workers).toHaveLength(2)
    const [refine, interactive] = workers
    expect(refine.posted.map((m) => [m.params.xShapes, m.draft])).toEqual([[1, false]])
    expect(interactive.posted.map((m) => [m.params.xShapes, m.draft])).toEqual([[2, true]])

    interactive.respond('D')
    await expect(draft).resolves.toEqual({ data: 'D', coarse: false })
    refine.respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
})

test('newest-wins holds per lane', async () => {
    const { runner, workers } = setup()
    // The refine lane: requests for the same inputs as the one in flight wait, the newest wins.
    const f1 = runner.run(gridTool, { xShapes: 1 }, frame)
    const f2 = runner.run(gridTool, { xShapes: 1 }, frame)
    const f3 = runner.run(gridTool, { xShapes: 1 }, frame)
    // The interactive lane: its own in-flight request and waiting slot.
    const d1 = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    const d2 = runner.runDraft(gridTool, { xShapes: 3 }, frame)
    const d3 = runner.runDraft(gridTool, { xShapes: 4 }, frame)
    const [refine, interactive] = workers
    await expect(f2).rejects.toBeInstanceOf(SupersededError)
    await expect(d2).rejects.toBeInstanceOf(SupersededError)
    await expect(d2).rejects.toHaveProperty('name', 'SupersededError')
    expect(refine.posted.map((m) => m.params.xShapes)).toEqual([1])
    expect(interactive.posted.map((m) => m.params.xShapes)).toEqual([2])

    interactive.respond('D1')
    await expect(d1).resolves.toEqual({ data: 'D1', coarse: false })
    expect(interactive.posted.map((m) => m.params.xShapes)).toEqual([2, 4])
    interactive.respond('D3')
    await expect(d3).resolves.toEqual({ data: 'D3', coarse: false })

    refine.respond('F1')
    await expect(f1).resolves.toEqual({ data: 'F1', coarse: false })
    expect(refine.posted).toHaveLength(2)
    refine.respond('F3')
    await expect(f3).resolves.toEqual({ data: 'F3', coarse: false })
    expect(workers).toHaveLength(2)
})

test('a full prepare for other inputs replaces a stale one in flight on a new worker', async () => {
    const { runner, workers } = setup()
    const stale = runner.run(gridTool, { xShapes: 1 }, frame)
    const fresh = runner.run(gridTool, { xShapes: 2 }, frame)
    await expect(stale).rejects.toBeInstanceOf(SupersededError)
    expect(workers[0].terminated).toBe(true)
    expect(workers).toHaveLength(2)
    expect(workers[1].posted.map((m) => m.params.xShapes)).toEqual([2])

    // A late answer of the terminated worker is never delivered.
    workers[0].respond('stale')
    workers[1].respond('fresh')
    await expect(fresh).resolves.toEqual({ data: 'fresh', coarse: false })
})

test('a draft of another tool replaces the one in flight on a new worker', async () => {
    const { runner, workers } = setup()
    void runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    // workers[1] is the refine worker, started by the warm-up.
    workers[1].respond('warm')
    const stale = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    const fresh = runner.runDraft(swirlyTool, {}, frame)
    expect(workers.map((w) => w.terminated)).toEqual([true, false, false])
    await expect(stale).rejects.toBeInstanceOf(SupersededError)
    expect(workers[2].posted.map((m) => m.structure)).toEqual([swirlyTool.structure])
    workers[2].respond('fresh')
    await expect(fresh).resolves.toEqual({ data: 'fresh', coarse: false })
})

test('a stopped worker that fails after a restart does not touch the new request', async () => {
    const { runner, workers } = setup()
    const stale = runner.run(gridTool, { xShapes: 1 }, frame)
    const fresh = runner.run(gridTool, { xShapes: 2 }, frame)
    await expect(stale).rejects.toBeInstanceOf(SupersededError)
    workers[0].onerror?.({ message: 'late crash' })
    workers[0].onmessageerror?.({ data: null })
    expect(workers[1].terminated).toBe(false)
    workers[1].respond('fresh')
    await expect(fresh).resolves.toEqual({ data: 'fresh', coarse: false })
})

test('a restart whose new worker cannot start rejects the new request, and a later one starts a worker', async () => {
    const { runner, workers, failNextCreates } = setup()
    const stale = runner.run(gridTool, { xShapes: 1 }, frame)
    failNextCreates(1)
    const fresh = runner.run(gridTool, { xShapes: 2 }, frame)
    await expect(stale).rejects.toBeInstanceOf(SupersededError)
    await expect(fresh).rejects.toThrow('The preview worker could not start: module script failed')
    const later = runner.run(gridTool, { xShapes: 3 }, frame)
    expect(workers).toHaveLength(2)
    workers[1].respond('later')
    await expect(later).resolves.toEqual({ data: 'later', coarse: false })
})

test('an error response rejects with its message and the queue moves on', async () => {
    const { runner, workers } = setup()
    const a = runner.runDraft(gridTool, { xShapes: 1 }, frame)
    const b = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    workers[0].fail('out of memory')
    await expect(a).rejects.toThrow(new Error('out of memory'))
    workers[0].respond('B')
    await expect(b).resolves.toEqual({ data: 'B', coarse: false })
})

test('without a worker factory a worker tool runs inline', async () => {
    const runner = createPrepareRunner(null)
    const values = { ...defaultParams(gridTool.params), xShapes: 2, yShapes: 2, octaves: 1 }
    const data = (await runner.run(gridTool, values, frame)).data as Record<string, { displacement: Float32Array }>
    expect(data['core-displace'].displacement).toBeInstanceOf(Float32Array)
    expect(data['core-displace'].displacement).toHaveLength(2 * 2 * 2)
})

test('dispose terminates both workers and rejects every pending request', async () => {
    const { runner, workers } = setup()
    const pending = [
        runner.run(gridTool, { xShapes: 1 }, frame),
        runner.run(gridTool, { xShapes: 1 }, frame),
        runner.runDraft(gridTool, { xShapes: 2 }, frame),
        runner.runDraft(gridTool, { xShapes: 3 }, frame),
    ]
    runner.dispose()
    expect(workers.map((w) => w.terminated)).toEqual([true, true])
    await Promise.all(pending.map((p) => expect(p).rejects.toBeInstanceOf(SupersededError)))
})

test('a worker that cannot be created rejects the request and the next one still runs', async () => {
    const { runner, workers } = setup({ failCreates: 1 })
    const a = runner.run(gridTool, { xShapes: 1 }, frame)
    await expect(a).rejects.toThrow('The preview worker could not start: module script failed')
    const b = runner.run(gridTool, { xShapes: 2 }, frame)
    expect(workers).toHaveLength(1)
    workers[0].respond('B')
    await expect(b).resolves.toEqual({ data: 'B', coarse: false })
})

test('a request that cannot be posted rejects and the queue moves on', async () => {
    const { runner, workers } = setup()
    const a = runner.run(gridTool, { xShapes: 1 }, frame)
    workers[0].respond('A')
    await a
    workers[0].postMessage = () => {
        throw new Error('could not be cloned')
    }
    await expect(runner.run(gridTool, { xShapes: 2 }, frame)).rejects.toThrow(
        'The preview worker could not take the request: could not be cloned'
    )
    workers[0].postMessage = FakeWorker.prototype.postMessage
    const c = runner.run(gridTool, { xShapes: 3 }, frame)
    workers[0].respond('C')
    await expect(c).resolves.toEqual({ data: 'C', coarse: false })
})

test('a crashed worker rejects the in-flight request and a queued one runs on a new worker', async () => {
    const { runner, workers } = setup()
    void runner.runDraft(gridTool, { xShapes: 0 }, frame)
    // workers[1] is the refine worker, started by the warm-up.
    workers[0].rough()
    const a = runner.runDraft(gridTool, { xShapes: 1 }, frame)
    const b = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    workers[0].onerror?.({ message: 'Uncaught RangeError: Invalid array length' })
    await expect(a).rejects.toThrow('The preview worker stopped: Uncaught RangeError: Invalid array length')
    expect(workers[0].terminated).toBe(true)
    expect(workers[1].terminated).toBe(false)
    expect(workers).toHaveLength(3)
    expect(workers[2].posted.map((m) => m.params.xShapes)).toEqual([2])
    workers[2].respond('B')
    await expect(b).resolves.toEqual({ data: 'B', coarse: false })
})

test("a crash of one worker does not reject the other lane's request", async () => {
    const { runner, workers } = setup()
    const full = runner.run(gridTool, { xShapes: 1 }, frame)
    const draft = runner.runDraft(gridTool, { xShapes: 2 }, frame)
    const [refine, interactive] = workers
    interactive.onerror?.({ message: 'crashed' })
    await expect(draft).rejects.toThrow('The preview worker stopped: crashed')
    expect(refine.terminated).toBe(false)

    refine.respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
    // Only the crashed lane gets a new worker.
    const next = runner.runDraft(gridTool, { xShapes: 3 }, frame)
    expect(workers).toHaveLength(3)
    workers[2].respond('D')
    await expect(next).resolves.toEqual({ data: 'D', coarse: false })
})

test('an unreadable worker message rejects the in-flight request with a readable error', async () => {
    const { runner, workers } = setup()
    const a = runner.run(gridTool, { xShapes: 1 }, frame)
    workers[0].onmessageerror?.({ data: null })
    await expect(a).rejects.toThrow(/^The preview worker stopped: /)
    expect(workers[0].terminated).toBe(true)
    const b = runner.run(gridTool, { xShapes: 2 }, frame)
    expect(workers).toHaveLength(2)
    workers[1].respond('B')
    await expect(b).resolves.toEqual({ data: 'B', coarse: false })
})

test('the first coarse draft of a tool also warms the idle refine worker; nobody gets that result', async () => {
    const { runner, workers } = setup()
    const draft = runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    expect(workers).toHaveLength(2)
    const [interactive, refine] = workers
    expect(interactive.posted.map((m) => [m.params.xShapes, m.draft])).toEqual([[1, true]])
    expect(refine.posted.map((m) => [m.params.xShapes, m.draft])).toEqual([[1, true]])
    refine.respond('warm')
    await expect(draft).resolves.toEqual({ data: 'rough', coarse: true })

    // Once per tool and refine worker.
    void runner.runDraft(gridTool, { xShapes: 2 }, frame)
    interactive.rough()
    expect(refine.posted).toHaveLength(1)
    const full = runner.run(gridTool, { xShapes: 2 }, frame)
    refine.respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
})

test('a full request during the warm-up waits for it instead of restarting the worker', async () => {
    const { runner, workers } = setup()
    void runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    const refine = workers[1]
    const full = runner.run(gridTool, { xShapes: 2 }, frame)
    expect(refine.terminated).toBe(false)
    expect(refine.posted.map((m) => m.draft)).toEqual([true])
    refine.respond('warm')
    expect(refine.posted.map((m) => [m.params.xShapes, m.draft])).toEqual([
        [1, true],
        [2, false],
    ])
    refine.respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
})

test('a failed warm-up surfaces no error and the refine lane still works', async () => {
    const { runner, workers } = setup()
    const draft = runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    workers[1].onerror?.({ message: 'crashed while warming' })
    expect(workers[1].terminated).toBe(true)
    await expect(draft).resolves.toEqual({ data: 'rough', coarse: true })
    const full = runner.run(gridTool, { xShapes: 1 }, frame)
    expect(workers).toHaveLength(3)
    workers[2].respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
})

test('a busy refine worker is not warmed; a restarted one is warmed again', async () => {
    const { runner, workers } = setup()
    const stale = runner.run(gridTool, { xShapes: 1 }, frame)
    void runner.runDraft(gridTool, { xShapes: 2 }, frame)
    const [first, interactive] = workers
    interactive.rough()
    expect(first.posted).toHaveLength(1)
    // A restart: the new refine worker has not been warmed up yet.
    const full = runner.run(gridTool, { xShapes: 3 }, frame)
    await expect(stale).rejects.toBeInstanceOf(SupersededError)
    const second = workers[2]
    second.respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
    void runner.runDraft(gridTool, { xShapes: 4 }, frame)
    interactive.rough()
    expect(second.posted.map((m) => [m.params.xShapes, m.draft])).toEqual([
        [3, false],
        [4, true],
    ])
})

test('a draft that is not coarse starts no warm-up', async () => {
    const { runner, workers } = setup()
    const draft = runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].respond('D')
    await expect(draft).resolves.toEqual({ data: 'D', coarse: false })
    expect(workers).toHaveLength(1)
    expect(workers[0].posted).toHaveLength(1)
})

test('a full request of another tool stops a warm-up', async () => {
    const { runner, workers } = setup()
    void runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    const full = runner.run(swirlyTool, {}, frame)
    expect(workers.map((w) => w.terminated)).toEqual([false, true, false])
    expect(workers[2].posted.map((m) => [m.structure, m.draft])).toEqual([[swirlyTool.structure, false]])
    workers[2].respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
})

test('a draft of another tool stops a warm-up', () => {
    const { runner, workers } = setup()
    void runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    void runner.runDraft(swirlyTool, {}, frame)
    expect(workers.map((w) => w.terminated)).toEqual([false, true])
    workers[0].rough()
    expect(workers).toHaveLength(3)
    expect(workers[2].posted.map((m) => [m.structure, m.draft])).toEqual([[swirlyTool.structure, true]])
})

test('a full request that waits for a warm-up still runs when a draft of another tool stops the warm-up', async () => {
    const { runner, workers } = setup()
    void runner.runDraft(gridTool, { xShapes: 1 }, frame)
    workers[0].rough()
    const full = runner.run(gridTool, { xShapes: 1 }, frame)
    void runner.runDraft(swirlyTool, {}, frame)
    expect(workers[1].terminated).toBe(true)
    workers[2].respond('F')
    await expect(full).resolves.toEqual({ data: 'F', coarse: false })
})

test('a coarse answer after dispose starts no worker', async () => {
    const { runner, workers } = setup()
    const draft = runner.runDraft(gridTool, { xShapes: 1 }, frame)
    runner.dispose()
    workers[0].rough()
    await expect(draft).rejects.toBeInstanceOf(SupersededError)
    expect(workers).toHaveLength(1)
})

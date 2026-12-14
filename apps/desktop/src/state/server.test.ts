import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiRequestError } from '@xpen/api-client'
import type { ServerInfo } from '../lib/server'
import { FakeClient, fakeJob, fakePlotter, fakeStatus } from '../test/fake-client'
import {
    activeJob,
    calibrationFor,
    mergeJobs,
    profileFor,
    resetServerStore,
    selectedPlotter,
    useServer,
} from './server'

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: true }
let client: FakeClient

beforeEach(() => {
    vi.useFakeTimers()
    client = new FakeClient()
})
afterEach(() => {
    resetServerStore()
    vi.useRealTimers()
})

async function connected() {
    await useServer.getState().connect(info, client)
}

test('connect loads everything, goes online and selects the first plotter', async () => {
    await connected()
    const s = useServer.getState()
    expect(s.connection).toBe('online')
    expect(s.profiles).toHaveLength(1)
    expect(s.plotters.map((p) => p.id)).toEqual(['spl450'])
    expect(s.status.spl450?.paperMode).toBe('a4')
    expect(s.jobs.spl450).toEqual([])
    expect(s.selectedId).toBe('spl450')
    expect(selectedPlotter(s)?.id).toBe('spl450')
    expect(profileFor(s, selectedPlotter(s))?.id).toBe('sekonic')
    expect(client.handlers).not.toBeNull()
})

test('events update jobs, progress and status', async () => {
    await connected()
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'queued' }) })
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j2', state: 'queued' }) })
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'sending' }) })
    let s = useServer.getState()
    expect(s.jobs.spl450?.map((j) => [j.id, j.state])).toEqual([
        ['j2', 'queued'],
        ['j1', 'sending'],
    ])
    expect(activeJob(s, 'spl450')?.id).toBe('j1')
    client.emit({ type: 'progress', plotterId: 'spl450', jobId: 'j1', bytesSent: 40, bytesTotal: 100, bufferFree: 9 })
    client.emit({ type: 'statusChanged', status: fakeStatus({ queued: 3 }) })
    s = useServer.getState()
    expect(s.progress.j1).toEqual({ bytesSent: 40, bytesTotal: 100 })
    expect(s.status.spl450?.queued).toBe(3)
})

test('a reopened event stream refetches', async () => {
    await connected()
    expect(client.calls.plotters).toBe(1)
    client.openStream()
    client.openStream()
    await vi.advanceTimersByTimeAsync(0)
    expect(client.calls.plotters).toBe(3)
})

test('a closed stream with the server down goes offline, then recovers', async () => {
    await connected()
    client.down = true
    client.closeStream()
    await vi.advanceTimersByTimeAsync(0)
    expect(useServer.getState().connection).toBe('offline')
    expect(client.handlers).toBeNull()
    client.down = false
    await vi.advanceTimersByTimeAsync(2000)
    expect(useServer.getState().connection).toBe('online')
    expect(client.calls.plotters).toBe(2)
})

test('a closed stream with the server up stays online', async () => {
    await connected()
    client.closeStream()
    await vi.advanceTimersByTimeAsync(0)
    expect(useServer.getState().connection).toBe('online')
})

test('server down at connect → offline, then online after a successful health poll', async () => {
    client.down = true
    await connected()
    expect(useServer.getState().connection).toBe('offline')
    expect(client.handlers).toBeNull()

    await vi.advanceTimersByTimeAsync(2000)
    expect(client.calls.health).toBe(1)
    expect(useServer.getState().connection).toBe('offline')

    client.down = false
    await vi.advanceTimersByTimeAsync(2000)
    const s = useServer.getState()
    expect(s.connection).toBe('online')
    expect(s.plotters).toHaveLength(1)
    expect(client.handlers).not.toBeNull()

    await vi.advanceTimersByTimeAsync(10000)
    expect(client.calls.health).toBe(2)
})

test('a network error in an action flips to offline', async () => {
    await connected()
    client.down = true
    await expect(useServer.getState().control('spl450', { type: 'home' })).rejects.toMatchObject({ code: 'network' })
    expect(useServer.getState().connection).toBe('offline')
    expect(client.handlers).toBeNull()
    client.down = false
    await vi.advanceTimersByTimeAsync(2000)
    expect(useServer.getState().connection).toBe('online')
})

test('a non-API error in an action is rethrown without going offline', async () => {
    await connected()
    client.failNext = [new SyntaxError('bad json')]
    await expect(
        useServer.getState().submitJob('spl450', { name: 'x', language: 'hpgl', payload: '', stats: null })
    ).rejects.toBeInstanceOf(SyntaxError)
    expect(useServer.getState().connection).toBe('online')
})

test('a non-network failure while loading does not mark offline or leak a rejection', async () => {
    client.failNext = [new SyntaxError('bad json')]
    await connected()
    expect(useServer.getState().connection).toBe('online')
})

test('savePlotter rethrows a 409 and leaves plotters unchanged', async () => {
    await connected()
    const before = useServer.getState().plotters
    client.failNext = [new ApiRequestError(409, 'conflict', 'busy')]
    await expect(useServer.getState().savePlotter(fakePlotter({ name: 'renamed' }))).rejects.toMatchObject({
        status: 409,
    })
    expect(useServer.getState().plotters).toBe(before)
    expect(useServer.getState().connection).toBe('online')
})

test('create, save and delete update plotters', async () => {
    await connected()
    await useServer.getState().createPlotter(fakePlotter({ id: 'b', name: 'B' }))
    expect(useServer.getState().plotters.map((p) => p.id)).toEqual(['spl450', 'b'])
    await useServer.getState().savePlotter(fakePlotter({ id: 'b', name: 'B2' }))
    expect(useServer.getState().plotters[1]?.name).toBe('B2')
    useServer.getState().select('b')
    await useServer.getState().deletePlotter('b')
    expect(useServer.getState().plotters.map((p) => p.id)).toEqual(['spl450'])
    expect(useServer.getState().selectedId).toBe('spl450')
})

test('control moved updates the position, probed updates identity and limits', async () => {
    await connected()
    client.controlResponse = { type: 'moved', position: { x: 10, y: 20, penDown: false } }
    await useServer.getState().control('spl450', { type: 'moveTo', x: 10, y: 20 })
    expect(useServer.getState().status.spl450?.position).toEqual({ x: 10, y: 20, penDown: false })
    const limits = { xmin: 0, ymin: 0, xmax: 5, ymax: 6 }
    client.controlResponse = { type: 'probed', identity: 'SPL', limits, paperMode: 'a3' }
    await useServer.getState().control('spl450', { type: 'probe' })
    expect(useServer.getState().status.spl450).toMatchObject({ identity: 'SPL', limits, paperMode: 'a3' })
})

test('submitJob upserts the returned job', async () => {
    await connected()
    const job = await useServer
        .getState()
        .submitJob('spl450', { name: 'a', language: 'hpgl', payload: '', stats: null })
    expect(useServer.getState().jobs.spl450?.[0]?.id).toBe(job.id)
})

test('a late submit response does not regress a job the event stream already advanced', async () => {
    await connected()
    // The worker broadcasts `sending` before the POST answers with its `queued` snapshot.
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'job-a', state: 'sending' }) })
    const created = await useServer
        .getState()
        .submitJob('spl450', { name: 'a', language: 'hpgl', payload: '', stats: null })
    expect(created.state).toBe('queued')
    const s = useServer.getState()
    expect(s.jobs.spl450?.map((j) => [j.id, j.state])).toEqual([['job-a', 'sending']])
    expect(activeJob(s, 'spl450')?.state).toBe('sending')
})

test('a late cancel response does not revive a job the event stream already cancelled', async () => {
    await connected()
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'sending' }) })
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'cancelled' }) })
    client.cancelJob = (id: string, jobId: string) =>
        Promise.resolve(fakeJob({ id: jobId, plotterId: id, state: 'sending' }))
    await useServer.getState().cancelJob('spl450', 'j1')
    const s = useServer.getState()
    expect(s.jobs.spl450?.map((j) => [j.id, j.state])).toEqual([['j1', 'cancelled']])
    expect(activeJob(s, 'spl450')).toBeNull()
})

test('job snapshots of equal rank take the incoming one', async () => {
    await connected()
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'drawing', bytesSent: 10 }) })
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'drawing', bytesSent: 60 }) })
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'failed', error: 'x' }) })
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'done' }) })
    expect(useServer.getState().jobs.spl450?.[0]?.state).toBe('done')
})

test('disconnect closes events and stops polling', async () => {
    client.down = true
    await connected()
    useServer.getState().disconnect()
    await vi.advanceTimersByTimeAsync(10000)
    expect(client.calls.health ?? 0).toBe(0)

    const c2 = new FakeClient()
    await useServer.getState().connect(info, c2)
    useServer.getState().disconnect()
    expect(c2.closeCount).toBe(1)
})

test('calibrationFor picks the calibration matching the paper mode', () => {
    const p = fakePlotter()
    expect(calibrationFor(p, 'a4')?.paperMode).toBe('a4')
    expect(calibrationFor(p, 'a3')).toBeNull()
    expect(calibrationFor(p, null)).toBeNull()
    expect(calibrationFor(null, 'a4')).toBeNull()
})

test('mergeJobs: newer state wins, unfinished current jobs are kept, newest first', () => {
    const a = fakeJob({ id: 'A', state: 'sending', createdAt: '2026-01-01T00:00:00Z' })
    const aDone = { ...a, state: 'done' as const }
    const b = fakeJob({ id: 'B', state: 'queued', createdAt: '2026-01-02T00:00:00Z' })
    expect(mergeJobs([a], [aDone, b]).map((j) => [j.id, j.state])).toEqual([
        ['B', 'queued'],
        ['A', 'done'],
    ])
})

test('mergeJobs: a finished job missing from the snapshot is dropped', () => {
    const a = fakeJob({ id: 'A', state: 'done' })
    expect(mergeJobs([], [a])).toEqual([])
})

test('a refresh never moves a job back to an earlier state', async () => {
    client.jobsData = { spl450: [fakeJob({ id: 'A', state: 'sending' })] }
    await connected()
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'A', state: 'done' }) })
    await useServer.getState().refresh()
    expect(useServer.getState().jobs.spl450?.[0]?.state).toBe('done')
})

test('a finished job update clears its progress', async () => {
    await connected()
    client.emit({ type: 'progress', plotterId: 'spl450', jobId: 'j1', bytesSent: 40, bytesTotal: 100, bufferFree: 9 })
    expect(useServer.getState().progress.j1).toBeDefined()
    client.emit({ type: 'jobUpdated', job: fakeJob({ id: 'j1', state: 'done' }) })
    expect(useServer.getState().progress.j1).toBeUndefined()
})

test('mergeJobs: an absent unfinished job is dropped only if it was known before the fetch', () => {
    const a = fakeJob({ id: 'A', state: 'sending' })
    expect(mergeJobs([], [a], new Set(['A']))).toEqual([])
    expect(mergeJobs([], [a], new Set())).toEqual([a])
})

test('a job the restarted server no longer has disappears after reconnecting', async () => {
    client.jobsData = { spl450: [fakeJob({ id: 'A', state: 'sending' })] }
    await connected()
    expect(activeJob(useServer.getState(), 'spl450')?.id).toBe('A')
    client.down = true
    client.closeStream()
    await vi.advanceTimersByTimeAsync(0)
    expect(useServer.getState().connection).toBe('offline')
    client.jobsData = { spl450: [] }
    client.down = false
    await vi.advanceTimersByTimeAsync(2500)
    expect(useServer.getState().connection).toBe('online')
    expect(activeJob(useServer.getState(), 'spl450')).toBeNull()
})

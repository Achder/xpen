import { expect, test } from 'vitest'
import { fakeJob } from '../../test/fake-client'
import { groupJobs, jobFraction, jobSeconds } from './jobs-model'

const t = (n: number) => `2026-01-01T00:00:0${n}Z`

test('groupJobs splits active, queued (oldest first) and history (newest finished first)', () => {
    const jobs = [
        fakeJob({ id: 'done3', state: 'done', createdAt: t(3), finishedAt: t(3) }),
        fakeJob({ id: 'q5', state: 'queued', createdAt: t(5) }),
        fakeJob({ id: 'draw2', state: 'drawing', createdAt: t(2) }),
        fakeJob({ id: 'q4', state: 'queued', createdAt: t(4) }),
        fakeJob({ id: 'fail1', state: 'failed', createdAt: t(1), finishedAt: t(1) }),
    ]
    const g = groupJobs(jobs)
    expect(g.active?.id).toBe('draw2')
    expect(g.queued.map((j) => j.id)).toEqual(['q4', 'q5'])
    expect(g.history.map((j) => j.id)).toEqual(['done3', 'fail1'])
})

test('groupJobs with nothing active', () => {
    expect(groupJobs([])).toEqual({ active: null, queued: [], history: [] })
})

test('jobFraction', () => {
    const sending = fakeJob({ state: 'sending', bytes: 1000, bytesSent: 100 })
    expect(jobFraction(sending, { bytesSent: 400, bytesTotal: 1000 })).toBe(0.4)
    expect(jobFraction(sending)).toBe(0.1)
    expect(jobFraction(fakeJob({ state: 'sending', bytes: 0 }))).toBe(0)
    expect(jobFraction(fakeJob({ state: 'drawing', bytes: 1000, bytesSent: 10 }))).toBe(1)
    expect(jobFraction(fakeJob({ state: 'done', bytes: 1000 }))).toBe(1)
    expect(jobFraction(sending, { bytesSent: 5000, bytesTotal: 1000 })).toBe(1)
    expect(jobFraction(fakeJob({ state: 'sending', bytes: 10, bytesSent: -5 }))).toBe(0)
})

test('jobSeconds', () => {
    const now = new Date('2026-01-01T10:01:30Z')
    expect(jobSeconds(fakeJob(), now)).toBeNull()
    expect(jobSeconds(fakeJob({ startedAt: '2026-01-01T10:00:00Z' }), now)).toBe(90)
    expect(jobSeconds(fakeJob({ startedAt: '2026-01-01T10:00:00Z', finishedAt: '2026-01-01T10:00:45Z' }), now)).toBe(45)
})

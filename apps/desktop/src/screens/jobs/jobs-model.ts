import type { Job } from '@xpen/api-client'

export interface JobGroups {
    active: Job | null
    queued: Job[]
    history: Job[]
}

const isActive = (j: Job) => j.state === 'sending' || j.state === 'drawing'
const finishedKey = (j: Job) => j.finishedAt ?? j.createdAt

export function groupJobs(jobs: Job[]): JobGroups {
    return {
        active: jobs.find(isActive) ?? null,
        // The server runs the queue first in, first out.
        queued: jobs.filter((j) => j.state === 'queued').sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)),
        history: jobs
            .filter((j) => j.state === 'done' || j.state === 'failed' || j.state === 'cancelled')
            .sort((a, b) => (finishedKey(a) < finishedKey(b) ? 1 : -1)),
    }
}

/** How much of the job has gone to the plotter, 0..1. Once drawing, everything has been sent. */
export function jobFraction(job: Job, progress?: { bytesSent: number; bytesTotal: number }): number {
    if (job.state === 'drawing' || job.state === 'done') return 1
    const sent = progress?.bytesSent ?? job.bytesSent
    const total = progress?.bytesTotal ?? job.bytes
    return total > 0 ? Math.min(1, Math.max(0, sent / total)) : 0
}

/** Seconds from start to finish, or to `now` while running; null if it never started. */
export function jobSeconds(job: Job, now: Date): number | null {
    if (!job.startedAt) return null
    const end = job.finishedAt ? new Date(job.finishedAt).getTime() : now.getTime()
    return Math.max(0, (end - new Date(job.startedAt).getTime()) / 1000)
}

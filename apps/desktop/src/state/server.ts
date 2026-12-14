import { create } from 'zustand'
import {
    ApiRequestError,
    type ApiClient,
    type Calibration,
    type ControlRequest,
    type ControlResponse,
    type Job,
    type NewJob,
    type PlotterInstance,
    type PlotterProfile,
    type PlotterStatus,
    type ServerEvent,
} from '@xpen/api-client'
import type { ServerInfo } from '../lib/server'

export type ConnectionState = 'connecting' | 'online' | 'offline'

export interface ServerState {
    info: ServerInfo | null
    client: ApiClient | null
    connection: ConnectionState
    profiles: PlotterProfile[]
    plotters: PlotterInstance[]
    status: Record<string, PlotterStatus>
    /** Keyed by plotterId, newest first. */
    jobs: Record<string, Job[]>
    /** Keyed by jobId. */
    progress: Record<string, { bytesSent: number; bytesTotal: number }>
    selectedId: string | null
    connect(info: ServerInfo, client: ApiClient): Promise<void>
    disconnect(): void
    refresh(): Promise<void>
    select(id: string): void
    createPlotter(p: PlotterInstance): Promise<PlotterInstance>
    savePlotter(p: PlotterInstance): Promise<PlotterInstance>
    deletePlotter(id: string): Promise<void>
    control(id: string, req: ControlRequest): Promise<ControlResponse>
    submitJob(id: string, job: NewJob): Promise<Job>
    cancelJob(id: string, jobId: string): Promise<Job>
}

const POLL_MS = 2000

const emptyData = {
    info: null,
    client: null,
    connection: 'connecting' as ConnectionState,
    profiles: [] as PlotterProfile[],
    plotters: [] as PlotterInstance[],
    status: {} as Record<string, PlotterStatus>,
    jobs: {} as Record<string, Job[]>,
    progress: {} as Record<string, { bytesSent: number; bytesTotal: number }>,
    selectedId: null as string | null,
}

// Connection lifecycle lives outside the store state: handles are not render state.
let generation = 0
let pollTimer: ReturnType<typeof setTimeout> | null = null
let subscription: { close(): void } | null = null

function stopPolling() {
    if (pollTimer !== null) clearTimeout(pollTimer)
    pollTimer = null
}
function stopEvents() {
    subscription?.close()
    subscription = null
}

function isNetwork(e: unknown): boolean {
    return e instanceof ApiRequestError && e.code === 'network'
}

const JOB_STATE_RANK: Record<Job['state'], number> = {
    queued: 0,
    sending: 1,
    drawing: 2,
    done: 3,
    failed: 3,
    cancelled: 3,
}

/**
 * Inserts or replaces a job, never moving it back to an earlier state: an action's HTTP response
 * can arrive after the event stream has already reported a later state for the same job.
 */
function upsertJob(jobs: Job[], job: Job): Job[] {
    const i = jobs.findIndex((j) => j.id === job.id)
    if (i < 0) return [job, ...jobs]
    const current = jobs[i] as Job
    if (JOB_STATE_RANK[job.state] < JOB_STATE_RANK[current.state]) return jobs
    const next = jobs.slice()
    next[i] = job
    return next
}

const FINISHED: Job['state'][] = ['done', 'failed', 'cancelled']

/**
 * Combines a fetched job list with what the store already holds: events and action responses can be
 * newer than the snapshot. A newer state wins; an unfinished job the snapshot lacks (submitted while the
 * fetch was in flight, i.e. not in `knownBefore`) is kept, while one that was already known is gone from the
 * server (restarted) and dropped; a finished one it lacks (pruned by the server) is dropped.
 */
export function mergeJobs(snapshot: Job[], current: Job[], knownBefore?: ReadonlySet<string>): Job[] {
    const byId = new Map(current.map((j) => [j.id, j]))
    const merged = snapshot.map((j) => {
        const c = byId.get(j.id)
        return c && JOB_STATE_RANK[c.state] > JOB_STATE_RANK[j.state] ? c : j
    })
    const known = new Set(snapshot.map((j) => j.id))
    for (const c of current)
        if (!known.has(c.id) && !FINISHED.includes(c.state) && !knownBefore?.has(c.id)) merged.push(c)
    return merged.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
}

export const useServer = create<ServerState>()((set, get) => {
    const live = (gen: number) => gen === generation

    function goOffline(gen: number) {
        if (!live(gen)) return
        stopEvents()
        set({ connection: 'offline' })
        if (pollTimer === null) schedulePoll(gen)
    }

    function schedulePoll(gen: number) {
        pollTimer = setTimeout(() => {
            pollTimer = null
            void poll(gen)
        }, POLL_MS)
    }

    async function poll(gen: number) {
        const client = get().client
        if (!live(gen) || !client) return
        try {
            await client.health()
        } catch {
            if (live(gen)) schedulePoll(gen)
            return
        }
        if (!live(gen)) return
        await goOnline(gen, client)
    }

    /** Loads everything; on success marks online and subscribes to events. */
    async function goOnline(gen: number, client: ApiClient) {
        try {
            await get().refresh()
        } catch (e) {
            if (!live(gen)) return
            if (isNetwork(e)) return goOffline(gen)
            // Reachable but a request failed: stay usable, the next event or action will retry.
        }
        if (!live(gen)) return
        stopPolling()
        set({ connection: 'online' })
        subscribe(gen, client)
    }

    function subscribe(gen: number, client: ApiClient) {
        stopEvents()
        subscription = client.events({
            onEvent: (e) => {
                if (live(gen)) applyEvent(e)
            },
            onOpen: () => {
                if (!live(gen)) return
                // Every open refetches: events sent before the socket opened are not replayed.
                get()
                    .refresh()
                    .catch((e: unknown) => {
                        if (isNetwork(e)) goOffline(gen)
                    })
            },
            onClose: () => {
                if (!live(gen)) return
                // Either the server died or the socket blipped; one health check tells which.
                client.health().catch((e: unknown) => {
                    if (isNetwork(e)) goOffline(gen)
                })
            },
        })
    }

    function applyEvent(e: ServerEvent) {
        switch (e.type) {
            case 'jobUpdated':
                set((s) => {
                    const progress = { ...s.progress }
                    if (FINISHED.includes(e.job.state)) delete progress[e.job.id]
                    return {
                        jobs: { ...s.jobs, [e.job.plotterId]: upsertJob(s.jobs[e.job.plotterId] ?? [], e.job) },
                        progress,
                    }
                })
                break
            case 'progress':
                set((s) => ({
                    progress: { ...s.progress, [e.jobId]: { bytesSent: e.bytesSent, bytesTotal: e.bytesTotal } },
                }))
                break
            case 'statusChanged':
                set((s) => ({ status: { ...s.status, [e.status.plotterId]: e.status } }))
                break
        }
    }

    /** Runs an API call; a network failure flips the store offline. Always rethrows. */
    async function act<T>(fn: (client: ApiClient) => Promise<T>): Promise<T> {
        const client = get().client
        if (!client) throw new Error('Not connected to a print server.')
        const gen = generation
        try {
            return await fn(client)
        } catch (e) {
            if (isNetwork(e)) goOffline(gen)
            throw e
        }
    }

    return {
        ...emptyData,

        async connect(info, client) {
            generation += 1
            const gen = generation
            stopPolling()
            stopEvents()
            set({ ...emptyData, info, client, connection: 'connecting' })
            await goOnline(gen, client)
        },

        disconnect() {
            generation += 1
            stopPolling()
            stopEvents()
        },

        async refresh() {
            const client = get().client
            if (!client) return
            const gen = generation
            const knownBefore = new Set(Object.values(get().jobs).flatMap((js) => js.map((j) => j.id)))
            const [profiles, plotters] = await Promise.all([client.profiles(), client.plotters()])
            const status: Record<string, PlotterStatus> = {}
            const jobs: Record<string, Job[]> = {}
            await Promise.all(
                plotters.map(async (p) => {
                    try {
                        const [st, js] = await Promise.all([client.status(p.id), client.jobs(p.id)])
                        status[p.id] = st
                        jobs[p.id] = js
                    } catch (e) {
                        if (isNetwork(e)) throw e
                        // One plotter failing must not hide the others.
                    }
                })
            )
            if (!live(gen)) return
            set((s) => ({
                profiles,
                plotters,
                status,
                jobs: Object.fromEntries(
                    Object.entries(jobs).map(([id, js]) => [id, mergeJobs(js, s.jobs[id] ?? [], knownBefore)])
                ),
                selectedId:
                    s.selectedId && plotters.some((p) => p.id === s.selectedId)
                        ? s.selectedId
                        : (plotters[0]?.id ?? null),
            }))
        },

        select: (id) => set({ selectedId: id }),

        async createPlotter(p) {
            const created = await act((c) => c.createPlotter(p))
            set((s) => ({
                plotters: [...s.plotters.filter((x) => x.id !== created.id), created],
                selectedId: s.selectedId ?? created.id,
            }))
            return created
        },

        async savePlotter(p) {
            const saved = await act((c) => c.updatePlotter(p))
            set((s) => ({ plotters: s.plotters.map((x) => (x.id === saved.id ? saved : x)) }))
            return saved
        },

        async deletePlotter(id) {
            await act((c) => c.deletePlotter(id))
            set((s) => {
                const plotters = s.plotters.filter((x) => x.id !== id)
                const status = { ...s.status }
                const jobs = { ...s.jobs }
                delete status[id]
                delete jobs[id]
                return {
                    plotters,
                    status,
                    jobs,
                    selectedId: s.selectedId === id ? (plotters[0]?.id ?? null) : s.selectedId,
                }
            })
        },

        async control(id, req) {
            const res = await act((c) => c.control(id, req))
            if (res.type === 'moved') {
                const position = res.position
                set((s) => {
                    const cur = s.status[id]
                    return cur ? { status: { ...s.status, [id]: { ...cur, position } } } : {}
                })
            } else if (res.type === 'probed') {
                const { identity, limits, paperMode } = res
                set((s) => {
                    const cur = s.status[id]
                    return cur ? { status: { ...s.status, [id]: { ...cur, identity, limits, paperMode } } } : {}
                })
            }
            return res
        },

        async submitJob(id, job) {
            const created = await act((c) => c.submitJob(id, job))
            set((s) => ({ jobs: { ...s.jobs, [id]: upsertJob(s.jobs[id] ?? [], created) } }))
            return created
        },

        async cancelJob(id, jobId) {
            const job = await act((c) => c.cancelJob(id, jobId))
            set((s) => ({ jobs: { ...s.jobs, [id]: upsertJob(s.jobs[id] ?? [], job) } }))
            return job
        },
    }
})

/** Test helper: tears down timers/subscriptions and restores the initial state. */
export function resetServerStore() {
    useServer.getState().disconnect()
    useServer.setState({ ...emptyData })
}

export function selectedPlotter(s: ServerState): PlotterInstance | null {
    return s.plotters.find((p) => p.id === s.selectedId) ?? null
}

export function profileFor(s: ServerState, instance: PlotterInstance | null): PlotterProfile | null {
    if (!instance) return null
    return s.profiles.find((p) => p.id === instance.profile) ?? null
}

export function activeJob(s: ServerState, plotterId: string): Job | null {
    return (s.jobs[plotterId] ?? []).find((j) => j.state === 'sending' || j.state === 'drawing') ?? null
}

export function calibrationFor(instance: PlotterInstance | null, paperMode: string | null): Calibration | null {
    if (!instance || paperMode === null) return null
    return instance.calibrations.find((c) => c.paperMode === paperMode) ?? null
}

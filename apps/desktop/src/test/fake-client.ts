import {
    ApiRequestError,
    type ApiClient,
    type ControlRequest,
    type ControlResponse,
    type EventHandlers,
    type Health,
    type Job,
    type NewJob,
    type PlotterInstance,
    type PlotterProfile,
    type PlotterStatus,
    type SerialPortInfo,
    type ServerEvent,
} from '@xpen/api-client'

export function fakeProfile(): PlotterProfile {
    return {
        id: 'sekonic',
        name: 'Sekonic-like',
        driver: 'serial',
        language: 'hpgl',
        unitsPerMm: 40,
        bufferSize: 1024,
        pens: 1,
        limits: { type: 'probe' },
        serial: null,
        speed: null,
        capabilities: { penSelect: false, speed: true, force: false, dots: false, queryPosition: true },
        paperModes: [{ id: 'a4', name: 'A4', limits: { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 } }],
    } as unknown as PlotterProfile
}

export function fakePlotter(over: Partial<PlotterInstance> = {}): PlotterInstance {
    return {
        id: 'spl450',
        name: 'SPL-450',
        profile: 'sekonic',
        connection: { kind: 'serial', port: '/dev/null', baud: null },
        defaultSpeed: null,
        pens: [],
        calibrations: [{ paperMode: 'a4', matrix: [40, 0, 0, 0, 40, 0], createdAt: '2026-01-01T00:00:00Z' }],
        ...over,
    } as unknown as PlotterInstance
}

export function fakeStatus(over: Partial<PlotterStatus> = {}): PlotterStatus {
    return {
        plotterId: 'spl450',
        portOpen: true,
        identity: null,
        limits: null,
        paperMode: 'a4',
        position: null,
        activeJob: null,
        queued: 0,
        lastError: null,
        ...over,
    }
}

export function fakeJob(over: Partial<Job> = {}): Job {
    return {
        id: 'j1',
        plotterId: 'spl450',
        name: 'job',
        language: 'hpgl',
        bytes: 100,
        bytesSent: 0,
        stats: null,
        state: 'queued',
        error: null,
        createdAt: '2026-01-01T00:00:00Z',
        startedAt: null,
        finishedAt: null,
        ...over,
    } as Job
}

/** In-memory ApiClient. Tests flip `down`/`failNext`, read `calls`, and drive the event stream by hand. */
export class FakeClient implements ApiClient {
    readonly baseUrl = 'http://fake'
    profilesData: PlotterProfile[] = [fakeProfile()]
    plottersData: PlotterInstance[] = [fakePlotter()]
    statusData: Record<string, PlotterStatus> = { spl450: fakeStatus() }
    jobsData: Record<string, Job[]> = { spl450: [] }
    controlResponse: ControlResponse = { type: 'ok' }
    /** When true every request rejects with a network ApiRequestError. */
    down = false
    /** Errors thrown (once each, in order) by the next mutating call. */
    failNext: unknown[] = []
    calls: Record<string, number> = {}
    handlers: EventHandlers | null = null
    closeCount = 0
    lastControl: { id: string; req: ControlRequest } | null = null
    lastJob: { id: string; job: NewJob } | null = null
    lastCancel: { id: string; jobId: string } | null = null
    /** Every control request, in order, recorded as soon as it is sent. */
    controlLog: ControlRequest[] = []
    /** When true, `control` does not answer until `releaseControls()`. */
    holdControls = false
    private heldControls: (() => void)[] = []

    private enter(name: string) {
        this.calls[name] = (this.calls[name] ?? 0) + 1
        if (this.down) return Promise.reject(new ApiRequestError(0, 'network', 'unreachable'))
        return null
    }
    private async call<T>(name: string, fn: () => T): Promise<T> {
        const rejected = this.enter(name)
        if (rejected) return rejected
        if (this.failNext.length > 0) throw this.failNext.shift()
        return fn()
    }

    health = (): Promise<Health> => this.call('health', () => ({ ok: true }) as unknown as Health)
    portsData: SerialPortInfo[] = []
    ports = () => this.call('ports', () => this.portsData)
    profiles = () => this.call('profiles', () => this.profilesData)
    plotters = () => this.call('plotters', () => this.plottersData)
    createPlotter = (p: PlotterInstance) =>
        this.call('createPlotter', () => {
            this.plottersData = [...this.plottersData, p]
            return p
        })
    updatePlotter = (p: PlotterInstance) =>
        this.call('updatePlotter', () => {
            this.plottersData = this.plottersData.map((x) => (x.id === p.id ? p : x))
            return p
        })
    deletePlotter = (id: string) =>
        this.call('deletePlotter', () => {
            this.plottersData = this.plottersData.filter((x) => x.id !== id)
        })
    status = (id: string) => this.call('status', () => this.statusData[id] ?? fakeStatus({ plotterId: id }))
    jobs = (id: string) => this.call('jobs', () => this.jobsData[id] ?? [])
    private submitted: Record<string, number> = {}
    /** Like the server, every submission gets its own id: `job-<name>`, then `job-<name>-2`, `job-<name>-3`, … */
    submitJob = (id: string, job: NewJob) => {
        this.lastJob = { id, job }
        return this.call('submitJob', () => {
            const n = (this.submitted[job.name] = (this.submitted[job.name] ?? 0) + 1)
            const jobId = n === 1 ? `job-${job.name}` : `job-${job.name}-${n}`
            return fakeJob({ id: jobId, plotterId: id, name: job.name })
        })
    }
    cancelJob = (id: string, jobId: string) => {
        this.lastCancel = { id, jobId }
        return this.call('cancelJob', () => fakeJob({ id: jobId, plotterId: id, state: 'cancelled' } as Partial<Job>))
    }
    control = async (id: string, req: ControlRequest) => {
        this.lastControl = { id, req }
        this.controlLog.push(req)
        if (this.holdControls) await new Promise<void>((resolve) => this.heldControls.push(resolve))
        return this.call('control', () => this.controlResponse)
    }
    /** Lets every held control request answer. */
    releaseControls() {
        const held = this.heldControls
        this.heldControls = []
        held.forEach((resolve) => resolve())
    }
    events = (handlers: EventHandlers) => {
        this.handlers = handlers
        this.calls.events = (this.calls.events ?? 0) + 1
        return {
            close: () => {
                this.closeCount += 1
                if (this.handlers === handlers) this.handlers = null
            },
        }
    }

    /** Delivers a server event to the subscriber. */
    emit(e: ServerEvent) {
        this.handlers?.onEvent(e)
    }
    openStream() {
        this.handlers?.onOpen?.()
    }
    closeStream() {
        this.handlers?.onClose?.()
    }
}

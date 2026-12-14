import { connectEvents } from './events'
import type { EventHandlers, EventSubscription, WebSocketCtor } from './events'
import type {
    ControlRequest,
    ControlResponse,
    Health,
    Job,
    NewJob,
    PlotterInstance,
    PlotterProfile,
    PlotterStatus,
    SerialPortInfo,
} from './types'

export class ApiRequestError extends Error {
    readonly status: number
    readonly code: string
    constructor(status: number, code: string, message: string) {
        super(message)
        this.name = 'ApiRequestError'
        this.status = status
        this.code = code
    }
}

export interface ApiClientOptions {
    baseUrl: string
    fetch?: typeof fetch
    WebSocket?: WebSocketCtor
}

export interface ApiClient {
    readonly baseUrl: string
    health(opts?: { timeoutMs?: number }): Promise<Health>
    ports(): Promise<SerialPortInfo[]>
    profiles(): Promise<PlotterProfile[]>
    plotters(): Promise<PlotterInstance[]>
    createPlotter(p: PlotterInstance): Promise<PlotterInstance>
    updatePlotter(p: PlotterInstance): Promise<PlotterInstance>
    deletePlotter(id: string): Promise<void>
    status(id: string): Promise<PlotterStatus>
    jobs(id: string): Promise<Job[]>
    submitJob(id: string, job: NewJob): Promise<Job>
    cancelJob(id: string, jobId: string): Promise<Job>
    control(id: string, req: ControlRequest): Promise<ControlResponse>
    events(handlers: EventHandlers): EventSubscription
}

const DEFAULT_HEALTH_TIMEOUT_MS = 1500

async function toError(res: Response): Promise<ApiRequestError> {
    const text = await res.text().catch(() => '')
    try {
        const body = JSON.parse(text) as { code?: unknown; message?: unknown }
        if (typeof body.code === 'string' && typeof body.message === 'string') {
            return new ApiRequestError(res.status, body.code, body.message)
        }
    } catch {
        // not JSON, fall through
    }
    const message = text || res.statusText || `HTTP ${res.status}`
    return new ApiRequestError(res.status, `http_${res.status}`, message)
}

export function createApiClient(opts: ApiClientOptions): ApiClient {
    const baseUrl = opts.baseUrl.replace(/\/+$/, '')
    const fetchFn = opts.fetch ?? ((...args) => globalThis.fetch(...args))

    async function request<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
        const init: RequestInit = { method }
        if (body !== undefined) {
            init.headers = { 'content-type': 'application/json' }
            init.body = JSON.stringify(body)
        }
        const controller = timeoutMs !== undefined ? new AbortController() : null
        const timer = controller && timeoutMs !== undefined ? setTimeout(() => controller.abort(), timeoutMs) : null
        if (controller) init.signal = controller.signal
        try {
            let res: Response
            try {
                res = await fetchFn(`${baseUrl}${path}`, init)
            } catch (e) {
                const msg = e instanceof Error ? e.message : String(e)
                throw new ApiRequestError(0, 'network', msg)
            }
            if (!res.ok) throw await toError(res)
            if (res.status === 204) return undefined as T
            return (await res.json()) as T
        } finally {
            if (timer !== null) clearTimeout(timer)
        }
    }

    const plotter = (id: string) => `/api/plotters/${encodeURIComponent(id)}`

    return {
        baseUrl,
        health: (o) => request('GET', '/api/health', undefined, o?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS),
        ports: () => request('GET', '/api/ports'),
        profiles: () => request('GET', '/api/profiles'),
        plotters: () => request('GET', '/api/plotters'),
        createPlotter: (p) => request('POST', '/api/plotters', p),
        updatePlotter: (p) => request('PUT', plotter(p.id), p),
        deletePlotter: (id) => request('DELETE', plotter(id)),
        status: (id) => request('GET', `${plotter(id)}/status`),
        jobs: (id) => request('GET', `${plotter(id)}/jobs`),
        submitJob: (id, job) => request('POST', `${plotter(id)}/jobs`, job),
        cancelJob: (id, jobId) => request('DELETE', `${plotter(id)}/jobs/${encodeURIComponent(jobId)}`),
        control: (id, req) => request('POST', `${plotter(id)}/control`, req),
        events: (handlers) => {
            const WS = opts.WebSocket ?? (globalThis.WebSocket as unknown as WebSocketCtor)
            return connectEvents(`${baseUrl.replace(/^http/, 'ws')}/api/events`, handlers, WS)
        },
    }
}

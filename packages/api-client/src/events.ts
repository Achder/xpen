import type { ServerEvent } from './types'

export interface WebSocketLike {
    onopen: ((ev: unknown) => void) | null
    onclose: ((ev: unknown) => void) | null
    onmessage: ((ev: { data: unknown }) => void) | null
    onerror: ((ev: unknown) => void) | null
    close(): void
}
export type WebSocketCtor = new (url: string) => WebSocketLike

export interface EventHandlers {
    onEvent(e: ServerEvent): void
    onOpen?(): void
    onClose?(): void
}
export interface EventSubscription {
    close(): void
}

const BACKOFF_MS = [500, 1000, 2000, 4000, 5000]

/** Connects to the event stream and reconnects with capped backoff until closed. */
export function connectEvents(url: string, handlers: EventHandlers, WebSocket: WebSocketCtor): EventSubscription {
    let socket: WebSocketLike | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempt = 0
    let closed = false

    const connect = () => {
        timer = null
        const ws = new WebSocket(url)
        socket = ws
        ws.onopen = () => {
            attempt = 0
            handlers.onOpen?.()
        }
        ws.onmessage = (ev) => {
            if (typeof ev.data !== 'string') return
            let parsed: ServerEvent
            try {
                parsed = JSON.parse(ev.data) as ServerEvent
            } catch {
                return
            }
            handlers.onEvent(parsed)
        }
        ws.onerror = () => {}
        ws.onclose = () => {
            if (socket !== ws) return
            socket = null
            handlers.onClose?.()
            if (closed) return
            const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]
            attempt += 1
            timer = setTimeout(connect, delay)
        }
    }

    connect()

    return {
        close() {
            closed = true
            if (timer !== null) clearTimeout(timer)
            timer = null
            socket?.close()
        },
    }
}

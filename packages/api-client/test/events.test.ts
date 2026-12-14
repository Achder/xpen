import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { WebSocketLike } from '../src/events'
import { connectEvents } from '../src/events'
import { createApiClient } from '../src/client'
import type { ServerEvent } from '../src/types'

class FakeWebSocket implements WebSocketLike {
    static instances: FakeWebSocket[] = []
    onopen: ((ev: unknown) => void) | null = null
    onclose: ((ev: unknown) => void) | null = null
    onmessage: ((ev: { data: unknown }) => void) | null = null
    onerror: ((ev: unknown) => void) | null = null
    closed = false
    constructor(public url: string) {
        FakeWebSocket.instances.push(this)
    }
    close() {
        this.closed = true
    }
}

beforeEach(() => {
    FakeWebSocket.instances = []
    vi.useFakeTimers()
})
afterEach(() => {
    vi.useRealTimers()
})

const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]

test('connects to ws url derived from base', () => {
    const client = createApiClient({ baseUrl: 'http://127.0.0.1:7475', WebSocket: FakeWebSocket })
    client.events({ onEvent: vi.fn() })
    expect(FakeWebSocket.instances.map((i) => i.url)).toEqual(['ws://127.0.0.1:7475/api/events'])
    const secure = createApiClient({ baseUrl: 'https://pi.local/', WebSocket: FakeWebSocket })
    secure.events({ onEvent: vi.fn() })
    expect(last().url).toBe('wss://pi.local/api/events')
})

test('parses messages and ignores malformed ones', () => {
    const onEvent = vi.fn()
    connectEvents('ws://x/api/events', { onEvent }, FakeWebSocket)
    const event: ServerEvent = {
        type: 'progress',
        plotterId: 'p',
        jobId: 'j',
        bytesSent: 1,
        bytesTotal: 2,
        bufferFree: 3,
    }
    last().onmessage?.({ data: JSON.stringify(event) })
    expect(onEvent).toHaveBeenCalledWith(event)
    expect(() => last().onmessage?.({ data: 'nope' })).not.toThrow()
    expect(onEvent).toHaveBeenCalledTimes(1)
})

test('reconnects with backoff 500, 1000, 2000, 4000, 5000 (capped)', () => {
    connectEvents('ws://x', { onEvent: vi.fn() }, FakeWebSocket)
    for (const delay of [500, 1000, 2000, 4000, 5000, 5000]) {
        const count = FakeWebSocket.instances.length
        last().onclose?.({})
        vi.advanceTimersByTime(delay - 1)
        expect(FakeWebSocket.instances.length).toBe(count)
        vi.advanceTimersByTime(1)
        expect(FakeWebSocket.instances.length).toBe(count + 1)
    }
})

test('resets the backoff after a successful open and calls onOpen on every open', () => {
    const onOpen = vi.fn()
    const onClose = vi.fn()
    connectEvents('ws://x', { onEvent: vi.fn(), onOpen, onClose }, FakeWebSocket)
    last().onclose?.({})
    vi.advanceTimersByTime(500)
    last().onclose?.({})
    vi.advanceTimersByTime(1000)
    last().onopen?.({})
    expect(onOpen).toHaveBeenCalledTimes(1)
    last().onclose?.({})
    expect(onClose).toHaveBeenCalledTimes(3)
    const count = FakeWebSocket.instances.length
    vi.advanceTimersByTime(500)
    expect(FakeWebSocket.instances.length).toBe(count + 1)
    last().onopen?.({})
    expect(onOpen).toHaveBeenCalledTimes(2)
})

test('close() stops reconnecting and closes the socket', () => {
    const sub = connectEvents('ws://x', { onEvent: vi.fn() }, FakeWebSocket)
    const ws = last()
    sub.close()
    expect(ws.closed).toBe(true)
    ws.onclose?.({})
    vi.advanceTimersByTime(10000)
    expect(FakeWebSocket.instances.length).toBe(1)

    const sub2 = connectEvents('ws://x', { onEvent: vi.fn() }, FakeWebSocket)
    last().onclose?.({})
    sub2.close()
    vi.advanceTimersByTime(10000)
    expect(FakeWebSocket.instances.length).toBe(2)
})

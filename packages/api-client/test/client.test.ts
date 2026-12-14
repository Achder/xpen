import { afterEach, describe, expect, test, vi } from 'vitest'
import type { PlotterInstance } from '../src/types'
import { ApiRequestError, createApiClient } from '../src/client'

type Call = [string, RequestInit | undefined]

function setup(respond: (url: string, init?: RequestInit) => Promise<Response> | Response) {
    const calls: Call[] = []
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calls.push([String(url), init])
        return respond(String(url), init)
    })
    const client = createApiClient({
        baseUrl: 'http://127.0.0.1:7475/',
        fetch: fetchFn as unknown as typeof fetch,
    })
    return { client, calls }
}

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
    vi.useRealTimers()
})

describe('api client', () => {
    test('trims a trailing slash and GETs health', async () => {
        const { client, calls } = setup(() => json({ ok: true, version: '0.1.0' }))
        await expect(client.health()).resolves.toEqual({ ok: true, version: '0.1.0' })
        expect(calls[0][0]).toBe('http://127.0.0.1:7475/api/health')
        expect(client.baseUrl).toBe('http://127.0.0.1:7475')
    })

    test('createPlotter POSTs JSON', async () => {
        const instance = { id: 'spl450' } as unknown as PlotterInstance
        const { client, calls } = setup(() => json(instance, 201))
        await expect(client.createPlotter(instance)).resolves.toEqual(instance)
        const [url, init] = calls[0]
        expect(url).toBe('http://127.0.0.1:7475/api/plotters')
        expect(init?.method).toBe('POST')
        expect(new Headers(init?.headers).get('content-type')).toBe('application/json')
        expect(JSON.parse(init?.body as string)).toEqual(instance)
    })

    test('encodes path ids and uses the right verbs', async () => {
        const { client, calls } = setup(() => json({}))
        await client.status('a/b')
        await client.cancelJob('a b', 'j1')
        expect(calls[0][0]).toBe('http://127.0.0.1:7475/api/plotters/a%2Fb/status')
        expect(calls[1][0]).toBe('http://127.0.0.1:7475/api/plotters/a%20b/jobs/j1')
        expect(calls[1][1]?.method).toBe('DELETE')
    })

    test('maps an ApiError body to ApiRequestError', async () => {
        const { client } = setup(() => json({ code: 'busy', message: 'plotter is busy' }, 409))
        const err = await client.jobs('x').catch((e: unknown) => e)
        expect(err).toBeInstanceOf(ApiRequestError)
        expect(err).toMatchObject({
            name: 'ApiRequestError',
            status: 409,
            code: 'busy',
            message: 'plotter is busy',
        })
    })

    test('non-JSON error body falls back to http_<status>', async () => {
        const { client } = setup(() => new Response('boom', { status: 500 }))
        await expect(client.ports()).rejects.toMatchObject({
            status: 500,
            code: 'http_500',
            message: 'boom',
        })
        const empty = setup(() => new Response('', { status: 500 }))
        await expect(empty.client.ports()).rejects.toMatchObject({
            status: 500,
            code: 'http_500',
            message: 'HTTP 500',
        })
    })

    test('network failure becomes code network', async () => {
        const { client } = setup(() => Promise.reject(new TypeError('fetch failed')))
        await expect(client.profiles()).rejects.toMatchObject({ status: 0, code: 'network' })
    })

    test('health aborts after timeoutMs', async () => {
        vi.useFakeTimers()
        const { client } = setup(
            (_url, init) =>
                new Promise<Response>((_res, rej) => {
                    init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
                })
        )
        const p = client.health().catch((e: unknown) => e)
        await vi.advanceTimersByTimeAsync(1500)
        const err = await p
        expect(err).toBeInstanceOf(ApiRequestError)
        expect(err).toMatchObject({ status: 0, code: 'network' })
    })

    test('deletePlotter resolves undefined on 204', async () => {
        const { client, calls } = setup(() => new Response(null, { status: 204 }))
        await expect(client.deletePlotter('p1')).resolves.toBeUndefined()
        expect(calls[0][1]?.method).toBe('DELETE')
    })

    test('control posts the request and returns the response', async () => {
        const { client, calls } = setup(() => json({ type: 'ok' }))
        const res = await client.control('spl450', { type: 'moveBy', dx: 40, dy: 0 })
        expect(res).toEqual({ type: 'ok' })
        expect(calls[0][0]).toBe('http://127.0.0.1:7475/api/plotters/spl450/control')
        expect(calls[0][1]?.method).toBe('POST')
        expect(calls[0][1]?.body).toBe('{"type":"moveBy","dx":40,"dy":0}')
    })
})

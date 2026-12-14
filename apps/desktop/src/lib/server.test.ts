import { expect, test, vi } from 'vitest'
import { DEFAULT_SERVER_URL, normalizeServerUrl, resolveServer, startupServerUrl, type ResolveDeps } from './server'

function deps(over: Partial<ResolveDeps> = {}): ResolveDeps {
    return {
        configuredUrl: null,
        isTauri: false,
        probe: vi.fn(() => Promise.resolve(false)),
        startEmbedded: vi.fn(() => Promise.resolve({ url: 'http://127.0.0.1:52011', simulate: true })),
        ...over,
    }
}

test('configured url attaches without probing', async () => {
    const d = deps({ configuredUrl: 'http://pi.local:7475' })
    expect(await resolveServer(d)).toEqual({ url: 'http://pi.local:7475', embedded: false, simulate: false })
    expect(d.probe).not.toHaveBeenCalled()
})

test('local server answering is attached', async () => {
    const d = deps({ probe: vi.fn(() => Promise.resolve(true)), isTauri: true })
    expect(await resolveServer(d)).toEqual({ url: DEFAULT_SERVER_URL, embedded: false, simulate: false })
    expect(d.probe).toHaveBeenCalledWith(DEFAULT_SERVER_URL)
    expect(d.startEmbedded).not.toHaveBeenCalled()
})

test('no local server in Tauri starts the embedded one', async () => {
    expect(await resolveServer(deps({ isTauri: true }))).toEqual({
        url: 'http://127.0.0.1:52011',
        embedded: true,
        simulate: true,
    })
})

test('no local server in a browser attaches the default', async () => {
    const d = deps()
    expect(await resolveServer(d)).toEqual({ url: DEFAULT_SERVER_URL, embedded: false, simulate: false })
    expect(d.startEmbedded).not.toHaveBeenCalled()
})

test('a failing embedded start falls back to the default url with the error', async () => {
    const d = deps({
        isTauri: true,
        startEmbedded: vi.fn(() => Promise.reject('bind 127.0.0.1:7475: address in use')),
    })
    expect(await resolveServer(d)).toEqual({
        url: DEFAULT_SERVER_URL,
        embedded: false,
        simulate: false,
        error: 'bind 127.0.0.1:7475: address in use',
    })
})

test.each([
    ['raspberrypi.local', 'http://raspberrypi.local:7475'],
    ['  raspberrypi.local:7475 ', 'http://raspberrypi.local:7475'],
    ['http://10.0.0.5:8000/', 'http://10.0.0.5:8000'],
    ['https://pi.lan', 'https://pi.lan:7475'],
    ['http://pi.lan:7475/api/health', 'http://pi.lan:7475'],
])('normalizeServerUrl(%j) → %j', (input, expected) => {
    expect(normalizeServerUrl(input)).toBe(expected)
})

test.each(['', '   ', 'ftp://pi.lan', 'http://', 'not a host'])('normalizeServerUrl(%j) → null', (input) => {
    expect(normalizeServerUrl(input)).toBeNull()
})

test('the query parameter wins over the stored address', () => {
    expect(startupServerUrl('?server=http://a:1', 'http://b:2')).toBe('http://a:1')
    expect(startupServerUrl('', 'http://b:2')).toBe('http://b:2')
    expect(startupServerUrl('', null)).toBeNull()
})

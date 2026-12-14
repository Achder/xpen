import { afterEach, expect, test, vi } from 'vitest'
import { loadServerUrl, saveServerUrl, settingsStorage } from './storage'

afterEach(() => vi.restoreAllMocks())

test('round-trips through localStorage outside Tauri', async () => {
    const s = settingsStorage()
    await s.setItem('k', 'v')
    expect(await s.getItem('k')).toBe('v')
    await s.removeItem('k')
    expect(await s.getItem('k')).toBeNull()
})

test('swallows storage failures', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked')
    })
    const s = settingsStorage()
    expect(await s.getItem('k')).toBeNull()
    await expect(s.setItem('k', 'v')).resolves.toBeUndefined()
})

test('saves, loads and clears the server address', async () => {
    await saveServerUrl('http://pi:7475')
    expect(await loadServerUrl()).toBe('http://pi:7475')
    await saveServerUrl(null)
    expect(await loadServerUrl()).toBeNull()
})

test('a stored non-string server address loads as null', async () => {
    localStorage.setItem('xpen-server-url', '{"x":1}')
    expect(await loadServerUrl()).toBeNull()
    localStorage.removeItem('xpen-server-url')
})

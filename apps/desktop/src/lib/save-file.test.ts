import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const isTauri = vi.hoisted(() => vi.fn())
const save = vi.hoisted(() => vi.fn())
const writeTextFile = vi.hoisted(() => vi.fn())
const writeFile = vi.hoisted(() => vi.fn())
vi.mock('./platform', () => ({ isTauri }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeTextFile, writeFile }))

import { exportFileName, saveFile } from './save-file'

const filter = { name: 'HPGL', extensions: ['hpgl', 'plt'] }

beforeEach(() => {
    vi.resetAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

test('exportFileName slugs the tool name and stamps local time', () => {
    const now = new Date(2026, 10, 19, 9, 5)
    expect(exportFileName('Wordy', 'svg', now)).toBe('wordy-2026-11-19-0905.svg')
    expect(exportFileName('Grid / Import', 'png', now)).toBe('grid-import-2026-11-19-0905.png')
    expect(exportFileName('***', 'hpgl', now)).toBe('xpen-2026-11-19-0905.hpgl')
})

test('Tauri: a cancelled dialog writes nothing', async () => {
    isTauri.mockReturnValue(true)
    save.mockResolvedValue(null)
    expect(await saveFile({ suggestedName: 'art.hpgl', filter, data: 'IN;' })).toEqual({ status: 'cancelled' })
    expect(writeTextFile).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
})

test('Tauri: writes text to the chosen path', async () => {
    isTauri.mockReturnValue(true)
    save.mockResolvedValue('/Users/x/art.hpgl')
    expect(await saveFile({ suggestedName: 'art.hpgl', filter, data: 'IN;' })).toEqual({
        status: 'saved',
        name: 'art.hpgl',
    })
    expect(save).toHaveBeenCalledWith({ defaultPath: 'art.hpgl', filters: [filter] })
    expect(writeTextFile).toHaveBeenCalledWith('/Users/x/art.hpgl', 'IN;')
})

test('Tauri: writes a Blob as bytes', async () => {
    isTauri.mockReturnValue(true)
    save.mockResolvedValue('/Users/x/art.png')
    await saveFile({
        suggestedName: 'art.png',
        filter: { name: 'PNG', extensions: ['png'] },
        data: new Blob([new Uint8Array([1, 2, 3])]),
    })
    expect(writeFile).toHaveBeenCalledTimes(1)
    const [path, bytes] = writeFile.mock.calls[0] as [string, Uint8Array]
    expect(path).toBe('/Users/x/art.png')
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(Array.from(bytes)).toEqual([1, 2, 3])
})

test('browser: clicks a download anchor', async () => {
    isTauri.mockReturnValue(false)
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() })
    const downloads: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download)
    })
    expect(await saveFile({ suggestedName: 'art.svg', filter, data: '<svg/>' })).toEqual({
        status: 'saved',
        name: 'art.svg',
    })
    expect(click).toHaveBeenCalledTimes(1)
    expect(downloads).toEqual(['art.svg'])
    click.mockRestore()
})

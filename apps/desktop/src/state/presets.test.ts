import { beforeEach, expect, test } from 'vitest'
import { presetName, resetPresetsStore, usePresets } from './presets'

beforeEach(() => {
    localStorage.clear()
    resetPresetsStore()
})

const names = () => (usePresets.getState().presets.grid ?? []).map((p) => p.name)

test('presetName trims and collapses whitespace', () => {
    expect(presetName('  Soft   waves ')).toBe('Soft waves')
})

test('presetName rejects empty and over-long names', () => {
    expect(presetName('')).toBeNull()
    expect(presetName('   ')).toBeNull()
    expect(presetName('x'.repeat(41))).toBeNull()
    expect(presetName('x'.repeat(40))).toBe('x'.repeat(40))
})

test('names are sorted, replaced case-insensitively, and removable', () => {
    const { save, remove } = usePresets.getState()
    save('grid', 'B', { a: 1 })
    save('grid', 'a', { a: 2 })
    expect(names()).toEqual(['a', 'B'])
    save('grid', 'b', { a: 3 })
    expect(usePresets.getState().presets.grid.filter((p) => p.name === 'b')).toHaveLength(1)
    expect(names()).toEqual(['a', 'b'])
    expect(usePresets.getState().presets.grid[1].params).toEqual({ a: 3 })
    remove('grid', 'a')
    expect(names()).toEqual(['b'])
})

test('hydrating keeps only well-formed entries', async () => {
    localStorage.setItem(
        'xpen-presets',
        JSON.stringify({
            state: { presets: { grid: [{ name: 1 }, { name: 'ok', params: {} }], x: 'junk' } },
            version: 1,
        })
    )
    await usePresets.persist.rehydrate()
    expect(usePresets.getState().presets).toEqual({ grid: [{ name: 'ok', params: {} }] })
})

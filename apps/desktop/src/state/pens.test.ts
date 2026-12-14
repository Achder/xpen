import { beforeEach, expect, test } from 'vitest'
import { renderHook } from '@testing-library/react'
import { DEFAULT_PEN } from '@xpen/vector/line-art-svg'
import { fakePlotter } from '../test/fake-client'
import { withPens } from '../screens/plotter/plotter-form'
import { usePens, resolvePens } from './pens'
import { useServer } from './server'
import { useSettings } from './settings'

const initialSettings = useSettings.getInitialState()
const initialServer = useServer.getInitialState()
beforeEach(() => {
    useSettings.setState(initialSettings, true)
    useServer.setState(initialServer, true)
})

const red = { color: '#ff0000', widthMm: 0.5 }

test('resolvePens fills missing slots with the default pen', () => {
    const one = fakePlotter({ pens: [{ slot: 1, ...red }] })
    expect(resolvePens(one)).toEqual([red, ...Array(7).fill(DEFAULT_PEN)])
    expect(resolvePens(null)).toEqual(Array(8).fill(DEFAULT_PEN))
})

test('a pen with no color set draws in black', () => {
    expect(resolvePens(null)[1]).toEqual({ color: '#000000', widthMm: 0.3 })
})

test('withPens round-trips through resolvePens', () => {
    const pens = Array.from({ length: 8 }, (_, i) => ({ color: `#00000${i}`, widthMm: 0.1 + i / 10 }))
    expect(resolvePens(withPens(fakePlotter({ pens: [] }), pens))).toEqual(pens)
})

test('usePens uses the selected plotter and falls back to the last seen set', () => {
    const plotter = fakePlotter({ pens: [{ slot: 2, ...red }] })
    useServer.setState({ plotters: [plotter], selectedId: plotter.id })
    const { result, rerender } = renderHook(() => usePens())
    expect(result.current[1]).toEqual(red)
    expect(useSettings.getState().lastPens[1]).toEqual(red)
    useServer.setState({ plotters: [], selectedId: null })
    rerender()
    expect(result.current[1]).toEqual(red)
})

test('usePens gives 8 defaults with no plotter and nothing cached', () => {
    const { result } = renderHook(() => usePens())
    expect(result.current).toEqual(Array(8).fill(DEFAULT_PEN))
})

test('usePens keeps the same array once it has cached it, so a preview does not draw again', () => {
    const plotter = fakePlotter({ pens: [{ slot: 2, ...red }] })
    useServer.setState({ plotters: [plotter], selectedId: plotter.id })
    const seen = new Set<unknown>()
    const { rerender } = renderHook(() => {
        const pens = usePens()
        seen.add(pens)
        return pens
    })
    rerender()
    expect(useSettings.getState().lastPens[1]).toEqual(red)
    expect(seen.size).toBe(1)
})

test('resolvePens replaces a pen with an unsafe color or a bad width by the default pen', () => {
    const plotter = fakePlotter({
        pens: [
            { slot: 1, color: '#000" onload="x', widthMm: 0.3 },
            { slot: 2, color: '#00ff00', widthMm: -1 },
            { slot: 3, ...red },
        ],
    })
    expect(resolvePens(plotter)).toEqual([DEFAULT_PEN, DEFAULT_PEN, red, ...Array(5).fill(DEFAULT_PEN)])
})

test('a bad persisted lastPens entry is replaced when settings rehydrate', async () => {
    localStorage.setItem(
        'xpen-settings',
        JSON.stringify({ state: { lastPens: [red, { color: '"><script>', widthMm: 0.3 }, null] }, version: 0 })
    )
    await useSettings.persist.rehydrate()
    expect(useSettings.getState().lastPens).toEqual([red, DEFAULT_PEN, DEFAULT_PEN])
    localStorage.removeItem('xpen-settings')
})

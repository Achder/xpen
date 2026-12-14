import { beforeEach, expect, test } from 'vitest'
import { IDENTITY, apply, sheetToDevice } from '@xpen/plot'
import {
    DEFAULT_MARGIN_MM,
    SHEET_PRESETS,
    designCalibration,
    plotterSheet,
    sheetLabel,
    sheetMismatch,
    useSettings,
} from './settings'

const initial = useSettings.getInitialState()
beforeEach(() => useSettings.setState(initial, true))

test('defaults to A4 and 15 mm margin', () => {
    const s = useSettings.getState()
    expect(s.sheet).toEqual({ preset: 'a4', w: 210, h: 297 })
    expect(s.marginMm).toBe(DEFAULT_MARGIN_MM)
    expect(DEFAULT_MARGIN_MM).toBe(15)
})

test('A3 preset sets 297×420 (portrait, as designed); custom rejects non-positive or non-finite sizes', () => {
    useSettings.getState().setSheetPreset('a3')
    expect(useSettings.getState().sheet).toEqual({ preset: 'a3', w: 297, h: 420 })
    useSettings.getState().setSheetPreset('a6')
    expect(useSettings.getState().sheet).toEqual({ preset: 'a6', w: 105, h: 148 })
    useSettings.getState().setCustomSheet(100, 150)
    expect(useSettings.getState().sheet).toEqual({ preset: 'custom', w: 100, h: 150 })
    for (const [w, h] of [
        [0, 10],
        [10, -1],
        [NaN, 10],
        [10, Infinity],
    ]) {
        useSettings.getState().setCustomSheet(w, h)
        expect(useSettings.getState().sheet).toEqual({ preset: 'custom', w: 100, h: 150 })
    }
})

test('margin clamps to >= 0', () => {
    useSettings.getState().setMargin(-4)
    expect(useSettings.getState().marginMm).toBe(0)
    useSettings.getState().setMargin(20)
    expect(useSettings.getState().marginMm).toBe(20)
})

test('sheetMismatch flags a sheet setting that does not fit inside a preset paper mode', () => {
    const a4 = { preset: 'a4' as const, w: 210, h: 297 }
    const a3 = { preset: 'a3' as const, w: 297, h: 420 }
    expect(sheetMismatch('a4', a4)).toBeNull()
    expect(sheetMismatch('a3', a3)).toBeNull()
    expect(sheetMismatch('a4', a3)).toEqual({ expected: 'a4' })
    // Smaller sheets are loaded at the same corner, so they fit.
    expect(sheetMismatch('a3', a4)).toBeNull()
    for (const preset of ['a5', 'a6', 'a7'] as const) {
        expect(sheetMismatch('a4', { preset, ...SHEET_PRESETS[preset] })).toBeNull()
    }
    expect(sheetMismatch('a4', { preset: 'custom', w: 200, h: 297 })).toBeNull()
    expect(sheetMismatch('a4', { preset: 'custom', w: 220, h: 297 })).toEqual({ expected: 'a4' })
    expect(sheetMismatch('a4', { preset: 'custom', w: 210, h: 300 })).toEqual({ expected: 'a4' })
    // Unknown or non-preset paper modes say nothing.
    expect(sheetMismatch(null, a3)).toBeNull()
    expect(sheetMismatch('letter', a3)).toBeNull()
})

test('sheetLabel names presets and spells out custom sizes', () => {
    expect(sheetLabel({ preset: 'a3', w: 297, h: 420 })).toBe('A3')
    expect(sheetLabel({ preset: 'custom', w: 200, h: 300 })).toBe('Custom 200 × 300 mm')
})

test('paperColor defaults to the paper token and rejects non-hex values', () => {
    expect(useSettings.getState().paperColor).toBe('#f7f5f0')
    useSettings.getState().setPaperColor('#112233')
    expect(useSettings.getState().paperColor).toBe('#112233')
    useSettings.getState().setPaperColor('red')
    expect(useSettings.getState().paperColor).toBe('#f7f5f0')
})

test('hydrating a stored landscape A3 sheet gives the portrait A3 preset; custom sheets are kept', async () => {
    const store = (sheet: object) =>
        localStorage.setItem('xpen-settings', JSON.stringify({ state: { sheet }, version: 0 }))
    store({ preset: 'a3', w: 420, h: 297 })
    await useSettings.persist.rehydrate()
    expect(useSettings.getState().sheet).toEqual({ preset: 'a3', w: 297, h: 420 })
    store({ preset: 'custom', w: 297, h: 420 })
    await useSettings.persist.rehydrate()
    expect(useSettings.getState().sheet).toEqual({ preset: 'custom', w: 297, h: 420 })
})

test('A3 is designed portrait and plotted on the landscape A3 sheet, turned a quarter', () => {
    const a3 = { preset: 'a3' as const, w: 297, h: 420 }
    expect(plotterSheet(a3)).toEqual({ preset: 'a3', w: 420, h: 297 })
    // A calibration of 1 unit/mm: device = registration mm on the landscape sheet.
    const toDevice = sheetToDevice(designCalibration(IDENTITY, a3), a3.h)
    // The design's top-left goes to the plotter sheet's bottom-left, its top-right to the top-left.
    expect(apply(toDevice, 0, 0).map(Math.round)).toEqual([0, 0])
    expect(apply(toDevice, 297, 0).map(Math.round)).toEqual([0, 297])
    expect(apply(toDevice, 297, 420).map(Math.round)).toEqual([420, 297])
    expect(apply(toDevice, 0, 420).map(Math.round)).toEqual([420, 0])
    // Other sheets are not turned.
    const a4 = { preset: 'a4' as const, w: 210, h: 297 }
    expect(plotterSheet(a4)).toBe(a4)
    expect(designCalibration(IDENTITY, a4)).toBe(IDENTITY)
})

import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { multiply, type Matrix } from '@xpen/plot'
import { sanitizePen, type PenStyle } from '@xpen/vector/line-art-svg'
import { settingsStorage } from '../lib/storage'

/**
 * ISO 216 portrait sizes, as the artwork is designed. A3 goes on the plotter turned a quarter (see `plotterSheet`);
 * smaller sheets go on the plotter in A4 mode, loaded like A4.
 */
export type PaperSize = 'a3' | 'a4' | 'a5' | 'a6' | 'a7'
export type SheetPreset = PaperSize | 'custom'
export const SHEET_PRESETS: Record<PaperSize, { w: number; h: number }> = {
    a3: { w: 297, h: 420 },
    a4: { w: 210, h: 297 },
    a5: { w: 148, h: 210 },
    a6: { w: 105, h: 148 },
    a7: { w: 74, h: 105 },
}
export const SHEET_NAMES: Record<SheetPreset, string> = {
    a3: 'A3',
    a4: 'A4',
    a5: 'A5',
    a6: 'A6',
    a7: 'A7',
    custom: 'Custom',
}
export type Sheet = { preset: SheetPreset; w: number; h: number }

/** "A4", "A6" or "Custom 200 × 300 mm". */
export function sheetLabel(sheet: Sheet): string {
    return sheet.preset === 'custom' ? `Custom ${sheet.w} × ${sheet.h} mm` : SHEET_NAMES[sheet.preset]
}

/** True when the sheet goes on the plotter turned a quarter: the A3 paper mode's drawing area is landscape. */
function turnsOnPlotter(sheet: Sheet): boolean {
    return sheet.preset === 'a3'
}

/** The sheet as it lies on the plotter (A3 landscape): the sheet the calibration and paper modes are in. */
export function plotterSheet(sheet: Sheet): Sheet {
    return turnsOnPlotter(sheet) ? { ...sheet, w: sheet.h, h: sheet.w } : sheet
}

/**
 * The calibration for sheet mm as designed. For A3 it first turns the portrait design a quarter onto the landscape
 * plotter sheet, its top along the plotter sheet's left edge: registration (u, v) -> (sheet.h - v, u).
 */
export function designCalibration(calibration: Matrix, sheet: Sheet): Matrix {
    return turnsOnPlotter(sheet) ? multiply(calibration, [0, 1, -1, 0, sheet.h, 0]) : calibration
}

/** The plotter paper modes that are sheet sizes. */
function isPaperModePreset(id: string | null): id is 'a4' | 'a3' {
    return id === 'a4' || id === 'a3'
}

/**
 * The preset the sheet setting should be when the loaded paper mode is a sheet preset (`a4`/`a3`) and the
 * sheet setting does not fit inside it, else null. A smaller sheet (A5–A7, or A4 in A3 mode) is loaded at
 * the same corner as the paper mode's sheet, so the calibration still holds for it.
 */
export function sheetMismatch(paperModeId: string | null, sheet: Sheet): { expected: 'a4' | 'a3' } | null {
    if (!isPaperModePreset(paperModeId)) return null
    const want = plotterSheet({ preset: paperModeId, ...SHEET_PRESETS[paperModeId] })
    const have = plotterSheet(sheet)
    if (have.w <= want.w && have.h <= want.h) return null
    return { expected: paperModeId }
}

/** Provisional (R4): the hardware session decides the real default. */
export const DEFAULT_MARGIN_MM = 15

/** Matches `--color-paper` in the UI tokens. */
export const DEFAULT_PAPER_COLOR = '#f7f5f0'

export interface SettingsState {
    sheet: Sheet
    marginMm: number
    paperColor: string
    /** The last pen set seen on a selected plotter, so the Studio keeps its colours while the server is offline. */
    lastPens: PenStyle[]
    setLastPens(pens: PenStyle[]): void
    setPaperColor(hex: string): void
    setSheetPreset(p: PaperSize): void
    setCustomSheet(w: number, h: number): void
    setMargin(mm: number): void
}

export const useSettings = create<SettingsState>()(
    persist(
        (set) => ({
            sheet: { preset: 'a4', ...SHEET_PRESETS.a4 },
            marginMm: DEFAULT_MARGIN_MM,
            paperColor: DEFAULT_PAPER_COLOR,
            lastPens: [],
            setLastPens: (pens) => set({ lastPens: pens }),
            setPaperColor: (hex) => set({ paperColor: /^#[0-9a-f]{6}$/i.test(hex) ? hex : DEFAULT_PAPER_COLOR }),
            setSheetPreset: (p) => set({ sheet: { preset: p, ...SHEET_PRESETS[p] } }),
            setCustomSheet: (w, h) => {
                if (!(Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0)) return
                set({ sheet: { preset: 'custom', w, h } })
            },
            setMargin: (mm) => {
                if (!Number.isFinite(mm)) return
                set({ marginMm: Math.max(0, mm) })
            },
        }),
        {
            name: 'xpen-settings',
            // Stored pens are untrusted: a bad entry becomes the default pen.
            merge: (persisted, current) => {
                const saved = (persisted ?? {}) as Partial<SettingsState>
                // A preset sheet takes the current preset size (A3 was briefly stored landscape).
                const preset = saved.sheet?.preset
                const sheet =
                    preset && preset !== 'custom' && preset in SHEET_PRESETS
                        ? { preset, ...SHEET_PRESETS[preset] }
                        : saved.sheet
                return {
                    ...current,
                    ...saved,
                    ...(sheet ? { sheet } : {}),
                    lastPens: Array.isArray(saved.lastPens) ? saved.lastPens.slice(0, 8).map(sanitizePen) : [],
                }
            },
            storage: createJSONStorage(() => settingsStorage()),
            partialize: (s) => ({
                sheet: s.sheet,
                marginMm: s.marginMm,
                paperColor: s.paperColor,
                lastPens: s.lastPens,
            }),
        }
    )
)

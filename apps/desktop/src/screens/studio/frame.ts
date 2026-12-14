import type { Limits } from '@xpen/api-client'
import { reachableRect, type Matrix } from '@xpen/plot'
import type { Rect } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import type { Layout } from '../../state/studio'

export interface StudioFrame {
    rect: Rect
    kind: Layout
    note: string | null
}

const NOT_CALIBRATED = 'Not calibrated — the frame is the sheet minus the margin.'
const NOTHING_REACHABLE = 'Nothing is reachable inside the margin — the frame is the sheet minus the margin.'

/** The rect (sheet mm) the artwork is laid out in. */
export function artworkFrame(input: {
    sheet: Size
    marginMm: number
    layout: Layout
    limits: Limits | null
    calibration: Matrix | null
}): StudioFrame {
    const { sheet, marginMm: m, layout, limits, calibration } = input
    const sheetRect = { x: m, y: m, w: sheet.w - 2 * m, h: sheet.h - 2 * m }
    if (layout === 'sheet') return { rect: sheetRect, kind: 'sheet', note: null }
    if (!limits || !calibration) return { rect: sheetRect, kind: 'sheet', note: NOT_CALIBRATED }
    const rect = reachableRect(limits, calibration, sheet, m)
    if (!rect) return { rect: sheetRect, kind: 'sheet', note: NOTHING_REACHABLE }
    return { rect, kind: 'reachable', note: null }
}

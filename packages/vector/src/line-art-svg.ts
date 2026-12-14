import type { Geometry } from './geometry'
import type { Size } from './types'

export const LINE_ART_INK = '#1d1d1f'
export const LINE_ART_STROKE_MM = 0.3

/** How one pen draws: its ink colour and line width. */
export interface PenStyle {
    color: string
    widthMm: number
}
/** A pen with no color set: black. */
export const DEFAULT_PEN: PenStyle = { color: '#000000', widthMm: LINE_ART_STROKE_MM }

/** A pen from untrusted data (server, storage): a `#rrggbb` color and a finite width above 0, else the default pen. */
export function sanitizePen(value: unknown): PenStyle {
    const pen = value as Partial<PenStyle> | null | undefined
    const ok =
        typeof pen?.color === 'string' &&
        /^#[0-9a-f]{6}$/i.test(pen.color) &&
        typeof pen.widthMm === 'number' &&
        Number.isFinite(pen.widthMm) &&
        pen.widthMm > 0
    return ok ? { color: pen.color!, widthMm: pen.widthMm! } : DEFAULT_PEN
}

function esc(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// 3 decimals with trailing zeros dropped (Number() does both)
function n(value: number) {
    return String(Math.round(value * 1000) / 1000)
}

/** Pen `pen` (slot, from 1) of `pens`; the default pen for a slot the set does not have. */
export function penStyle(pens: readonly PenStyle[], pen: number): PenStyle {
    return (pen >= 1 && pens[pen - 1]) || DEFAULT_PEN
}

/**
 * A mm-sized SVG of plot geometry (sheet mm), one Inkscape layer per pen in ascending pen order. With `pens`, each
 * layer draws in its pen's color and width (`pens[pen - 1]`, else the default pen); without, all in `color` and
 * `strokeMm`.
 */
export function lineArtSvg(
    geometry: Geometry,
    sheet: Size,
    options: { strokeMm?: number; color?: string; pens?: readonly PenStyle[] } = {}
): string {
    const { strokeMm = LINE_ART_STROKE_MM, color = LINE_ART_INK, pens } = options
    const styleOf = (pen: number) => (pens ? penStyle(pens, pen) : { color, widthMm: strokeMm })
    const byPen = new Map<number, string[]>()
    for (const line of geometry) {
        const pts = line.points
        let element: string
        if (pts.length === 2) {
            const pen = styleOf(line.pen)
            element = `<circle cx="${n(pts[0])}" cy="${n(pts[1])}" r="${n(pen.widthMm / 2)}" fill="${esc(pen.color)}" stroke="none"/>`
        } else if (pts.length > 2) {
            const pairs: string[] = []
            for (let i = 0; i + 1 < pts.length; i += 2) pairs.push(`${n(pts[i])},${n(pts[i + 1])}`)
            element = `<polyline points="${pairs.join(' ')}"/>`
        } else continue
        const list = byPen.get(line.pen)
        if (list) list.push(element)
        else byPen.set(line.pen, [element])
    }

    const layers = [...byPen.keys()]
        .sort((a, b) => a - b)
        .map((pen) => {
            const style = styleOf(pen)
            return `<g id="pen-${pen}" inkscape:groupmode="layer" inkscape:label="Pen ${pen}" fill="none" stroke="${esc(style.color)}" stroke-width="${n(style.widthMm)}" stroke-linecap="round" stroke-linejoin="round">\n${byPen.get(pen)!.join('\n')}\n</g>`
        })

    return [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${sheet.w}mm" height="${sheet.h}mm" viewBox="0 0 ${sheet.w} ${sheet.h}">`,
        ...layers,
        `</svg>`,
    ].join('\n')
}

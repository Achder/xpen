/// <reference path="../types/opentype.d.ts" />
import type { Font } from 'opentype.js'

type Pt = readonly [number, number]

const MAX_DEPTH = 16

function distanceToChord(p: Pt, a: Pt, b: Pt): number {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy
    if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** Points after p0 on the quadratic, each chord within tol of the curve (the control point is 2x the curve's deviation). */
export function flattenQuad(p0: Pt, p1: Pt, p2: Pt, tol: number): number[][] {
    const out: number[][] = []
    const walk = (a: Pt, b: Pt, c: Pt, depth: number) => {
        if (depth >= MAX_DEPTH || distanceToChord(b, a, c) <= tol) {
            out.push([c[0], c[1]])
            return
        }
        const ab = mid(a, b)
        const bc = mid(b, c)
        const m = mid(ab, bc)
        walk(a, ab, m, depth + 1)
        walk(m, bc, c, depth + 1)
    }
    walk(p0, p1, p2, 0)
    return out
}

/** Points after p0 on the cubic, each chord within tol of the curve (the curve lies in its control hull). */
export function flattenCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, tol: number): number[][] {
    const out: number[][] = []
    const walk = (a: Pt, b: Pt, c: Pt, d: Pt, depth: number) => {
        if (depth >= MAX_DEPTH || Math.max(distanceToChord(b, a, d), distanceToChord(c, a, d)) <= tol) {
            out.push([d[0], d[1]])
            return
        }
        const ab = mid(a, b)
        const bc = mid(b, c)
        const cd = mid(c, d)
        const abc = mid(ab, bc)
        const bcd = mid(bc, cd)
        const m = mid(abc, bcd)
        walk(a, ab, abc, m, depth + 1)
        walk(m, bcd, cd, d, depth + 1)
    }
    walk(p0, p1, p2, p3, 0)
    return out
}

/**
 * One closed polyline (first point repeated at the end) per glyph contour, with the text starting at `left` on
 * `baseline`. `letterSpacing` (em) is added after every glyph.
 */
export function glyphOutlines(
    font: Font,
    text: string,
    left: number,
    baseline: number,
    size: number,
    tol = 0.05,
    letterSpacing = 0
): number[][] {
    const out: number[][] = []
    let cur: number[] | null = null
    let at: Pt = [0, 0]
    let start: Pt = [0, 0]
    const add = (pts: number[][]) => {
        for (const p of pts) cur!.push(p[0], p[1])
    }
    const close = () => {
        if (cur && cur.length >= 4) {
            if (cur[0] !== cur[cur.length - 2] || cur[1] !== cur[cur.length - 1]) cur.push(cur[0], cur[1])
            out.push(cur)
        }
        cur = null
    }

    const path =
        letterSpacing === 0
            ? font.getPath(text, left, baseline, size)
            : font.getPath(text, left, baseline, size, { letterSpacing })
    for (const c of path.commands) {
        switch (c.type) {
            case 'M':
                close()
                cur = [c.x, c.y]
                at = start = [c.x, c.y]
                break
            case 'L':
                cur ??= [...at]
                cur.push(c.x, c.y)
                at = [c.x, c.y]
                break
            case 'Q':
                cur ??= [...at]
                add(flattenQuad(at, [c.x1, c.y1], [c.x, c.y], tol))
                at = [c.x, c.y]
                break
            case 'C':
                cur ??= [...at]
                add(flattenCubic(at, [c.x1, c.y1], [c.x2, c.y2], [c.x, c.y], tol))
                at = [c.x, c.y]
                break
            case 'Z':
                close()
                at = start
                break
        }
    }
    close()
    return out
}

/** Where `textOutline` puts the baseline for a text centered on y. */
export function middleBaseline(font: Font, y: number, size: number): number {
    return y + ((font.ascender + font.descender) / 2 / font.unitsPerEm) * size
}

/** Advance width of the text without the letter spacing after its last glyph. */
export function textWidth(font: Font, text: string, size: number, letterSpacing = 0): number {
    if (letterSpacing === 0) return font.getAdvanceWidth(text, size)
    if (text === '') return 0
    return font.getAdvanceWidth(text, size, { letterSpacing }) - letterSpacing * size
}

/**
 * One closed polyline (first point repeated at the end) per glyph contour. Centered on x like canvas textAlign
 * 'center', with the baseline where textBaseline 'middle' puts it, then rotated clockwise (y down) about (x, y).
 */
export function textOutline(
    font: Font,
    text: string,
    x: number,
    y: number,
    size: number,
    rotationDeg: number,
    tol = 0.05
): number[][] {
    const left = x - font.getAdvanceWidth(text, size) / 2
    const out = glyphOutlines(font, text, left, middleBaseline(font, y, size), size, tol)
    if (rotationDeg === 0) return out
    const rad = (rotationDeg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    return out.map((poly) => {
        const r = new Array<number>(poly.length)
        for (let i = 0; i < poly.length; i += 2) {
            const dx = poly[i] - x
            const dy = poly[i + 1] - y
            r[i] = x + dx * cos - dy * sin
            r[i + 1] = y + dx * sin + dy * cos
        }
        return r
    })
}

/** Distinct non-space characters (by code point) the font has no glyph for. */
export function missingChars(font: Font, text: string): string[] {
    const out = new Set<string>()
    for (const ch of text) {
        if (/\s/.test(ch)) continue
        if (font.charToGlyphIndex(ch) === 0) out.add(ch)
    }
    return [...out]
}

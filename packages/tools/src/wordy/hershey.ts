import data from './hershey.json'

export const HERSHEY_FONTS = [
    { value: 'futural', label: 'Hershey Sans' },
    { value: 'futuram', label: 'Hershey Sans Bold' },
    { value: 'scripts', label: 'Hershey Script' },
    { value: 'scriptc', label: 'Hershey Script Bold' },
    { value: 'cursive', label: 'Hershey Cursive' },
    { value: 'timesr', label: 'Hershey Serif' },
    { value: 'timesrb', label: 'Hershey Serif Bold' },
    { value: 'timesi', label: 'Hershey Serif Italic' },
    { value: 'timesib', label: 'Hershey Serif Bold Italic' },
    { value: 'gothiceng', label: 'Hershey Gothic English' },
    { value: 'gothicger', label: 'Hershey Gothic German' },
    { value: 'gothicita', label: 'Hershey Gothic Italian' },
] as const

interface HersheyGlyph {
    d: string
    o: number
}
interface HersheyFont {
    name: string
    chars: HersheyGlyph[]
}

const fonts = data as unknown as Record<string, HersheyFont>

const SPACE_ADVANCE = 16
const CENTER_Y = 11.5
const UNITS = 32

// "M9,1 L1,22 M4,15 L14,15 17,3" -> strokes of [x, y, x, y, ...] in glyph units; every pair after M/L is a point.
function strokesOf(d: string): number[][] {
    const strokes: number[][] = []
    let cur: number[] | null = null
    for (const token of d.split(/\s+/)) {
        if (!token) continue
        const isMove = token[0] === 'M'
        const body = /^[ML]/.test(token) ? token.slice(1) : token
        const [x, y] = body.split(',').map(Number)
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        if (isMove || !cur) {
            cur = []
            strokes.push(cur)
        }
        cur.push(x, y)
    }
    return strokes
}

/**
 * Single-stroke text, centered on x with glyph y 11.5 on y, rotated clockwise (y down) about (x, y). `tracking` (em)
 * is added between glyphs. `width` is the advance width of the text.
 */
export function hersheyText(
    fontId: string,
    text: string,
    x: number,
    y: number,
    size: number,
    rotationDeg: number,
    tracking = 0
): { lines: number[][]; skipped: string[]; width: number } {
    const font = fonts[fontId]
    if (!font) throw new Error(`Unknown Hershey font: ${fontId}`)
    const unit = size / UNITS

    const glyphs: ({ strokes: number[][]; advance: number } | null)[] = []
    const skipped = new Set<string>()
    let total = 0
    for (const ch of text) {
        const code = ch.codePointAt(0)!
        if (code === 32) {
            glyphs.push({ strokes: [], advance: SPACE_ADVANCE })
            total += SPACE_ADVANCE
            continue
        }
        const glyph = font.chars[code - 33]
        if (code < 33 || !glyph) {
            skipped.add(ch)
            continue
        }
        glyphs.push({ strokes: strokesOf(glyph.d), advance: glyph.o * 2 })
        total += glyph.o * 2
    }

    // tracking in glyph units, between glyphs only
    const track = tracking * UNITS
    if (track !== 0 && glyphs.length > 1) total += track * (glyphs.length - 1)

    const rad = (rotationDeg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const lines: number[][] = []
    let pen = x - (total / 2) * unit
    for (const g of glyphs) {
        if (!g) continue
        for (const stroke of g.strokes) {
            const line = new Array<number>(stroke.length)
            for (let i = 0; i < stroke.length; i += 2) {
                const dx = pen + stroke[i] * unit - x
                const dy = (stroke[i + 1] - CENTER_Y) * unit
                line[i] = x + dx * cos - dy * sin
                line[i + 1] = y + dx * sin + dy * cos
            }
            lines.push(line)
        }
        pen += track === 0 ? g.advance * unit : (g.advance + track) * unit
    }
    return { lines, skipped: [...skipped], width: total * unit }
}

/** Distinct characters of text that the Hershey font cannot draw. */
export function hersheySkipped(fontId: string, text: string): string[] {
    return hersheyText(fontId, text, 0, 0, UNITS, 0).skipped
}

/** Where a Hershey line centered on y has its baseline (glyph y 22). */
export function hersheyBaseline(y: number, size: number): number {
    return y + ((22 - CENTER_Y) / UNITS) * size
}

import type { PenStyle } from '@xpen/vector/line-art-svg'

type Lab = [number, number, number]

/** `#rgb`, `#rrggbb` or `rgb(r, g, b)` as 0..255 channels; null for anything else (named colors, gradients). */
function parseRgb(color: string): [number, number, number] | null {
    const v = color.trim().toLowerCase()
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
    if (short) return [1, 2, 3].map((i) => parseInt(short[i] + short[i], 16)) as [number, number, number]
    const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(v)
    if (long) return [1, 2, 3].map((i) => parseInt(long[i], 16)) as [number, number, number]
    const fn = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(v)
    return fn ? ([fn[1], fn[2], fn[3]].map((n) => Math.min(Number(n), 255)) as [number, number, number]) : null
}

/** sRGB (0..255) to OKLab. */
function oklab([r, g, b]: [number, number, number]): Lab {
    const lin = (c: number) => {
        const x = c / 255
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    }
    const [lr, lg, lb] = [lin(r), lin(g), lin(b)]
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
}

function distance(a: Lab, b: Lab): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** The slot (1-based) of the pen whose color is closest in OKLab; the first wins a tie. Slot 1 for an unreadable color. */
export function nearestPen(hex: string, pens: readonly PenStyle[]): number {
    const rgb = parseRgb(hex)
    if (!rgb) return 1
    const target = oklab(rgb)
    let best = 0
    let bestD = Infinity
    pens.forEach((pen, i) => {
        const penRgb = parseRgb(pen.color)
        if (!penRgb) return
        const d = distance(target, oklab(penRgb))
        if (d < bestD) {
            bestD = d
            best = i
        }
    })
    return best + 1
}

/** For each `stroke:<color>` layer, the pen nearest to its color; other layers are left out (they keep their default). */
export function matchLayerPens(
    layers: readonly { id: string; key: string }[],
    pens: readonly PenStyle[]
): Record<string, number> {
    const out: Record<string, number> = {}
    for (const l of layers) {
        if (l.key.startsWith('stroke:') && parseRgb(l.key.slice(7))) out[l.id] = nearestPen(l.key.slice(7), pens)
    }
    return out
}

/**
 * What to do when the import file param may have changed. `handled` is the file already dealt with; `dataFile` is the
 * file the prepared `layers` belong to. Returns null while nothing is due (same file, or its data has not arrived),
 * else the new handled file and the layer pens to set. Later pen color changes never come here again.
 */
export function layerPensForFile(
    handled: unknown,
    file: unknown,
    dataFile: unknown,
    layers: readonly { id: string; key: string }[] | undefined,
    pens: readonly PenStyle[]
): { handled: unknown; layerPens: Record<string, number> } | null {
    if (file === handled) return null
    if (file === null) return { handled: file, layerPens: {} }
    if (dataFile !== file || !layers) return null
    return { handled: file, layerPens: matchLayerPens(layers, pens) }
}

/** Whether the stored pen map `a` holds the same pens as `b`. */
export function samePenMap(a: unknown, b: Record<string, number>): boolean {
    if (typeof a !== 'object' || a === null) return false
    const ids = Object.keys(b)
    return Object.keys(a).length === ids.length && ids.every((id) => (a as Record<string, unknown>)[id] === b[id])
}

import type { Geometry } from '@xpen/vector/geometry'

// One importable layer. Geometry is drawing mm (y down), always pen 1.
export interface ImportLayer {
    id: string
    name: string
    /** What the layer was grouped by: `pen:n` (HPGL), `stroke:<color>` or `inkscape:N` (SVG). */
    key: string
    /** The pen slot the layer uses unless the user picks another: the file's own pen for HPGL, else 1. */
    defaultPen: number
    /** Fill groups refer to consecutive contours in geometry. */
    fills?: { start: number; count: number; rule: 'nonzero' | 'evenodd' }[]
    geometry: Geometry
}

export interface ImportedDrawing {
    format: 'svg' | 'hpgl'
    layers: ImportLayer[]
    warnings: string[]
}

// The file could not be read at all. The message is shown to the user as is.
export class ImportError extends Error {
    name = 'ImportError'
}

export const NO_SHAPES_WARNING = 'No drawable shapes found.'

const PEN_KEY = /^pen:(\d+)$/

/** The slot a layer starts on: an HPGL `pen:n` layer keeps its pen (up to slot 8), others use pen 1. */
function defaultPenFor(key: string): number {
    const m = PEN_KEY.exec(key)
    return m ? Math.min(Math.max(Number(m[1]), 1), 8) : 1
}

// Collects polylines into layers keyed by `key`, numbering ids layer-1, layer-2, … in order of first geometry.
export class LayerCollector {
    private readonly byKey = new Map<string, ImportLayer>()

    add(key: string, name: string, points: number[]): void {
        let layer = this.byKey.get(key)
        if (!layer) {
            layer = { id: `layer-${this.byKey.size + 1}`, name, key, defaultPen: defaultPenFor(key), geometry: [] }
            this.byKey.set(key, layer)
        }
        layer.geometry.push({ pen: 1, points })
    }

    addFill(key: string, name: string, contours: number[][], rule: 'nonzero' | 'evenodd'): void {
        if (!contours.length) return
        const start = this.byKey.get(key)?.geometry.length ?? 0
        for (const points of contours) this.add(key, name, points)
        const layer = this.byKey.get(key)!
        ;(layer.fills ??= []).push({ start, count: contours.length, rule })
    }

    get layers(): ImportLayer[] {
        return [...this.byKey.values()]
    }
}

// Drops consecutive repeated points, so a zero-length stroke becomes a dot.
export function dedupePoints(points: number[]): number[] {
    const out: number[] = []
    for (let i = 0; i + 1 < points.length; i += 2) {
        const n = out.length
        if (n >= 2 && out[n - 2] === points[i] && out[n - 1] === points[i + 1]) continue
        out.push(points[i], points[i + 1])
    }
    return out
}

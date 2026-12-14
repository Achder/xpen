// Geometry in three typed arrays: cheap to move between threads (transfer) and to keep without per-line objects.
import type { Geometry } from './geometry'

/**
 * All polylines' points back to back (`Float64Array` keeps every value exact), `ends[i]` = the index in `points` just
 * after polyline `i`, `pens[i]` = its pen.
 */
export interface PackedGeometry {
    points: Float64Array
    ends: Uint32Array
    pens: Uint8Array
}

/** Packs `g`. Throws for a pen that is not an integer from 0 to 255: `pens` would change it silently. */
export function packGeometry(g: Geometry): PackedGeometry {
    let total = 0
    for (const line of g) total += line.points.length
    const points = new Float64Array(total)
    const ends = new Uint32Array(g.length)
    const pens = new Uint8Array(g.length)
    let at = 0
    for (let i = 0; i < g.length; i++) {
        const pen = g[i].pen
        if (!Number.isInteger(pen) || pen < 0 || pen > 255)
            throw new Error(`Pen ${pen} is not an integer from 0 to 255.`)
        points.set(g[i].points, at)
        at += g[i].points.length
        ends[i] = at
        pens[i] = pen
    }
    return { points, ends, pens }
}

/** No lines; one shared object, so it never looks like a change. */
export const EMPTY_GEOMETRY = packGeometry([])

/** Plain geometry again, with `dx` added to every x and `dy` to every y. */
export function unpackGeometry(p: PackedGeometry, dx = 0, dy = 0): Geometry {
    const out: Geometry = []
    let start = 0
    for (let i = 0; i < p.ends.length; i++) {
        const end = p.ends[i]
        const src = p.points.subarray(start, end)
        // Without an offset the values are copied as they are (adding 0 would turn -0 into 0).
        const points = Array.from(src)
        if (dx !== 0 || dy !== 0) for (let j = 0; j < points.length; j++) points[j] += j % 2 === 0 ? dx : dy
        out.push({ pen: p.pens[i], points })
        start = end
    }
    return out
}

/** The buffers to transfer when posting `p` to another thread. */
export function packedBuffers(p: PackedGeometry): ArrayBuffer[] {
    return [p.points.buffer, p.ends.buffer, p.pens.buffer] as ArrayBuffer[]
}

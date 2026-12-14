// The fill triangulation and the gradient rows of the WebGL2 preview mesh (`gl-mesh.ts`). Pure functions on the
// mesh's arrays; the mesh keeps the counts and grows the arrays before it calls them.
import earcut from 'earcut'
import type { GradientStop } from './types'

/**
 * One vertex is 7 four-byte slots: x, y (frame-local mm), the gradient parameter t, the premultiplied RGBA color as
 * 4 bytes (for a gradient: the opacity in all four, which scales the texel), the distances (device px) inside the
 * two edges of a stroke (fills: FILL_EDGE), and the gradient's texture row + 1 (0 = solid color).
 */
export const VERTEX_FLOATS = 7
/** Texels per gradient row. */
export const GRADIENT_WIDTH = 256

/**
 * Earcut takes the rings the zigzag and the bow tie cannot (see `fill` in `gl-mesh.ts`) up to this many points; a
 * larger ring throws, and the frame goes to Canvas 2D. Fabric's runs of quads have up to 1,202 points (600 columns):
 * in fabric dense the zigzag leaves 1,177 rings to earcut (12 ms), the 18 of them above 256 points take about 1 ms.
 * A larger ring must not go to earcut: it can be quadratic on other shapes, and 400 rings of 2,004 points (the waves
 * "area below") took 1.8 s, far more than drawing the frame with Canvas 2D.
 */
export const EARCUT_MAX_POINTS = 1500

/**
 * Triangles of the ring of the `n` vertices from `base`, taken from both ends in turn: 0 1 n-1, 1 n-2 n-1,
 * 1 2 n-2, ... For a run of quads (one row out, the other back) these are the quads' own diagonals. Their windings
 * add up to the ring's, so when none of them turns the other way, the points they cover are the points the
 * nonzero rule fills; overlaps are painted twice, which an opaque paint does not show. Writes the indices from
 * `indexCount` on and returns the new count, or -1 (the count unchanged) when a triangle turns the other way.
 */
export function zigzag(f: Float32Array, idx: Uint32Array, indexCount: number, base: number, n: number): number {
    let count = indexCount
    let sign = 0
    let lo = 0
    let hi = n - 1
    for (let k = 0; hi - lo >= 2; k++) {
        const a = lo
        const b = k % 2 === 0 ? ++lo : --hi
        const c = k % 2 === 0 ? hi : hi + 1
        const oa = (base + a) * VERTEX_FLOATS
        const ob = (base + b) * VERTEX_FLOATS
        const oc = (base + c) * VERTEX_FLOATS
        const cross = (f[ob] - f[oa]) * (f[oc + 1] - f[oa + 1]) - (f[ob + 1] - f[oa + 1]) * (f[oc] - f[oa])
        if (cross !== 0) {
            if (sign === 0) sign = cross
            else if (sign > 0 !== cross > 0) return -1
        }
        idx[count++] = base + a
        idx[count++] = base + b
        idx[count++] = base + c
    }
    return count
}

/**
 * A quad (the 4 vertices from `base`) whose opposite edges cross: the nonzero rule fills both lobes (one winds each
 * way), so two triangles around the crossing point, written as vertex `p` (a copy of a corner with the crossing's
 * x, y and `t(x, y)`), and their 6 indices from `indexCount` on. Earcut fills a different part. False (nothing
 * written) for other quads.
 */
export function bowTie(
    f: Float32Array,
    idx: Uint32Array,
    indexCount: number,
    base: number,
    p: number,
    t: (x: number, y: number) => number
): boolean {
    const x = (i: number) => f[(base + (i % 4)) * VERTEX_FLOATS]
    const y = (i: number) => f[(base + (i % 4)) * VERTEX_FLOATS + 1]
    const side = (a: number, b: number, c: number) => (x(b) - x(a)) * (y(c) - y(a)) - (y(b) - y(a)) * (x(c) - x(a))
    for (let a = 0; a < 2; a++) {
        // the edges a -> a+1 and a+2 -> a+3
        const [b, c, d] = [a + 1, a + 2, a + 3]
        const da = side(c, d, a)
        const db = side(c, d, b)
        if (!(da * db < 0 && side(a, b, c) * side(a, b, d) < 0)) continue
        const s = da / (da - db)
        const o = p * VERTEX_FLOATS
        f.copyWithin(o, (base + a) * VERTEX_FLOATS, (base + a + 1) * VERTEX_FLOATS)
        f[o] = x(a) + s * (x(b) - x(a))
        f[o + 1] = y(a) + s * (y(b) - y(a))
        f[o + 2] = t(f[o], f[o + 1])
        idx[indexCount] = p
        idx[indexCount + 1] = base + (b % 4)
        idx[indexCount + 2] = base + (c % 4)
        idx[indexCount + 3] = p
        idx[indexCount + 4] = base + (d % 4)
        idx[indexCount + 5] = base + a
        return true
    }
    return false
}

/**
 * Earcut's triangles of the ring of the `n` vertices from `base` (`pts`: scratch for 2n numbers), written from
 * `indexCount` on; returns the new count, or -1 (nothing written) above EARCUT_MAX_POINTS.
 */
export function earcutRing(
    f: Float32Array,
    idx: Uint32Array,
    indexCount: number,
    base: number,
    n: number,
    pts: Float64Array
): number {
    if (n > EARCUT_MAX_POINTS) return -1
    for (let i = 0; i < n; i++) {
        pts[i * 2] = f[(base + i) * VERTEX_FLOATS]
        pts[i * 2 + 1] = f[(base + i) * VERTEX_FLOATS + 1]
    }
    const tris = earcut(pts.subarray(0, n * 2))
    let count = indexCount
    for (let i = 0; i < tris.length; i++) idx[count++] = base + tris[i]
    return count
}

/**
 * Writes the GRADIENT_WIDTH RGBA texels of a gradient from `texels[o]` on: `stops` sorted by offset, `colors` their
 * 0xrrggbb values. Like Canvas 2D: the end colors continue beyond the first and last stop; equal offsets make a step.
 */
export function writeGradientRow(texels: Uint8Array, o: number, stops: GradientStop[], colors: number[]) {
    let k = 0
    for (let i = 0; i < GRADIENT_WIDTH; i++) {
        const at = i / (GRADIENT_WIDTH - 1)
        while (k + 1 < stops.length && stops[k + 1].offset <= at) k++
        const a = colors[k]
        const b = colors[Math.min(k + 1, stops.length - 1)]
        const span = k + 1 < stops.length ? stops[k + 1].offset - stops[k].offset : 0
        const s = at <= stops[k].offset || span <= 0 ? 0 : (at - stops[k].offset) / span
        for (let c = 0; c < 3; c++) {
            const shift = 16 - 8 * c
            const ca = (a >> shift) & 255
            const cb = (b >> shift) & 255
            texels[o + i * 4 + c] = Math.round(ca + (cb - ca) * s)
        }
        texels[o + i * 4 + 3] = 255
    }
}

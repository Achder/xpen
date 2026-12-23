export const TOO_LARGE = 'Hatch is too large or detailed. Reduce the drawing size or increase hatch spacing.'
/** The most hatch lines of all shapes together; `hatch` itself bounds one shape only. */
export const MAX_LINES = 1_000_000
/**
 * The most work for one shape: rows × edge numbers, the scan of edges per row. It does not count the crossings that each
 * row sorts, so a fill of many overlapping shapes can take seconds below the limit.
 */
export const MAX_WORK = 40_000_000

/**
 * Parallel hatch lines inside closed contours (nonzero or evenodd rule), `spacing` mm apart at `angleDeg` (0 = horizontal,
 * clockwise with y down). Rows run on a fixed grid, so the hatch does not move when the shape moves along the
 * lines. Every other row is reversed, so the pen zigzags instead of returning to the same side.
 */
export function hatch(
    contours: readonly number[][],
    spacing: number,
    angleDeg: number,
    rule: 'nonzero' | 'evenodd' = 'nonzero',
    maxWork = MAX_WORK
): number[][] {
    if (!(spacing > 0) || !Number.isFinite(spacing) || !Number.isFinite(angleDeg)) return []
    const rad = (angleDeg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)

    // edges in (u, v), the frame rotated so the hatch rows are lines of constant v
    const edges: number[] = []
    let vMin = Infinity
    let vMax = -Infinity
    for (const c of contours) {
        if (!c.every(Number.isFinite)) continue
        for (let i = 0; i + 3 < c.length; i += 2) {
            const v0 = -c[i] * sin + c[i + 1] * cos
            const v1 = -c[i + 2] * sin + c[i + 3] * cos
            if (v0 === v1) continue
            edges.push(c[i] * cos + c[i + 1] * sin, v0, c[i + 2] * cos + c[i + 3] * sin, v1)
            vMin = Math.min(vMin, v0, v1)
            vMax = Math.max(vMax, v0, v1)
        }
    }
    if (edges.length === 0) return []

    const out: number[][] = []
    const hits: { u: number; w: number }[] = []
    let row = 0
    // Bound work for untrusted imported coordinates and very small spacing.
    if (
        (vMax - vMin) / spacing > 100_000 ||
        ((vMax - vMin) / spacing) * edges.length > maxWork ||
        Math.max(Math.abs(vMin), Math.abs(vMax)) * Number.EPSILON >= spacing
    )
        throw new RangeError(TOO_LARGE)
    // half a step off the grid, so rows rarely pass exactly through a vertex
    for (let v = (Math.floor(vMin / spacing) + 0.5) * spacing; v < vMax; v += spacing, row++) {
        hits.length = 0
        for (let e = 0; e < edges.length; e += 4) {
            const [u0, v0, u1, v1] = [edges[e], edges[e + 1], edges[e + 2], edges[e + 3]]
            // half-open, so a row through a shared vertex counts it once
            if (v0 < v1 ? v >= v0 && v < v1 : v >= v1 && v < v0) {
                hits.push({ u: u0 + ((v - v0) / (v1 - v0)) * (u1 - u0), w: v1 > v0 ? 1 : -1 })
            }
        }
        hits.sort((a, b) => a.u - b.u)
        const spans: number[][] = []
        let winding = 0
        let start = 0
        for (const h of hits) {
            const before = winding
            winding = rule === 'evenodd' ? 1 - winding : winding + h.w
            if (before === 0 && winding !== 0) start = h.u
            else if (before !== 0 && winding === 0 && h.u > start) spans.push([start, h.u])
        }
        if (row % 2 === 1) spans.reverse()
        for (const [a, b] of spans) {
            const [ua, ub] = row % 2 === 1 ? [b, a] : [a, b]
            out.push([ua * cos - v * sin, ua * sin + v * cos, ub * cos - v * sin, ub * sin + v * cos])
        }
        // The callers refuse such a result anyway; this stops the work early.
        if (out.length > MAX_LINES) throw new RangeError(TOO_LARGE)
    }
    return out
}

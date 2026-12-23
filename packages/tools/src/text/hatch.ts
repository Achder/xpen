export const TOO_LARGE = 'Hatch is too large or detailed. Reduce the drawing size or increase hatch spacing.'
/** The most hatch lines of all shapes together; `hatch` itself bounds one shape only. */
export const MAX_LINES = 1_000_000
/**
 * Used only without a budget (Text and the Hatch node): the most work for one shape, rows × edge numbers. It does not
 * count the crossings that each row sorts, so a fill of many overlapping shapes can take seconds below the limit.
 */
const MAX_WORK = 40_000_000
/** Work left for the hatches of one run: crossings + rows. `hatch` takes its work from it and refuses below zero. */
export interface HatchBudget {
    left: number
}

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
    budget?: HatchBudget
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

    // Bound work for untrusted imported coordinates and very small spacing.
    if (
        (vMax - vMin) / spacing > 100_000 ||
        (!budget && ((vMax - vMin) / spacing) * edges.length > MAX_WORK) ||
        Math.max(Math.abs(vMin), Math.abs(vMax)) * Number.EPSILON >= spacing
    )
        throw new RangeError(TOO_LARGE)
    // half a step off the grid, so rows rarely pass exactly through a vertex
    const rows: number[] = []
    for (let v = (Math.floor(vMin / spacing) + 0.5) * spacing; v < vMax; v += spacing) rows.push(v)
    if (rows.length === 0) return []
    /** The index of the first row at or after `x`; `rows.length` when there is none. */
    const first = (x: number): number => {
        let low = 0
        let high = rows.length
        while (low < high) {
            const mid = (low + high) >> 1
            if (rows[mid] < x) low = mid + 1
            else high = mid
        }
        return low
    }

    // The rows [from, to) that each edge crosses: half-open, so a row through a shared vertex counts it once.
    const ranges: number[] = []
    let crossings = 0
    for (let e = 0; e < edges.length; e += 4) {
        const from = first(Math.min(edges[e + 1], edges[e + 3]))
        const to = first(Math.max(edges[e + 1], edges[e + 3]))
        ranges.push(from, to)
        crossings += to - from
    }
    // before the arrays of the crossings and their sorts, which take the memory and most of the time
    if (budget) {
        budget.left -= crossings + rows.length
        if (budget.left < 0) throw new RangeError(TOO_LARGE)
    }

    // The crossings of row r are at starts[r] up to, not including, starts[r + 1], in edge order.
    const starts = new Uint32Array(rows.length + 1)
    for (let i = 0; i < ranges.length; i += 2) for (let r = ranges[i]; r < ranges[i + 1]; r++) starts[r + 1]++
    for (let r = 0; r < rows.length; r++) starts[r + 1] += starts[r]
    const next = starts.slice()
    const us = new Float64Array(crossings)
    const ws = new Int8Array(crossings)
    for (let e = 0; e < edges.length; e += 4) {
        const [u0, v0, u1, v1] = [edges[e], edges[e + 1], edges[e + 2], edges[e + 3]]
        for (let r = ranges[e / 2]; r < ranges[e / 2 + 1]; r++) {
            const at = next[r]++
            us[at] = u0 + ((rows[r] - v0) / (v1 - v0)) * (u1 - u0)
            ws[at] = v1 > v0 ? 1 : -1
        }
    }

    const out: number[][] = []
    const hits: { u: number; w: number }[] = []
    for (let row = 0; row < rows.length; row++) {
        const v = rows[row]
        hits.length = 0
        for (let i = starts[row]; i < starts[row + 1]; i++) hits.push({ u: us[i], w: ws[i] })
        // stable: crossings at the same u stay in edge order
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

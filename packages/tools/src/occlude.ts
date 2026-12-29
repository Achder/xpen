import type { Geometry } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import { isDraft } from './draft'

/** Mask pixels at most; larger frames get coarser pixels. */
const MAX_PIXELS = 16_000_000
/** Mask pixel size (mm) of a full result. */
const FULL_RES = 0.1
/** Visible pieces shorter than this are dropped: on paper they are only dots of the pen tip. */
export const MIN_PIECE_MM = 0.5
/**
 * Mask pixel size (mm) in a draft: much faster to fill and to sample, and on the preview canvas (about 7 device px per
 * mm) a hidden line ends within a few pixels of where the full result ends it.
 */
export const DRAFT_RES = 0.5

/** Segments of more steps than this are clipped to the mask first; the segments of usual art have fewer. */
const MANY_STEPS = 1000
/** The most steps for one segment. Longer segments get longer steps: a 64-bit number can count no further in halves. */
const MAX_STEPS = 2 ** 52
/** A segment longer than this (mm) has no steps that a 64-bit number can place. */
const MAX_LENGTH = 1e200

/** A shape for `occlude`: the lines it draws and the closed contours it covers (nonzero rule); `fill` defaults to `lines`. */
export interface OccludeShape {
    lines: readonly number[][]
    fill?: readonly number[][]
    /** Pen slot of the shape's lines (default 1). */
    pen?: number
    /** Pen slot per line (parallel to `lines`), instead of `pen`. */
    pens?: readonly number[]
}

/**
 * Hidden-line removal for filled shapes. `shapes` go back to front; points are flat [x0, y0, ...] lists. Returns the
 * parts of each shape's lines that no later shape covers, as open polylines.
 *
 * Works on a mask of `res`-mm pixels in `frame` (frame-local mm): shapes are walked front to back, each contour is
 * sampled in half-pixel steps against the mask of the shapes in front of it, then the shape is filled into the mask.
 * The mask reaches half the longer frame side past each side; lines further out are never hidden (they are clipped
 * later anyway). A draft uses `draftRes`-mm pixels when they are coarser.
 */
export function occlude(
    shapes: readonly OccludeShape[],
    frame: Size,
    res = FULL_RES,
    draftRes = DRAFT_RES
): number[][] {
    return occludePieces(shapes, frame, res, draftRes, MIN_PIECE_MM).out
}

/**
 * `occlude` with each visible piece on the pen of the shape it came from (same pieces, same order). `minPiece` (mm):
 * shorter pieces are dropped; 0 keeps all, for a caller that joins pieces first and drops the short ones after.
 */
export function occludeGeometry(
    shapes: readonly OccludeShape[],
    frame: Size,
    res = FULL_RES,
    draftRes = DRAFT_RES,
    minPiece = MIN_PIECE_MM
): Geometry {
    const { out, pens } = occludePieces(shapes, frame, res, draftRes, minPiece)
    return out.map((points, i) => ({ pen: pens[i], points }))
}

/**
 * The pixels of a mask: `W` × `H` pixels of `res` mm from (i0, j0) on. The pixel grid stays on the frame origin: pixel
 * (i, j) has its center at ((i + 0.5)·res, (j + 0.5)·res).
 */
interface Mask {
    res: number
    i0: number
    j0: number
    W: number
    H: number
}

function maskOf(shapes: readonly OccludeShape[], frame: Size, res: number): Mask {
    // The mask covers the frame and the lines past it, up to half its longer side further each way: the Position params can
    // turn, shrink or move those lines into the frame after this, and they must be hidden too.
    let [x0, y0, x1, y1] = [0, 0, frame.w, frame.h]
    for (const shape of shapes) {
        for (const p of shape.lines) {
            for (let i = 0; i + 1 < p.length; i += 2) {
                // comparisons skip NaN
                if (p[i] < x0) x0 = p[i]
                if (p[i] > x1) x1 = p[i]
                if (p[i + 1] < y0) y0 = p[i + 1]
                if (p[i + 1] > y1) y1 = p[i + 1]
            }
        }
    }
    // half the longer side reaches every point a turn about the center can bring into the frame
    const reach = Math.max(frame.w, frame.h) / 2
    x0 = Math.max(x0, -reach)
    y0 = Math.max(y0, -reach)
    x1 = Math.min(x1, frame.w + reach)
    y1 = Math.min(y1, frame.h + reach)
    res = Math.max(res, Math.sqrt((frame.w * frame.h) / MAX_PIXELS))
    const i0 = Math.floor(x0 / res)
    const j0 = Math.floor(y0 / res)
    const W = Math.max(1, Math.ceil(x1 / res) - i0)
    const H = Math.max(1, Math.ceil(y1 / res) - j0)
    return { res, i0, j0, W, H }
}

/**
 * The part of the segment a + d·t, 0 <= t <= 1, on one axis that can be in the mask, as [from, to] in t. Wider than
 * the mask by a few pixels and by far more than the rounding of a point, so no covered step is outside it.
 */
function inMask(a: number, d: number, first: number, count: number, res: number): [number, number] {
    const margin = 4 * res + (Math.abs(a) + Math.abs(d)) * 4e-15
    const lo = first * res - margin - a
    const hi = (first + count) * res + margin - a
    if (d === 0) return lo <= 0 && hi >= 0 ? [0, 1] : [1, 0]
    return d > 0 ? [lo / d, hi / d] : [hi / d, lo / d]
}

/** The steps [from, to) of a segment of `n` steps that can be in the mask; [n, n]: none. */
function stepsInMask(m: Mask, ax: number, ay: number, dx: number, dy: number, n: number): [number, number] {
    const [xa, xb] = inMask(ax, dx, m.i0, m.W, m.res)
    const [ya, yb] = inMask(ay, dy, m.j0, m.H, m.res)
    const from = Math.max(0, Math.floor(Math.max(xa, ya) * n) - 4)
    const to = Math.min(n, Math.ceil(Math.min(xb, yb) * n) + 4)
    return from < to ? [from, to] : [n, n]
}

/** The work of parts of `occlude`, where one step along a line is 1 (measured in V8 and in JavaScriptCore). */
const SEGMENT_WORK = 4
const EDGE_WORK = 1
/** Of one more doubling of the crossings in a row: they are sorted, and more of them cut the lines into more pieces. */
const SORT_WORK = 0.25
/** Of one word of 32 mask pixels. */
const WORD_WORK = 0.07

/**
 * The most crossings of the outlines of one shape with the pixel rows. `fill` keeps all of them at the same time, 8 bytes
 * each and an eighth more: 360 MB. The work limit alone would let a shape have gigabytes.
 */
const MAX_CROSSINGS = 40_000_000

/** The part of the mask that the outlines of a shape reach, in mm, as far as they cross pixel rows. */
interface Reach {
    x0: number
    y0: number
    x1: number
    y1: number
}

/**
 * About how much work `occludeGeometry` has with these shapes, without doing it; one unit takes about 8 ns. Infinity:
 * a shape has more than `MAX_CROSSINGS`. It always counts the pixels of the full result, so a draft gets the same answer
 * as the full result as far as its lines are the same. `leftOut`: the points that the lines and the outlines of a draft
 * have less than those of the full result; its lines can still be a little shorter. The two loops over points are
 * functions of their own: as one function they took about 15 times as long for Waves and Fabric in JavaScriptCore.
 */
export function occludeWork(
    shapes: readonly OccludeShape[],
    frame: Size,
    leftOut: { lines: number; fills: number } = { lines: 0, fills: 0 }
): number {
    const mask = maskOf(shapes, frame, FULL_RES)
    const { res, i0, j0, W, H } = mask
    const [left, right, top, bottom] = [i0 * res, (i0 + W) * res, j0 * res, (j0 + H) * res]
    let work = ((W * H) / 32) * WORD_WORK + leftOut.lines * SEGMENT_WORK + leftOut.fills * EDGE_WORK
    for (const { lines, fill = lines } of shapes) {
        for (const p of lines) work += (p.length / 2) * SEGMENT_WORK + stepsOf(p, mask)
        const reach: Reach = { x0: right, y0: bottom, x1: left, y1: top }
        let crossings = 0
        for (const p of fill) {
            work += (p.length / 2) * EDGE_WORK
            crossings += heightOf(p, top, bottom, reach) / res
        }
        if (crossings === 0) continue
        if (crossings > MAX_CROSSINGS) return Infinity
        const rows = (reach.y1 - reach.y0) / res
        const width = Math.max(0, Math.min(right, reach.x1) - Math.max(left, reach.x0)) / res
        // a closed outline has two crossings in a row at least
        work += crossings * (1 + SORT_WORK * Math.log2(Math.max(1, crossings / rows / 2)))
        work += ((rows * width) / 32) * WORD_WORK
    }
    return work
}

/** The steps along a line that can be in the mask, also a few outside it. */
function stepsOf(p: readonly number[], mask: Mask): number {
    const stepsPerMm = 2 / mask.res
    let steps = 0
    for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i]
        const dy = p[i + 3] - p[i + 1]
        // not Math.hypot, a slow call: a length that overflows here has steps longer than the mask
        const length = Math.sqrt(dx * dx + dy * dy)
        // false for NaN too: such a segment has no steps
        if (!(length <= MAX_LENGTH)) continue
        const n = Math.min(MAX_STEPS, length * stepsPerMm)
        if (n > MANY_STEPS) {
            const [from, to] = stepsInMask(mask, p[i], p[i + 1], dx, dy, n)
            steps += to - from
        } else steps += n
    }
    return steps
}

/** The height (mm) of all edges of a contour between `top` and `bottom`; `reach` grows to hold these edges. */
function heightOf(p: readonly number[], top: number, bottom: number, reach: Reach): number {
    let { x0, y0, x1, y1 } = reach
    let height = 0
    for (let i = 0; i + 3 < p.length; i += 2) {
        const a = Math.min(bottom, Math.max(top, p[i + 1]))
        const b = Math.min(bottom, Math.max(top, p[i + 3]))
        const h = Math.abs(b - a)
        // false for NaN too
        if (!(h > 0)) continue
        height += h
        if (a < y0) y0 = a
        if (b < y0) y0 = b
        if (a > y1) y1 = a
        if (b > y1) y1 = b
        // comparisons skip NaN
        if (p[i] < x0) x0 = p[i]
        if (p[i] > x1) x1 = p[i]
        if (p[i + 2] < x0) x0 = p[i + 2]
        if (p[i + 2] > x1) x1 = p[i + 2]
    }
    reach.x0 = x0
    reach.y0 = y0
    reach.x1 = x1
    reach.y1 = y1
    return height
}

/** The work that all Hidden Lines nodes of one `prepare` may need: about 20 s. */
const MAX_WORK = 2_500_000_000

/** Counts work from `occludeWork`; throws when the sum of all calls is over the limit. */
export type SpendHiding = (work: number) => void

/** The hidden lines of one `prepare`: one budget for all its nodes, as a graph can hold many. */
export function hidingBudget(): SpendHiding {
    let sum = 0
    return (work) => {
        sum += work
        // written so that NaN and Infinity are refused too
        if (!(sum <= MAX_WORK)) {
            throw new Error('Hidden Lines needs too much calculation. Use fewer lines or points, or switch Fill off.')
        }
    }
}

/** The shared loop: the visible pieces, and the pen of the shape of each. */
function occludePieces(
    shapes: readonly OccludeShape[],
    frame: Size,
    fullRes: number,
    draftRes: number,
    minPiece: number
): { out: number[][]; pens: number[] } {
    const wanted = fullRes < draftRes && isDraft() ? draftRes : fullRes
    const mask = maskOf(shapes, frame, wanted)
    const { res } = mask
    // as integers: read as they are, JavaScriptCore keeps them as floats, and the loop took up to 18 % longer
    const i0 = mask.i0 | 0
    const j0 = mask.j0 | 0
    const W = mask.W | 0
    const H = mask.H | 0
    // one bit per pixel, rows of WW 32-bit words: an eighth of the memory a byte per pixel takes, so filling the large
    // areas of most tools writes far less and sampling stays in the cache
    const WW = (W + 31) >>> 5
    const bits = new Int32Array(WW * H)
    const scratch = scratchFor(H)
    const covered = (x: number, y: number) => {
        const i = Math.floor(x / res) - i0
        const j = Math.floor(y / res) - j0
        return i >= 0 && j >= 0 && i < W && j < H && ((bits[j * WW + (i >>> 5)] >>> (i & 31)) & 1) === 1
    }

    // Where a line runs along the edge of a front shape, the mask pixels flicker between covered and visible. That
    // gives many tiny pieces, and each one plots as a dot. So short hidden gaps are bridged and short pieces dropped.
    const maxGap = 2 * res

    const out: number[][] = []
    const pens: number[] = []
    let pen = 1
    const flush = (piece: number[] | null) => {
        if (piece && longEnough(piece, minPiece)) {
            out.push(piece)
            pens.push(pen)
        }
    }
    for (let s = shapes.length - 1; s >= 0; s--) {
        const shape = shapes[s]
        for (let li = 0; li < shape.lines.length; li++) {
            const p = shape.lines[li]
            pen = shape.pens?.[li] ?? shape.pen ?? 1
            let cur: number[] | null = null
            // the piece before the current hidden stretch, and how long that stretch is so far
            let last = null as number[] | null
            let hidden = 0
            for (let i = 0; i + 3 < p.length; i += 2) {
                const ax = p[i]
                const ay = p[i + 1]
                const dx = p[i + 2] - ax
                const dy = p[i + 3] - ay
                // once: Math.hypot is a slow call in JavaScriptCore
                const length = Math.hypot(dx, dy)
                if (length > MAX_LENGTH) {
                    // it can not be drawn: the line goes on after it as a new piece
                    flush(cur ?? last)
                    cur = last = null
                    continue
                }
                const n = Math.min(MAX_STEPS, Math.max(1, Math.ceil(length / (res / 2))))
                const step = length / n
                // The steps before `ka` and from `kb` on are outside the mask, so never covered: each of the two runs is
                // taken in one go. Without this a segment far longer than the frame takes steps without a limit.
                let ka = 0
                let kb = n
                const clipped = n > MANY_STEPS
                if (clipped) {
                    ;[ka, kb] = stepsInMask(mask, ax, ay, dx, dy, n)
                }
                for (let k = 0; k < n; k++) {
                    const tm = (k + 0.5) / n
                    // where the run of steps from k ends
                    let end = k + 1
                    if (clipped && (k < ka || k >= kb)) end = k < ka ? ka : n
                    else if (covered(ax + dx * tm, ay + dy * tm)) {
                        if (cur) {
                            last = cur
                            cur = null
                            hidden = 0
                        }
                        hidden += step
                        continue
                    }
                    const x0 = ax + (dx * k) / n
                    const y0 = ay + (dy * k) / n
                    const x1 = ax + (dx * end) / n
                    const y1 = ay + (dy * end) / n
                    if (!cur) {
                        if (last && hidden <= maxGap) {
                            last.push(x0, y0, x1, y1)
                            cur = last
                        } else {
                            flush(last)
                            cur = [x0, y0, x1, y1]
                        }
                        last = null
                    } else if (k > 0) {
                        // the previous step is on the same segment: extend it instead of adding a collinear point
                        cur[cur.length - 2] = x1
                        cur[cur.length - 1] = y1
                    } else cur.push(x1, y1)
                    k = end - 1
                }
            }
            flush(cur ?? last)
        }
        fill(bits, WW, W, H, i0, j0, res, shapes[s].fill ?? shapes[s].lines, scratch)
    }
    return { out, pens }
}

/**
 * `polylineLength(points) >= min`, without the rest of the sum once it reaches `min` (Math.hypot is a slow call in
 * JavaScriptCore, and most pieces are long). The partial sums never shrink, so only a NaN length further on (which
 * makes the whole sum NaN) can still change the answer; the rest of the points are checked for that.
 */
export function longEnough(points: readonly number[], min: number): boolean {
    let total = 0
    let i = 2
    for (; i + 1 < points.length && !(total >= min); i += 2) {
        total += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
    }
    if (!(total >= min)) return false
    for (; i + 1 < points.length; i += 2) {
        const dx = points[i] - points[i - 2]
        const dy = points[i + 1] - points[i - 1]
        // Math.hypot is NaN for a NaN argument unless the other one is infinite
        if ((Number.isNaN(dx) || Number.isNaN(dy)) && Math.abs(dx) !== Infinity && Math.abs(dy) !== Infinity)
            return false
    }
    return true
}

/**
 * Row crossings for `fill`, kept for one `occlude` call: per row the x of each crossing, apart for edges going down
 * and up. `upAt` / `downAt` start as zeros and are zeroed again after each fill.
 */
interface Scratch {
    upAt: Int32Array
    downAt: Int32Array
    ups: Float64Array
    downs: Float64Array
}

function scratchFor(H: number): Scratch {
    return {
        upAt: new Int32Array(H + 1),
        downAt: new Int32Array(H + 1),
        ups: new Float64Array(256),
        downs: new Float64Array(256),
    }
}

/**
 * Sets the pixels whose centers are inside the contours (nonzero rule); mask pixel (i, j) is grid pixel (i0 + i, j0 + j). Each row's crossings are collected in flat
 * arrays (counted first, then written), sorted, and walked in x order to find where the winding number is not 0.
 */
function fill(
    mask: Int32Array,
    WW: number,
    W: number,
    H: number,
    i0: number,
    j0: number,
    res: number,
    contours: readonly number[][],
    sc: Scratch
): void {
    const { upAt, downAt } = sc
    let jlo = H
    let jhi = -1
    // pass 1: crossings per row, counted one slot further on (upAt[j + 1] for row j)
    for (const p of contours) {
        for (let i = 0; i + 3 < p.length; i += 2) {
            const y0 = p[i + 1]
            const y1 = p[i + 3]
            if (y0 === y1) continue
            const ja = Math.max(0, Math.ceil(Math.min(y0, y1) / res - 0.5) - j0)
            const jb = Math.min(H - 1, Math.ceil(Math.max(y0, y1) / res - 0.5) - 1 - j0)
            if (jb < ja) continue
            const at = y1 > y0 ? upAt : downAt
            for (let j = ja; j <= jb; j++) at[j + 1]++
            if (ja < jlo) jlo = ja
            if (jb > jhi) jhi = jb
        }
    }
    if (jhi < jlo) return
    // running totals: row j's crossings go to at[j] .. at[j + 1]
    for (let j = jlo; j <= jhi; j++) {
        upAt[j + 1] += upAt[j]
        downAt[j + 1] += downAt[j]
    }
    // an eighth more than now, so that shapes that grow a little each time do not need new arrays each time
    if (sc.ups.length < upAt[jhi + 1]) sc.ups = new Float64Array(Math.ceil(upAt[jhi + 1] * 1.125))
    if (sc.downs.length < downAt[jhi + 1]) sc.downs = new Float64Array(Math.ceil(downAt[jhi + 1] * 1.125))
    const { ups, downs } = sc
    // pass 2: write the crossings; afterwards at[j] is where row j ends (it was moved on as a write cursor)
    for (const p of contours) {
        for (let i = 0; i + 3 < p.length; i += 2) {
            const y0 = p[i + 1]
            const y1 = p[i + 3]
            if (y0 === y1) continue
            const ja = Math.max(0, Math.ceil(Math.min(y0, y1) / res - 0.5) - j0)
            const jb = Math.min(H - 1, Math.ceil(Math.max(y0, y1) / res - 0.5) - 1 - j0)
            const x0 = p[i]
            const dx = p[i + 2] - x0
            const dy = y1 - y0
            // the same expression as for one crossing at a time, so the result does not move by a rounding step
            if (y1 > y0) for (let j = ja; j <= jb; j++) ups[upAt[j]++] = x0 + (dx * ((j + j0 + 0.5) * res - y0)) / dy
            else for (let j = ja; j <= jb; j++) downs[downAt[j]++] = x0 + (dx * ((j + j0 + 0.5) * res - y0)) / dy
        }
    }
    for (let j = jlo; j <= jhi; j++) {
        let u = j === jlo ? 0 : upAt[j - 1]
        let d = j === jlo ? 0 : downAt[j - 1]
        const ue = upAt[j]
        const de = downAt[j]
        if (ue - u > 1) sortRange(ups, u, ue)
        if (de - d > 1) sortRange(downs, d, de)
        // walk both sorted lists in x order; the order of equal x never changes which pixel centers are inside
        let winding = 0
        let start = 0
        while (u < ue || d < de) {
            const up = d >= de || (u < ue && ups[u] <= downs[d])
            const x = up ? ups[u++] : downs[d++]
            const was = winding
            winding += up ? 1 : -1
            if (was === 0) start = x
            else if (winding === 0) {
                const ia = Math.max(0, Math.ceil(start / res - 0.5) - i0)
                const ib = Math.min(W - 1, Math.ceil(x / res - 0.5) - 1 - i0)
                if (ib >= ia) setBits(mask, j * WW, ia, ib)
            }
        }
    }
    upAt.fill(0, jlo, jhi + 2)
    downAt.fill(0, jlo, jhi + 2)
}

/** Lines in one flat point list (structured-cloneable, transferable); `ends[i]` is where line i ends in `points`. */
export interface PackedLines {
    points: Float64Array
    ends: Uint32Array
}

export function packLines(lines: readonly number[][]): PackedLines {
    const ends = new Uint32Array(lines.length)
    let n = 0
    lines.forEach((l, i) => (ends[i] = n += l.length))
    const points = new Float64Array(n)
    // a plain loop: in WebKit, `set` from an array took about three times as long
    let at = 0
    for (const l of lines) for (let k = 0; k < l.length; k++) points[at++] = l[k]
    return { points, ends }
}

/** The number of points of all lines. */
export function pointsOf({ ends }: PackedLines): number {
    return ends.length > 0 ? ends[ends.length - 1] / 2 : 0
}

/** Lines packed with the part each belongs to (`parts[i]` indexes the pen list given to `unpackParts`). */
export interface PackedParts extends PackedLines {
    parts: Uint16Array
}

/** Packs a geometry whose `pen` field holds the part index of each line. */
export function packParts(g: Geometry): PackedParts {
    return { ...packLines(g.map((l) => l.points)), parts: Uint16Array.from(g, (l) => l.pen) }
}

/** The lines of `packed` on the pen `pens[part]` of their part. */
export function unpackParts({ parts, ...lines }: PackedParts, pens: readonly number[]): Geometry {
    return unpackLines(lines).map((l, i) => ({ pen: pens[parts[i]], points: l.points }))
}

/** The lines of `packed` with the part each belongs to (the points are a copy). */
export function unpackPieces({ parts, ...lines }: PackedParts): { part: number; points: number[] }[] {
    return unpackLines(lines).map((l, i) => ({ part: parts[i], points: l.points }))
}

export function unpackLines({ points, ends }: PackedLines, pen = 1): Geometry {
    const out: Geometry = []
    let start = 0
    for (const end of ends) {
        // a plain loop: `Array.from` of a typed array took about four times as long in V8, twice in WebKit
        const line: number[] = []
        for (let k = start; k < end; k++) line.push(points[k])
        out.push({ pen, points: line })
        start = end
    }
    return out
}

/** The last grid cell of `joinLines` that has a next one: a 64-bit number counts in ones up to 2^53. */
const MAX_CELL = 2 ** 52

/**
 * Joins lines whose end lies within `tol` of another line's start into one polyline (the joining point is kept
 * once), so pieces cut apart by `occlude` plot without a pen lift.
 */
export function joinLines(lines: readonly number[][], tol: number): number[][] {
    const n = lines.length
    // line starts by grid cell; one number per cell, distinct for every cell up to kilometres from the origin
    const cell = (gx: number, gy: number) => gx * 67_108_864 + gy
    const starts = new Map<number, number[]>()
    lines.forEach((l, i) => {
        const k = cell(Math.round(l[0] / tol), Math.round(l[1] / tol))
        let list = starts.get(k)
        if (!list) starts.set(k, (list = []))
        list.push(i)
    })

    const next = new Int32Array(n).fill(-1)
    const hasPrev = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
        const ex = lines[i][lines[i].length - 2]
        const ey = lines[i][lines[i].length - 1]
        const cx = Math.round(ex / tol)
        const cy = Math.round(ey / tol)
        // further out the next cell has the same number, and the loops below would never end
        if (Math.abs(cx) > MAX_CELL || Math.abs(cy) > MAX_CELL) continue
        search: for (let gx = cx - 1; gx <= cx + 1; gx++) {
            for (let gy = cy - 1; gy <= cy + 1; gy++) {
                for (const j of starts.get(cell(gx, gy)) ?? []) {
                    if (j === i || hasPrev[j] || Math.hypot(lines[j][0] - ex, lines[j][1] - ey) > tol) continue
                    next[i] = j
                    hasPrev[j] = 1
                    break search
                }
            }
        }
    }

    const out: number[][] = []
    const visited = new Uint8Array(n)
    const follow = (i: number) => {
        const chain = [...lines[i]]
        visited[i] = 1
        for (let j = next[i]; j >= 0 && !visited[j]; j = next[j]) {
            visited[j] = 1
            for (let k = 2; k < lines[j].length; k++) chain.push(lines[j][k])
        }
        out.push(chain)
    }
    for (let i = 0; i < n; i++) if (!hasPrev[i] && !visited[i]) follow(i)
    // what is left are closed loops of pieces
    for (let i = 0; i < n; i++) if (!visited[i]) follow(i)
    return out
}

/** `joinLines` per pen: lines never join across pens. Pens come out in order of first appearance. */
export function joinByPen(g: Geometry, tol: number): Geometry {
    const groups = new Map<number, number[][]>()
    for (const l of g) {
        let list = groups.get(l.pen)
        if (!list) groups.set(l.pen, (list = []))
        list.push(l.points)
    }
    const out: Geometry = []
    for (const [pen, lines] of groups) for (const points of joinLines(lines, tol)) out.push({ pen, points })
    return out
}

/** Sets bits ia..ib (inclusive) of the mask row that starts at word `row`. */
function setBits(mask: Int32Array, row: number, ia: number, ib: number): void {
    const wa = row + (ia >>> 5)
    const wb = row + (ib >>> 5)
    // the bits from ia up in its word, and the bits up to ib in its word
    const head = -1 << (ia & 31)
    const tail = -1 >>> (31 - (ib & 31))
    if (wa === wb) mask[wa] |= head & tail
    else {
        mask[wa] |= head
        // a loop: the spans are short, and a call of the built-in fill costs more than the stores
        for (let w = wa + 1; w < wb; w++) mask[w] = -1
        mask[wb] |= tail
    }
}

/** Sorts a[from..to) in place: insertion sort for the few crossings of a usual row, the built-in sort for many. */
function sortRange(a: Float64Array, from: number, to: number): void {
    if (to - from > 16) {
        a.subarray(from, to).sort()
        return
    }
    for (let i = from; i < to; i++) {
        const v = a[i]
        // NaN sorts last in the built-in sort, and `>` can not place it
        if (v !== v) {
            a.subarray(from, to).sort()
            return
        }
        let k = i - 1
        while (k >= from && a[k] > v) {
            a[k + 1] = a[k]
            k--
        }
        a[k + 1] = v
    }
}

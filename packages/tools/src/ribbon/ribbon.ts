import { penListParam } from '../border'
import { polylineLength } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import type { ParamValues } from '../define'
import { FULL_TOLERANCE, limited, MAX_PEAK, ZERO_FIELD, type Field, type Spend } from '../graph/field'
import { defineNode, type ShapeLines, type ShapePaints } from '../graph/types'
import { shapeGeometry } from '../nodes/ramp-colours'
import {
    DRAFT_RES,
    joinByPen,
    MIN_PIECE_MM,
    occludeGeometry,
    packParts,
    unpackPieces,
    type OccludeShape,
    type PackedParts,
} from '../occlude'

const ribbon = 'Ribbon'
const swirl = 'Swirl'
const courses = 'Courses'
const offset = 'Offset'
const color = 'Color'

/** The params of the Ribbon tool, in panel order: the template takes their order, defaults, resets and hints. */
export const ribbonSheet = {
    width: {
        kind: 'number',
        label: 'Ribbon Width',
        section: ribbon,
        unit: 'mm',
        min: 1,
        max: 12,
        default: 5,
        step: 0.1,
        hint: 'How wide each ribbon is.',
        visual: 'size',
    },
    ribbons: {
        kind: 'number',
        label: 'Ribbons',
        section: ribbon,
        min: 1,
        max: 6,
        default: 2,
        step: 1,
        hint: 'How many ribbons run side by side across the frame.',
    },
    seed: { kind: 'seed', label: 'Seed', section: ribbon, default: 0.3141, hint: 'Picks other swirls.' },

    size: {
        kind: 'number',
        label: 'Swirl Size',
        section: swirl,
        unit: 'mm',
        min: 30,
        max: 600,
        default: 200,
        step: 1,
        hint: 'The length of ribbon in one full swirl (there and back).',
    },
    curl: {
        kind: 'number',
        label: 'Curl',
        section: swirl,
        min: 0.2,
        max: 1.5,
        default: 1.2,
        step: 0.01,
        hint: 'How far each swirl turns: below 1 the ribbon stays a wave, at 1 the bends stand upright, above 1 they lean over and close into loops.',
    },
    lean: {
        kind: 'number',
        label: 'Lean',
        section: swirl,
        min: -1,
        max: 1,
        default: 0.5,
        step: 0.01,
        hint: 'Which way the swirls lean over, and how far: forward (above 0) or back (below 0).',
    },
    variation: {
        kind: 'number',
        label: 'Variation',
        section: swirl,
        min: 0,
        max: 2,
        default: 0.8,
        step: 0.01,
        hint: 'How much the swirls differ in size, length and lean along the ribbon. At 0 all swirls are the same.',
        visual: 'noise',
    },
    sides: {
        kind: 'number',
        label: 'Swing Variation',
        section: swirl,
        min: 0,
        max: 2,
        default: 0.5,
        step: 0.01,
        hint: 'How much the swing differs from bend to bend, left and right: at 0 all bends swing about as far, higher, small and large bends mix more and more.',
    },

    generations: {
        kind: 'number',
        label: 'Courses',
        section: courses,
        min: 2,
        max: 300,
        default: 60,
        step: 1,
        hint: 'How many courses of each ribbon are stacked. Each newer course hides the older ones below it.',
    },
    step: {
        kind: 'number',
        label: 'Course Step',
        section: courses,
        unit: 'mm',
        min: 0.1,
        max: 10,
        default: 1,
        step: 0.05,
        hint: 'About how far apart the courses lie, across the ribbon: the swirls move on along the ribbon by this much from one course to the next. Large steps put the lines further apart.',
        visual: 'spacing',
    },
    front: {
        kind: 'select',
        label: 'In Front',
        section: courses,
        options: [
            { value: 'lower', label: 'Lower' },
            { value: 'upper', label: 'Upper' },
        ],
        default: 'lower',
        hint: 'Where ribbons overlap (two ribbons, or one ribbon close to itself): whether the lower or the upper part lies in front.',
    },
    grow: {
        kind: 'number',
        label: 'Grow',
        section: courses,
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        hint: 'How much the swirls grow from the oldest course to the newest. At 0 all courses are the same.',
    },

    shift: {
        kind: 'number',
        label: 'Shift',
        section: offset,
        unit: 'mm',
        min: 0,
        max: 300,
        default: 0,
        step: 0.5,
        hint: 'How far the oldest course lies from the newest one, in a straight line in the Shift Direction. The courses between are spread along this line.',
    },
    shiftAngle: {
        kind: 'number',
        label: 'Shift Direction',
        section: offset,
        unit: '°',
        min: -180,
        max: 180,
        default: 90,
        step: 1,
        hint: 'Which way the older courses move: 0° is to the right, 90° is up, -90° is down.',
    },
    shiftEase: {
        kind: 'number',
        label: 'Shift Ease',
        section: offset,
        min: -1,
        max: 1,
        default: 0,
        step: 0.01,
        hint: 'How the courses are spread along the shift: at 0 evenly; above 0 the newer courses stay close and the older ones spread far apart; below 0 the other way round.',
    },
    wobble: {
        kind: 'number',
        label: 'Wobble',
        section: offset,
        unit: 'mm',
        min: 0,
        max: 300,
        default: 0,
        step: 0.5,
        hint: 'How far the courses swing off the straight shift, irregularly but gradually, in any direction. The newest course stays in place.',
    },
    wobbleBends: {
        kind: 'number',
        label: 'Wobble Bends',
        section: offset,
        min: 1,
        max: 12,
        default: 3,
        step: 0.5,
        hint: 'About how many times the wobble changes direction from the newest course to the oldest: few bends make one wide sweep, many bends a wavy path.',
    },

    background: {
        kind: 'color',
        label: 'Background',
        section: color,
        only: 'color',
        default: '#f7eab8',
        hint: 'The color between the lines.',
    },
    lineColor: {
        kind: 'color',
        label: 'Line Color',
        section: color,
        only: 'color',
        default: '#222222',
        hint: 'The color of the lines.',
    },
    strokeWidth: {
        kind: 'number',
        label: 'Stroke Width',
        section: color,
        only: 'color',
        unit: 'mm',
        min: 0.05,
        max: 1,
        default: 0.15,
        step: 0.01,
        hint: 'How thick the lines are drawn.',
        visual: 'stroke',
    },
    pens: penListParam('The pens, spread evenly from the oldest course to the newest.'),
} as const

/** The params of the ribbon lines: the keys of the sheet that shape the lines, but not the seed, with the same specs. */
const linesParams = {
    width: ribbonSheet.width,
    ribbons: ribbonSheet.ribbons,
    size: ribbonSheet.size,
    curl: ribbonSheet.curl,
    lean: ribbonSheet.lean,
    variation: ribbonSheet.variation,
    sides: ribbonSheet.sides,
    generations: ribbonSheet.generations,
    step: ribbonSheet.step,
    front: ribbonSheet.front,
    grow: ribbonSheet.grow,
    shift: ribbonSheet.shift,
    shiftAngle: ribbonSheet.shiftAngle,
    shiftEase: ribbonSheet.shiftEase,
    wobble: ribbonSheet.wobble,
    wobbleBends: ribbonSheet.wobbleBends,
}

type P = ParamValues<typeof linesParams>

interface Data {
    /** The visible lines; the part index is the course (0 is the oldest, `count - 1` the newest). */
    lines: PackedParts
    count: number
}

/** Points per swirl at most, and per ribbon width at least: tight loops stay round. */
const POINTS_PER_SWIRL = 160
const POINTS_PER_WIDTH = 3

/** The distance between centerline points along the ribbon. */
function spacing(p: P): number {
    return Math.min(p.size / POINTS_PER_SWIRL, p.width / POINTS_PER_WIDTH)
}

/** Unit left normals of the centerline (from the neighbors). */
function normals(xs: number[], ys: number[]): [Float64Array, Float64Array] {
    const n = xs.length
    const nx = new Float64Array(n)
    const ny = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1)
        const b = Math.min(n - 1, i + 1)
        const tx = xs[b] - xs[a]
        const ty = ys[b] - ys[a]
        const len = Math.hypot(tx, ty) || 1
        nx[i] = -ty / len
        ny[i] = tx / len
    }
    return [nx, ny]
}

/** Where segments a→b and c→d cross: the fraction along a→b, or -1. */
function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
    const rx = bx - ax
    const ry = by - ay
    const sx = dx - cx
    const sy = dy - cy
    const den = rx * sy - ry * sx
    if (den === 0) return -1
    const t = ((cx - ax) * sy - (cy - ay) * sx) / den
    const u = ((cx - ax) * ry - (cy - ay) * rx) / den
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1
}

/**
 * Cuts the small loops out of an edge (flat points): where the edge crosses itself within `window` points, the points
 * between go and the crossing takes their place. An edge on the inside of a turn tighter than half the ribbon width
 * makes such a loop; the real loops of the ribbon are far longer than the window and stay.
 */
function untangle(pts: number[], window: number): number[] {
    const out: number[] = []
    const n = pts.length / 2
    let i = 0
    while (i < n) {
        out.push(pts[2 * i], pts[2 * i + 1])
        let next = i + 1
        for (let j = Math.min(n - 2, i + window); j >= i + 2; j--) {
            const t = cross(
                pts[2 * i],
                pts[2 * i + 1],
                pts[2 * i + 2],
                pts[2 * i + 3],
                pts[2 * j],
                pts[2 * j + 1],
                pts[2 * j + 2],
                pts[2 * j + 3]
            )
            if (t < 0) continue
            const x = pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t
            const y = pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t
            out.push(x, y)
            next = j + 1
            break
        }
        i = next
    }
    return out
}

/** The largest turn of the normal between two edge points (radians); a sharper turn gets an arc between them. */
const MAX_TURN = 0.15

/**
 * The two edges of the ribbon along centerline points `from..to`, as open lines; `nx, ny` are the normals of the
 * whole centerline. Where the centerline turns sharply (a crest that comes to a point), the edges go round it on an
 * arc. `window` is how many points an edge may run before it crosses itself and still count as a small loop to cut
 * (see `untangle`).
 */
function edges(
    xs: number[],
    ys: number[],
    nx: Float64Array,
    ny: Float64Array,
    w: number,
    window: number,
    from: number,
    to: number
): [number[], number[]] {
    const h = w / 2
    const left: number[] = []
    const right: number[] = []
    const push = (x: number, y: number, ux: number, uy: number) => {
        left.push(x + ux * h, y + uy * h)
        right.push(x - ux * h, y - uy * h)
    }
    for (let i = from; i <= to; i++) {
        if (i > from) {
            const turn = Math.atan2(nx[i - 1] * ny[i] - ny[i - 1] * nx[i], nx[i - 1] * nx[i] + ny[i - 1] * ny[i])
            const m = Math.ceil(Math.abs(turn) / MAX_TURN) - 1
            const cx = (xs[i - 1] + xs[i]) / 2
            const cy = (ys[i - 1] + ys[i]) / 2
            for (let j = 1; j <= m; j++) {
                const a = (turn * j) / (m + 1)
                const [c, s] = [Math.cos(a), Math.sin(a)]
                push(cx, cy, nx[i - 1] * c - ny[i - 1] * s, nx[i - 1] * s + ny[i - 1] * c)
            }
        }
        push(xs[i], ys[i], nx[i], ny[i])
    }
    return [untangle(left, window), untangle(right, window)]
}

/** A piece of a ribbon course: its shape, and the centerline points `from..to` of its ribbon it covers. */
interface Piece {
    shape: OccludeShape
    ribbon: number
    from: number
    to: number
}

/**
 * One course of a ribbon as pieces for `occlude`, in order along the ribbon. Each piece draws only its two edges and
 * covers the band between them, so where the ribbon crosses itself the piece drawn later hides the other one (see
 * `layer`), and the cuts between the pieces are never drawn. `points` is the number of centerline steps per piece.
 */
function pieces(
    xs: number[],
    ys: number[],
    w: number,
    window: number,
    points: number,
    ribbon: number,
    pen: number
): Piece[] {
    const [nx, ny] = normals(xs, ys)
    const n = xs.length
    // how sharply the ribbon turns at each point
    const turn = new Float64Array(n)
    for (let i = 1; i < n; i++) turn[i] = Math.abs(nx[i - 1] * ny[i] - ny[i - 1] * nx[i])
    const out: Piece[] = []
    for (let from = 0, to = 0; from < n - 1; from = to) {
        // cut where the ribbon is straightest, about `points` on: an edge loop of a tight turn never spans a cut
        to = n - 1
        if (from + 2 * points < n - 1) {
            to = from + Math.ceil(points / 2)
            for (let i = to + 1; i <= from + Math.floor((points * 3) / 2); i++) if (turn[i] < turn[to]) to = i
        }
        const [left, right] = edges(xs, ys, nx, ny, w, window, from, to)
        const fill = [...left]
        for (let i = right.length - 2; i >= 0; i -= 2) fill.push(right[i], right[i + 1])
        fill.push(fill[0], fill[1])
        out.push({ shape: { lines: [left, right], fill: [fill], pen }, ribbon, from, to })
    }
    return out
}

/**
 * The pieces of one course back to front, as indices into `list`. Where two pieces
 * overlap (two stretches of ribbon closer than the width), the stretch that lies lower on the page is in front (the
 * higher one with `upper`): its mean y over `around` centerline points each way from where the two come closest is
 * larger. A whole loop that bulges upward so lies behind the ribbon it crosses. Every overlap is decided once for the
 * pair of stretches, so all pieces of one crossing agree. Pieces with no overlap keep their order; a cycle (rare) is
 * broken in that order too.
 */
function layer(list: Piece[], lines: Course[], w: number, around: number, upper: boolean): number[] {
    const n = list.length
    // centerline bounds of each piece: x0, y0, x1, y1
    const box = new Float64Array(4 * n)
    list.forEach(({ ribbon, from, to }, a) => {
        const [xs, ys] = lines[ribbon]
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
        for (let i = from; i <= to; i++) {
            if (xs[i] < x0) x0 = xs[i]
            if (xs[i] > x1) x1 = xs[i]
            if (ys[i] < y0) y0 = ys[i]
            if (ys[i] > y1) y1 = ys[i]
        }
        box.set([x0, y0, x1, y1], 4 * a)
    })
    // sums of y per ribbon, for the mean y of any stretch
    const sums = lines.map(([, ys]) => {
        const sum = new Float64Array(ys.length + 1)
        for (let i = 0; i < ys.length; i++) sum[i + 1] = sum[i] + ys[i]
        return sum
    })
    // how low the stretch around point i lies; with `upper`, how high
    const depth = (ribbon: number, i: number) => {
        const sum = sums[ribbon]
        const a = Math.max(0, i - around)
        const b = Math.min(sum.length - 1, i + around + 1)
        return ((upper ? -1 : 1) * (sum[b] - sum[a])) / (b - a)
    }
    // behind[b] lists the pieces that must be drawn before piece b
    const behind: number[][] = list.map(() => [])
    // only the pairs whose bounds come within the width: from left to right, each piece with the ones that start before
    // it ends
    const byX = Array.from(list.keys()).sort((a, b) => box[4 * a] - box[4 * b])
    for (let s = 0; s < n; s++) {
        for (let u = s + 1; u < n && box[4 * byX[u]] - w <= box[4 * byX[s] + 2]; u++) {
            // the earlier piece along the ribbons is `a`, as in the order of `list`
            const a = Math.min(byX[s], byX[u])
            const b = Math.max(byX[s], byX[u])
            if (box[4 * a + 1] - w > box[4 * b + 3] || box[4 * b + 1] - w > box[4 * a + 3]) continue
            const pa = list[a]
            const pb = list[b]
            // neighbors along one ribbon only meet at their cut
            if (pa.ribbon === pb.ribbon && (pa.to === pb.from || pb.to === pa.from)) continue
            const [ax, ay] = lines[pa.ribbon]
            const [bx, by] = lines[pb.ribbon]
            let [best, ia, ib] = [w * w, -1, -1]
            for (let i = pa.from; i <= pa.to; i++) {
                for (let j = pb.from; j <= pb.to; j++) {
                    const d = (ax[i] - bx[j]) ** 2 + (ay[i] - by[j]) ** 2
                    if (d < best) {
                        best = d
                        ia = i
                        ib = j
                    }
                }
            }
            if (ia < 0) continue
            const [da, db] = [depth(pa.ribbon, ia), depth(pb.ribbon, ib)]
            if (da < db) behind[b].push(a)
            else if (db < da) behind[a].push(b)
        }
    }
    // in order, each piece once all the pieces behind it are drawn
    const done = new Uint8Array(n)
    const order: number[] = []
    // the first piece not drawn yet
    let first = 0
    while (order.length < n) {
        while (done[first]) first++
        let pick = -1
        for (let i = first; i < n && pick < 0; i++) if (!done[i] && behind[i].every((j) => done[j])) pick = i
        if (pick < 0) pick = first
        done[pick] = 1
        order.push(pick)
    }
    return order
}

/** Edge pieces of one course closer than this (mm) at their ends are joined into one line. */
const JOIN_MM = 0.25

/** Where segments a→b and c→d of a centerline cross: the fraction along a→b, or -1. */
function segmentCross(xs: number[], ys: number[], a: number, c: number): number {
    return cross(xs[a], ys[a], xs[a + 1], ys[a + 1], xs[c], ys[c], xs[c + 1], ys[c + 1])
}

/** The segments of a centerline by the grid cell of their start; the segments of one cell are in rising order. */
interface SegmentGrid {
    size: number
    mask: number
    /** `items[starts[c] .. starts[c + 1]]` are the segments of cell `c` */
    starts: Int32Array
    items: Int32Array
}

/** The cell of a grid position: cells share a slot now and then, which only adds segments to test. */
const slot = (gx: number, gy: number, mask: number) => (Math.imul(gx, 73856093) ^ Math.imul(gy, 19349663)) & mask

function segmentGrid(xs: number[], ys: number[], size: number): SegmentGrid {
    const n = Math.max(0, xs.length - 1)
    let slots = 2
    while (slots < 2 * n) slots *= 2
    const mask = slots - 1
    const cell = new Int32Array(n)
    const starts = new Int32Array(slots + 1)
    for (let i = 0; i < n; i++) {
        cell[i] = slot(Math.floor(xs[i] / size), Math.floor(ys[i] / size), mask)
        starts[cell[i] + 1]++
    }
    for (let c = 0; c < slots; c++) starts[c + 1] += starts[c]
    const next = starts.slice(0, slots)
    const items = new Int32Array(n)
    for (let i = 0; i < n; i++) items[next[cell[i]]++] = i
    return { size, mask, starts, items }
}

/**
 * The first place along a centerline, from point `start` on, where it crosses itself: the segments [a, b] (with the
 * longest loop from a), or null. A loop of fewer than `gap` points is the edge of a tight turn, not a crossing. The
 * cells of the grid are larger than a segment is long, so a crossing segment starts in the same cell or one next to it.
 */
function firstCrossing(xs: number[], ys: number[], gap: number, grid: SegmentGrid, start = 0): [number, number] | null {
    const { size, mask, starts, items } = grid
    const n = xs.length
    for (let i = start; i + 1 < n; i++) {
        const gx = Math.floor(xs[i] / size)
        const gy = Math.floor(ys[i] / size)
        let b = -1
        for (let cx = gx - 1; cx <= gx + 1; cx++) {
            for (let cy = gy - 1; cy <= gy + 1; cy++) {
                const c = slot(cx, cy, mask)
                // from the last segment back: only those far enough on, and further than the crossing found
                for (let at = starts[c + 1] - 1; at >= starts[c]; at--) {
                    const j = items[at]
                    if (j < i + gap || j <= b) break
                    if (segmentCross(xs, ys, i, j) >= 0) b = j
                }
            }
        }
        if (b >= 0) return [i, b]
    }
    return null
}

/** A loop of fewer points than this (for width `w`, spacing `ds`) is the edge of a tight turn, not a crossing. */
const loopGap = (w: number, ds: number) => Math.ceil((2 * w) / ds) + 2

/**
 * The places where a course crosses itself, as stretches of bend phase [from, to]. `size` is the grid cell for the
 * search (a little more than the spacing of the points).
 */
function loops([xs, ys, ms]: number[][], gap: number, size: number): [number, number][] {
    const out: [number, number][] = []
    const grid = segmentGrid(xs, ys, size)
    for (let c = firstCrossing(xs, ys, gap, grid); c; c = firstCrossing(xs, ys, gap, grid, c[1] + 1)) {
        out.push([ms[c[0]], ms[c[1] + 1]])
    }
    return out
}

/** Each round of flattening lowers the bend angle by this share where a loop was found... */
const FLATTEN = 0.12
/** ...over the loop and this much bend phase (radians) each way, fading out smoothly. */
const FLATTEN_PAD = Math.PI / 2
/** Rounds of flattening at most (four are enough in all the cases tried). */
const FLATTEN_ROUNDS = 25
/** The loops are looked for in one course of this many first (and in the newest), then in all of them. */
const FLATTEN_SAMPLE = 8

/** One course of one ribbon: the x and y of its centerline points. */
type Course = [xs: number[], ys: number[]]

/** The centerline turns no tighter than this many ribbon widths of radius (the inner edge stays clear of a fold). */
const MIN_RADIUS = 0.75

/** The terms of the series of J0 in x²/4: (-1)^m / (m!)². */
const J0_TERMS = [1, -1, 1 / 4, -1 / 36, 1 / 576, -1 / 14400, 1 / 518400, -1 / 25401600, 1 / 1625702400]

/**
 * The Bessel function J0, for 0 <= x <= 2 (its series): a curve whose direction swings as `a·sin φ` reaches J0(a)
 * across for each unit of its length.
 */
function besselJ0(x: number): number {
    const q = (x * x) / 4
    let sum = 0
    for (let m = J0_TERMS.length - 1; m >= 0; m--) sum = sum * q + J0_TERMS[m]
    return sum
}

/** One line through a pattern: a signal of one ribbon at one course. */
interface Track {
    field: Field
    /** The signal: its place across the pattern. */
    lane: number
    ribbon: number
    z: number
}

/** Whether a pattern can change the lines: an input with no wire is 0 everywhere. */
const isRead = (strength: number, field: Field) => strength > 0 && field !== ZERO_FIELD

/** What each further ribbon adds to the seed. */
const RIBBON_SEED = 0.1234567

const plainCtx = { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance: FULL_TOLERANCE } as const

/** The values of the pattern at the places `x` of a track, limited to ±`MAX_PEAK`. */
function readTrack({ field, lane, ribbon, z }: Track, frame: Size, x: Float64Array): Float64Array {
    const side = Math.min(frame.w, frame.h)
    const values = new Float64Array(x.length)
    const filled = (v: number) => new Float64Array(x.length).fill(v)
    field.sample(
        {
            x,
            y: filled(lane + ribbon * 7.3),
            z: filled(z),
            rows: 1,
            sizeX: 1,
            sizeY: 1,
            frame: { w: side, h: side },
            strand: { lane: filled(lane), seed: ribbon * RIBBON_SEED },
        },
        plainCtx,
        values
    )
    for (let i = 0; i < values.length; i++) values[i] = limited(values[i], MAX_PEAK)
    return values
}

/** The pattern along the ribbon is taken at the points of a grid with this many for each unit, and blended between. */
const GRID_PER_UNIT = 32
const NOISE_GRID = 1 / GRID_PER_UNIT
/** The grid points that one `sample` call reads. */
const BLOCK = 64
/** The places of block `n` of the grid. */
const blockPlaces = (n: number) => Float64Array.from({ length: BLOCK }, (_, k) => (n * BLOCK + k) * NOISE_GRID)

/**
 * The pattern along `x` on a track, for an `x` that only grows: its values at the points of a grid, blended smoothly
 * between them (Catmull-Rom). The pattern changes slowly along the ribbon, so this takes far fewer values than one for
 * each point of the ribbon. `kept` holds the blocks of grid points read so far, for the next track with the same
 * arguments.
 */
export function noiseTrack(track: Track, frame: Size, kept: Map<number, Float64Array>): (x: number) => number {
    // the last block, so that the map is asked only when the block changes
    let block = NaN
    let values: Float64Array = new Float64Array(0)
    const value = (i: number) => {
        const n = Math.floor(i / BLOCK)
        if (n !== block) {
            values = kept.get(n) ?? readTrack(track, frame, blockPlaces(n))
            kept.set(n, values)
            block = n
        }
        return values[i - n * BLOCK]
    }
    // the pattern at the grid points at - 1 .. at + 2
    let at = NaN
    let [a, b, c, d] = [0, 0, 0, 0]
    return (x) => {
        const i = Math.floor(x / NOISE_GRID)
        if (i === at + 1) [a, b, c, d] = [b, c, d, value(i + 2)]
        else if (i !== at) [a, b, c, d] = [value(i - 1), value(i), value(i + 1), value(i + 2)]
        at = i
        const f = x / NOISE_GRID - i
        return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    }
}

/**
 * The mean x of a centerline over one full swirl of bend phase (2π) around point `c`, weighted by bend phase. Each
 * course moves its swirls on by the same bend phase, and for a curve that repeats with the bend phase this mean then
 * moves by the same distance from one course to the next. (The x of point `c` alone moves by `step·cos θ` at that
 * point: the gaps between the courses would grow, close and open again along the stack, and the lines bunch.)
 */
function swirlMeanX(xs: number[], ms: number[], c: number): number {
    const lo = ms[c] - Math.PI
    const hi = ms[c] + Math.PI
    let sum = 0
    let span = 0
    for (let i = 1; i < xs.length; i++) {
        const a = Math.max(lo, ms[i - 1])
        const b = Math.min(hi, ms[i])
        if (b <= a) continue
        const d = ms[i] - ms[i - 1]
        // x at the phases a and b, straight between the two points
        const xa = xs[i - 1] + ((xs[i] - xs[i - 1]) * (a - ms[i - 1])) / d
        const xb = xs[i - 1] + ((xs[i] - xs[i - 1]) * (b - ms[i - 1])) / d
        sum += ((xa + xb) / 2) * (b - a)
        span += b - a
    }
    return span > 0 ? sum / span : xs[c]
}

/** The points of one course at most (a safety limit). */
const MAX_POINTS = 200_000

/** Curl 1 turns the ribbon a quarter turn at each bend. */
const CURL_ANGLE = Math.PI / 2
/** The bend angle never goes past this (radians): a little past it the bends close and cross themselves. */
const MAX_ANGLE = 1.95
/** The skew of the bends at Lean 1 (Kinoshita's J_s). */
const SKEW = 0.05
/** The flatness of the bends (Kinoshita's J_f): fuller, rounder bend tops. */
const FLAT = 0.02

/** How far the length of a half-bend may differ at Swing Variation 1: up to this factor longer or shorter (squared at 2). */
const SIDE_RANGE = 1.7

/** A repeatable pseudo-random number 0..1 for an integer and a seed. */
function hash(j: number, seed: number): number {
    const x = Math.sin(j * 127.1 + seed * 311.7) * 43758.5453
    return x - Math.floor(x)
}

/**
 * The length factor of the ribbon at bend phase `phi`: each half-bend (one swing to the left or to the right) has its
 * own factor, and between the middles of two half-bends the factor blends smoothly, so the curve stays smooth.
 */
function sideFactor(phi: number, amount: number, seed: number): number {
    if (amount === 0) return 1
    const at = phi / Math.PI - 0.5
    const j = Math.floor(at)
    const f = at - j
    const blend = f * f * (3 - 2 * f)
    const h = hash(j, seed) * (1 - blend) + hash(j + 1, seed) * blend
    return Math.pow(SIDE_RANGE, amount * (2 * h - 1))
}

/** The noise of Drift turns about four times per unit; this makes one unit about one bend. */
const NOISE_BENDS = 0.3

/**
 * The offset of each course of a ribbon from where it would lie (`times`: 0 is the oldest course, 1 the newest): a
 * straight shift in one direction plus a wobble along a path through the pattern `field`, so the copies drift apart
 * irregularly but gradually. The newest course stays in place.
 */
export function offsetPaths(
    p: P,
    field: Field,
    ribbon: number,
    frame: Size,
    times: readonly number[]
): [number, number][] {
    const angle = (p.shiftAngle * Math.PI) / 180
    const f = p.wobbleBends * NOISE_BENDS
    // the last place is the newest course; one call for all: a call costs more than a place in a long chain of nodes
    const places = Float64Array.from([...times, 1], (t) => (1 - t) * f)
    const wobble = (lane: number) => {
        if (!isRead(p.wobble, field)) return () => 0
        const values = readTrack({ field, lane, ribbon, z: 0 }, frame, places)
        return (i: number) => 0.5 * p.wobble * (values[i] - values[times.length])
    }
    const wobbleX = wobble(211.7)
    const wobbleY = wobble(337.3)
    return times.map((t, i) => {
        const along = p.shift * (1 - t) ** (3 ** p.shiftEase)
        // y runs down the page, so up is -y
        return [along * Math.cos(angle) + wobbleX(i), -along * Math.sin(angle) + wobbleY(i)]
    })
}

/** How far the ribbon reaches past both side edges, so that its ends are never in the frame. */
const reachOf = (p: P) => p.size + p.width
/** Ribbon length each way from the middle of the frame: enough to reach past the edges however much it bends. */
const halfLength = (p: P, frame: Size) => (frame.w / 2 + reachOf(p)) * 5

/** The speeds along the ribbon at which the length and the lean of the bends read the pattern; the angle has 1. */
const LENGTH_SPEED = 0.6
const LEAN_SPEED = 0.8

/**
 * Counts the largest number of places that the ribbons can read, and one more calculation for each for their courses; in
 * a draft too: the same graph is always refused or never.
 */
function countWork(p: P, frame: Size, swirl: Field, wobble: Field, spend: Spend) {
    // One unit is two swirls. Each of the three tracks can read up to 131 places beyond its length: 5 at its ends, and
    // 126 to fill its first and last block. That is 393 together, so less than 6 blocks and 12.
    const grid = (halfLength(p, frame) / p.size) * GRID_PER_UNIT * (1 + LENGTH_SPEED + LEAN_SPEED)
    const places = (Math.ceil(grid) + 6 * BLOCK + 12) * p.generations * p.ribbons
    spend((isRead(p.variation, swirl) ? swirl.cost(FULL_TOLERANCE) : 0) + 1, places)
    // a place for each course and one more, in each of the two directions
    if (isRead(p.wobble, wobble)) spend(wobble.cost(FULL_TOLERANCE), 2 * (p.generations + 1) * p.ribbons)
}

/**
 * The centerline of one ribbon at each course, oldest first. The ribbon is a meander curve built from its direction:
 * along the ribbon the direction swings as `θ = A·sin φ + A³·(J_s·cos 3φ − J_f·sin 3φ)` (Kinoshita), so the bends
 * stand up, lean over and fill out like the bends of a ribbon in the air. The pattern `swirl` changes the bend angle
 * `A`, the bend length and the lean along the ribbon, so no two swirls are alike. With Swing Variation each half-bend
 * gets its own length (`sideFactor`): a longer half-bend swings further out to its side. The ribbon steers back to its
 * middle line `y`, slowly, so it stays in its strip.
 *
 * From one course to the next the bends move on by `step` along the ribbon and grow: the courses are close copies
 * of each other, and stacked they read as one ribbon folding through space. The courses read the pattern at places that
 * lie close together, so with a smooth one they stay in order.
 *
 * No course crosses itself: where a bend would close into a loop, its bend angle is lowered until it does not, in
 * every course alike.
 */
export function centerlines(p: P, frame: Size, y: number, ribbon: number, swirl: Field, wobble: Field): Course[] {
    const seed = (swirl.seed ?? 0) + ribbon * RIBBON_SEED
    const lambda = p.size
    const k = (Math.PI * 2) / lambda
    const ds = spacing(p)
    const v = p.variation
    const reach = reachOf(p)
    const half = halfLength(p, frame)
    const phase = seed * 977 * Math.PI
    const count = p.generations
    // where loops were found: [from, to] in bend phase; the bend angle is lowered there, in every course alike
    const flat: [number, number][] = []
    const damp = (m: number) => {
        let f = 1
        for (const [lo, hi] of flat) {
            const d = Math.max(0, lo - m, m - hi)
            if (d < FLATTEN_PAD) f *= 1 - FLATTEN * Math.cos(((d / FLATTEN_PAD) * Math.PI) / 2) ** 2
        }
        return f
    }
    // the largest turn from one point to the next
    const maxTurn = ds / (MIN_RADIUS * p.width)
    // A ribbon that swings by the bend angle reaches only J0 of its length across (see `besselJ0`): each course moves
    // its bends on by `step` / J0 along the ribbon, so the courses lie about `step` apart across the frame.
    const courseStep = p.step / besselJ0(Math.min(MAX_ANGLE, CURL_ANGLE * p.curl))
    // 0 at the oldest course, 1 at the newest
    const timeOf = (g: number) => (count > 1 ? g / (count - 1) : 1)
    // The rounds below make the courses again, but read no pattern twice: the offset of each course, and the blocks of
    // the pattern that it has read for its angle, length and lean.
    const every = Array.from({ length: count }, (_, g) => g)
    const offsets = offsetPaths(p, wobble, ribbon, frame, every.map(timeOf))
    const kept = Array.from({ length: count }, () => [0, 1, 2].map(() => new Map<number, Float64Array>()))
    const course = (g: number): number[][] => {
        const t = timeOf(g)
        const grow = 1 - p.grow * (1 - t)
        const xs = [0]
        const ys = [y]
        let mid = y
        // the bend phase runs faster or slower per half-bend; each course starts it a step further on
        let bend = phase - k * courseStep * g
        const ms = [bend]
        let heading = 0
        // The ribbon runs `half` of bend phase each way from the point that sits at the middle of the frame. That point
        // is the same bend in every course (moved on by the course's step), so the bends of all courses line up.
        const start = bend
        let center = -1
        // One unit of the pattern is about two swirls, and it moves on a little from the oldest course to the newest.
        // It goes with the bend phase, so each bend keeps its shape from course to course.
        const track = (signal: number, lane: number, z: number) =>
            isRead(v, swirl) ? noiseTrack({ field: swirl, lane, ribbon, z }, frame, kept[g][signal]) : () => 0
        const angleNoise = track(0, 0, t * 0.15)
        const phaseNoise = track(1, 31.7, t * 0.1)
        const leanNoise = track(2, 63.1, t * 0.1)
        const [ox, oy] = offsets[g]
        // moves the middle point near the middle of the frame (known once the middle point is made; see `swirlMeanX`
        // for where it goes in the end)
        let dx = 0
        while (bend - start < 2 * half * k && xs.length < MAX_POINTS) {
            if (center < 0 && bend - start >= half * k) {
                center = xs.length - 1
                dx = frame.w / 2 - xs[center] + ox
            }
            const u = (bend - phase) / (4 * Math.PI)
            const full = CURL_ANGLE * p.curl * Math.max(0.3, 1 + 0.4 * v * angleNoise(u))
            const flatten = damp(bend)
            const a = Math.min(MAX_ANGLE, full * grow) * flatten
            // A bend with a smaller angle reaches further across (by J0 of the angle): a course that has not grown yet
            // takes shorter steps, so its bends lie where the bends of the newest course lie, and the lines of the
            // courses keep even gaps.
            const step = grow === 1 ? ds : (ds * besselJ0(Math.min(MAX_ANGLE, full) * flatten)) / besselJ0(a)
            bend += (k * step) / sideFactor(bend, p.sides, seed)
            const phi = bend + 1.5 * v * phaseNoise(u * LENGTH_SPEED)
            const skew = SKEW * (p.lean + 1.2 * v * leanNoise(u * LEAN_SPEED))
            let theta = a * Math.sin(phi) + a ** 3 * (skew * Math.cos(3 * phi) - FLAT * Math.sin(3 * phi))
            // steer back to the middle line: by the drift of the average course over about one swirl
            mid += ((ys[ys.length - 1] - mid) * step) / lambda
            theta -= Math.max(-0.8, Math.min(0.8, (4 * (mid - y)) / lambda))
            // never turn tighter than the ribbon can: the inner edge would fold over into a spike
            const turn = (maxTurn * step) / ds
            if (xs.length > 1) theta = heading + Math.max(-turn, Math.min(turn, theta - heading))
            heading = theta
            xs.push(xs[xs.length - 1] + Math.cos(theta) * step)
            ys.push(ys[ys.length - 1] + Math.sin(theta) * step)
            ms.push(bend)
            // past the far side of the frame, and half a swirl past the middle point: the rest would be cut off
            if (center >= 0 && xs[xs.length - 1] + dx >= frame.w + reach && bend >= ms[center] + Math.PI) break
        }
        // the swirl around the middle point sits at the middle of the frame; keep the run around it that spans the frame
        if (center < 0) center = xs.length >> 1
        dx = frame.w / 2 - swirlMeanX(xs, ms, center) + ox
        let i0 = center
        while (i0 > 0 && xs[i0] + dx > -reach) i0--
        let i1 = center
        while (i1 < xs.length - 1 && xs[i1] + dx < frame.w + reach) i1++
        return [xs.slice(i0, i1 + 1).map((x) => x + dx), ys.slice(i0, i1 + 1).map((y) => y + oy), ms.slice(i0, i1 + 1)]
    }
    // Flatten the loops: while any course crosses itself, lower the bend angle around each loop and make the courses
    // again. The bend phase marks the same place in every course, so all copies change alike and stay in order. The
    // courses are close copies, so most loops show in a sample of them, which takes far less time to make; all the
    // courses are made and checked only when the sample has no loop left.
    const gap = loopGap(p.width, ds)
    const sample = every.filter((g) => g % FLATTEN_SAMPLE === 0 || g === count - 1)
    let picked = sample
    let courses: number[][][] = []
    for (let round = 0; ; round++) {
        courses = picked.map(course)
        const found =
            round < FLATTEN_ROUNDS ? courses.flatMap((c) => loops(c, gap, 2 * ds)).sort((a, b) => a[0] - b[0]) : []
        if (!found.length) {
            if (picked === every) break
            picked = every
            continue
        }
        // one stretch per loop, however many courses have it
        const merged: [number, number][] = []
        for (const [lo, hi] of found) {
            const last = merged[merged.length - 1]
            if (last && lo <= last[1]) last[1] = Math.max(last[1], hi)
            else merged.push([lo, hi])
        }
        flat.push(...merged)
    }
    return courses.map(([xs, ys]) => [xs, ys])
}

function prepareRibbon(p: P, frame: Size, swirl: Field, wobble: Field, spend: Spend): Data {
    countWork(p, frame, swirl, wobble, spend)
    const runs = Array.from({ length: p.ribbons }, (_, r) =>
        centerlines(p, frame, (frame.h * (r + 0.5)) / p.ribbons, r, swirl, wobble)
    )
    const count = p.generations
    // an edge loop at a tight turn is about as long as the ribbon is wide, plus the points of one half-turn arc
    const window = Math.ceil((4 * p.width) / spacing(p)) + 4 + Math.ceil(Math.PI / MAX_TURN)
    // pieces short enough that no loop of the ribbon closes within one piece
    const points = Math.max(2, Math.round(Math.max(2 * p.width, p.size / 12) / spacing(p)))
    // which of two crossing stretches is lower comes from about half a swirl of ribbon around the crossing
    const around = Math.round(p.size / 4 / spacing(p))
    // back to front, course by course: a newer course of any ribbon hides the older courses of every ribbon; within a
    // course, the lower stretch of ribbon lies in front where ribbons cross (themselves or each other)
    const upper = p.front === 'upper'
    const shapes: OccludeShape[] = []
    for (let c = 0; c < count; c++) {
        const lines = runs.map((run) => run[c])
        const course = lines.flatMap(([xs, ys], r) => pieces(xs, ys, p.width, window, points, r, c))
        for (const i of layer(course, lines, p.width, around, upper)) shapes.push(course[i].shape)
    }
    // Every visible line ends on a line in front of it. The pieces of one course join again where their edges meet, so
    // they plot without a pen lift; only then are short lines dropped (a short visible bit of an edge, cut in two at
    // the end of a piece, would otherwise go, and leave the lines behind it ending in empty space).
    const visible = joinByPen(occludeGeometry(shapes, frame, 0.1, DRAFT_RES, 0), JOIN_MM)
    return { lines: packParts(visible.filter((l) => polylineLength(l.points) >= MIN_PIECE_MM)), count }
}

/**
 * Stacked courses of ribbons that a pattern swirls, as their visible lines; the part of a line is its course, oldest
 * first.
 */
export const ribbonLinesNode = defineNode({
    type: 'ribbon-lines',
    name: 'Ribbon Lines',
    category: 'source',
    inputs: [
        { key: 'swirl', label: 'Swirl', type: 'field' },
        // With no wire: the swirl pattern. The key is not `wobble`, which is a param.
        { key: 'wobblePattern', label: 'Wobble', type: 'field' },
    ],
    output: 'shapes',
    params: linesParams,
    // many stacked courses, then hidden-line removal: off the main thread
    worker: true,
    prepareDeps: [
        'width',
        'ribbons',
        'size',
        'curl',
        'lean',
        'variation',
        'sides',
        'front',
        'generations',
        'step',
        'grow',
        'shift',
        'shiftAngle',
        'shiftEase',
        'wobble',
        'wobbleBends',
    ],
    prepareUsesFrame: true,

    prepare: (p, { frame }, { swirl, wobblePattern }, { spend }) =>
        prepareRibbon(p, frame, swirl, wobblePattern === ZERO_FIELD ? swirl : wobblePattern, spend),

    // the lines are unpacked at the first read
    lineArt(_p, _ctx, _inputs, data): ShapeLines {
        const { count, lines: packed } = data
        let lines: ShapeLines['lines'] | undefined
        return {
            count,
            get lines() {
                return (lines ??= unpackPieces(packed))
            },
            hides: false,
            cut: true,
            prepared: true,
        }
    },

    // one shape for each run of lines of one course, in drawing order; the stroke width of a colour node is in mm
    paints(_p, _ctx, _inputs, data) {
        const { count } = data
        const lines = unpackPieces(data.lines)
        const shapes: ShapePaints['shapes'] = []
        for (let start = 0, end = 0; start < lines.length; start = end) {
            const { part } = lines[start]
            while (end < lines.length && lines[end].part === part) end++
            const run = lines.slice(start, end)
            shapes.push({
                t: part / Math.max(1, count - 1),
                paint(target, _fill, { stroke, strokeOpacity, strokeWidth }) {
                    const style = strokeOpacity < 1 ? { stroke, strokeWidth, strokeOpacity } : { stroke, strokeWidth }
                    for (const l of run) target.path([l.points], false, style)
                },
            })
        }
        return { strokeUnit: 1, shapes }
    },
})

/**
 * Draws a plain background, then the lines of the shapes in one color, with no fill. A source that ignores
 * `fillOpacity` (Cloth) gets the background color, so its faces hide and the lines show.
 */
export const ribbonColoursNode = defineNode({
    type: 'ribbon-colours',
    name: 'Ribbon Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        background: ribbonSheet.background,
        lineColor: ribbonSheet.lineColor,
        strokeWidth: ribbonSheet.strokeWidth,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, { frame }, inputs) {
        const v = inputs.shapes
        target.rect(0, 0, frame.w, frame.h, { fill: p.background })
        const stroke = { stroke: p.lineColor, strokeOpacity: 1, strokeWidth: p.strokeWidth * v.strokeUnit }
        for (const s of v.shapes) s.paint(target, { fill: p.background, fillOpacity: 0 }, stroke)
    },
})

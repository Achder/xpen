import type { Size } from '@xpen/vector/types'
import { isDraft } from '../draft'

export interface FieldContext {
    /** Factor on the frequency of a pattern. */
    scale: number
    /** Move the pattern, after the scale: a pattern reads `place * scale + shift`. */
    shiftX: number
    shiftY: number
    /** 1: a second pattern, independent of the first. */
    variant: 0 | 1
    /**
     * The error that the caller accepts in a value. The rules by which a node passes it on assume patterns from -1 to 1:
     * with larger values the error can be larger.
     */
    tolerance: number
}
/** Places as parts of the frame (0 to 1); z is 0 for a flat source. */
export interface Places {
    x: Float64Array
    y: Float64Array
    z: Float64Array
    /** The number of rows of the source; y of row i is `i / rows`. */
    rows: number
    /** The size of the sheet in its short sides: 1 and 1.48 for 180 × 267 mm. */
    sizeX: number
    sizeY: number
    /** x and y in short sides, from a source that has them exactly; absent: `x * sizeX`, `y * sizeY`. */
    shortX?: Float64Array
    shortY?: Float64Array
    /** The sheet in mm. */
    frame: Size
    /** x and y in mm, from a source that has them exactly; absent: `x * frame.w`, `y * frame.h`. */
    mmX?: Float64Array
    mmY?: Float64Array
    /**
     * The places on or in a ball, from -1 to 1, from a round source; absent: see `ballPlaces`. A source that gives it has
     * `sizeX` and `sizeY` 1: Bumps moves by `2 * shift * size` in the ball, which is 2 wide.
     */
    ball?: { x: Float64Array; y: Float64Array; z: Float64Array }
    /**
     * All these places lie on one line of a source with several signals: the lane of the signal at each place (all equal,
     * until a node pushes the places), and what the line adds to the seed. On a strand x is no part of the frame: it
     * runs along the line in the unit of the source (Ribbon Lines: 1 is two swirls), also below 0 and above 1, and y is
     * only another number for each line.
     */
    strand?: { lane: Float64Array; seed: number }
}
/** How far a cloth slides sideways at each place, in mm: all 0 when `sample` gets it. */
export interface Side {
    x: Float64Array
    y: Float64Array
}

const scaled = (values: Float64Array, size: number) => values.map((v) => v * size)

/** The places in short sides of the sheet: a distance is the same to the right and down. */
export function shortSides(at: Places): { x: Float64Array; y: Float64Array } {
    return { x: at.shortX ?? scaled(at.x, at.sizeX), y: at.shortY ?? scaled(at.y, at.sizeY) }
}

/** The places in mm. */
export function millimetres(at: Places): { x: Float64Array; y: Float64Array } {
    return { x: at.mmX ?? scaled(at.x, at.frame.w), y: at.mmY ?? scaled(at.y, at.frame.h) }
}

/**
 * The places in a ball of radius 1. A flat source has none: the short side of its sheet is 2 long, from 0 on, so that a
 * place is the same before and after a node puts the scale in; z from -0.5 to 0.5 becomes -1 to 1.
 */
export function ballPlaces(at: Places): { x: Float64Array; y: Float64Array; z: Float64Array } {
    if (at.ball) return at.ball
    const { x, y } = shortSides(at)
    return { x: scaled(x, 2), y: scaled(y, 2), z: scaled(at.z, 2) }
}

/** Plain loop: `map` with a function is slower. */
function divided(values: Float64Array, size: number): Float64Array {
    const out = new Float64Array(values.length)
    for (let i = 0; i < out.length; i++) out[i] = values[i] / size
    return out
}

/** Moves `other` with places that went from `from` to `to`: it gets the same scale, shift and push, `unit` times. */
function movedWith(other: Float64Array, from: Float64Array, to: Float64Array, scale: number, unit: number) {
    const out = new Float64Array(other.length)
    for (let i = 0; i < out.length; i++) out[i] = unit * to[i] + (other[i] - unit * from[i]) * scale
    return out
}

/** Calls `make` at the first read only. */
function once<T>(make: () => T): () => T {
    let made: T | undefined
    return () => (made ??= make())
}

/**
 * The places that a node gives its input when it pushes `at`. `to` has the new x and y, with the scale and the shift of
 * the context in them, so the input gets scale 1 and shift 0. All other places follow: the depth, the ball and the strand.
 * Each is made at its first read: most patterns read only one kind.
 */
export function pushedPlaces(
    at: Places,
    scale: number,
    to: Required<Pick<Places, 'shortX' | 'shortY'>> | Required<Pick<Places, 'mmX' | 'mmY'>>
): Places {
    const { rows, sizeX, sizeY } = at
    const x = once(() => ('mmX' in to ? divided(to.mmX, at.frame.w) : divided(to.shortX, sizeX)))
    const y = once(() => ('mmY' in to ? divided(to.mmY, at.frame.h) : divided(to.shortY, sizeY)))
    const z = once(() => (scale === 1 ? at.z : scaled(at.z, scale)))
    const ball = once(() => {
        if (!at.ball) return undefined
        const from = shortSides(at)
        const short = shortSides(pushed)
        return {
            // a short side is 2 long in the ball
            x: movedWith(at.ball.x, from.x, short.x, scale, 2),
            y: movedWith(at.ball.y, from.y, short.y, scale, 2),
            z: scale === 1 ? at.ball.z : scaled(at.ball.z, scale),
        }
    })
    const strand = once(
        () => at.strand && { lane: movedWith(at.strand.lane, at.y, y(), scale, 1), seed: at.strand.seed }
    )
    const pushed: Places = {
        ...to,
        rows,
        sizeX,
        sizeY,
        get x() {
            return x()
        },
        get y() {
            return y()
        },
        get z() {
            return z()
        },
        get ball() {
            return ball()
        },
        get strand() {
            return strand()
        },
        // read only when the input needs it: Displace Points notes the read
        get frame() {
            return at.frame
        },
    }
    return pushed
}

/** The size of the sheet in its short sides. */
export function sheetSize({ w, h }: Size): { sizeX: number; sizeY: number } {
    const unit = Math.min(w, h)
    return { sizeX: w / unit, sizeY: h / unit }
}

/** What a `field` wire carries: a value for each place. */
export interface Field {
    /**
     * Pattern calculations for one place at this tolerance, with `PASS_COST` for each time that a node reads its
     * input; it never rises with the tolerance. Infinity: more than `MAX_COST`. A finite cost can be a little above it:
     * a node that only adds a pass does not check it.
     * `limit` (default `MAX_COST`): a larger cost may be Infinity. A node gives its input the part that is left, so that
     * one question asks at most about `limit / PASS_COST` times, also where no kept cost answers.
     */
    cost(tolerance: number, limit?: number): number
    /** Writes one value for each place into `out`. `side`: written only by a pattern that has `sideMax`. */
    sample(at: Places, ctx: FieldContext, out: Float64Array, side?: Side): void
    /** The seed of the pattern, for nodes after it that need noise of their own. */
    seed?: number
    /** The size of the main forms, as a part of the mean side of the sheet. */
    foldSize?: number
    /** The largest value, without its sign; absent: 1. In a long chain of nodes it can be Infinity or NaN. */
    peak?: number
    /** The largest sideways move in mm; absent: the pattern has none. */
    sideMax?(frame: Size): number
}
/** The field of an input with no wire. */
export const ZERO_FIELD: Field = { cost: () => 0, sample: (at, _ctx, out) => void out.fill(0, 0, at.x.length) }

/**
 * The largest value of a pattern that Cloth, Ball Slices and Ribbon Lines take: a larger one is cut. Octaves with 16
 * octaves and gain 1 has 8, Folds with Ripples at most 1.35.
 */
export const MAX_PEAK = 8
/** `v` from `-max` to `max`; a value that is not finite counts as 0. */
export const limited = (v: number, max: number) => (Number.isFinite(v) ? Math.max(-max, Math.min(max, v)) : 0)

/** The error of a field value that a full result accepts. The work is counted at it, in a draft too. */
export const FULL_TOLERANCE = 1e-4
/** A draft leaves out the parts of a field that together move a point by less than this (mm). */
const DRAFT_MM = 0.5

/**
 * The tolerance for a pattern of which one unit moves a point by `reach` mm. A draft is never finer than the full
 * result: it would calculate more than was counted.
 */
export function toleranceFor(reach: number): number {
    return isDraft() ? Math.max(FULL_TOLERANCE, DRAFT_MM / reach) : FULL_TOLERANCE
}

/**
 * The pattern calculations that one `prepare` of a whole graph may need: 1 to 3 s. Fabric at its largest settings on a
 * strip of 1189 × 100 mm needs 45.2 to 46.9 million, as the seed changes the size of its cloth.
 */
const MAX_WORK = 47_000_000

/**
 * The largest cost for one place that is counted: a chain of nodes that each repeat their input can need 16^200. The
 * work limit allows it for 4,700 places.
 */
export const MAX_COST = 10_000

/**
 * What one pass over the places costs, in pattern calculations. Without it, a chain of nodes that repeat an input with
 * no pattern would count as no work.
 */
export const PASS_COST = 0.1

/**
 * The points that the cloths of one `prepare` may keep together. A flat cloth costs almost no calculation, but each point
 * stays in memory: 40 bytes in the prepared data and 40 in the copy of the render worker, so 0.8 GB at the limit, and
 * the lines of the cloths on top.
 */
const MAX_KEPT_POINTS = 10_000_000

/**
 * Counts `cost` pattern calculations for each of `places` places, and `kept` points that stay in memory after the
 * prepare (default 0). Throws when one of the two sums of all calls is over its limit: call it before the arrays are made.
 */
export type Spend = (cost: number, places: number, kept?: number) => void

/** The work and the kept points of one `prepare`: one budget for all its nodes, as a graph can hold many heavy ones. */
export function workBudget(): Spend {
    let work = 0
    let points = 0
    return (cost, places, kept = 0) => {
        work += cost * places
        points += kept
        // written so that NaN and Infinity are refused too
        if (!(work <= MAX_WORK)) {
            throw new Error('This pattern needs too much calculation. Use fewer octaves or fewer points.')
        }
        if (!(points <= MAX_KEPT_POINTS)) {
            throw new Error(
                'The cloths of this graph have too many points. Use fewer cloths, fewer rows or less detail.'
            )
        }
    }
}

/** What a `points` wire carries: a grid of points, row by row. */
export interface Points {
    rows: number
    columns: number
    /**
     * Writes x and y of each point of row `y` into `out` (2 × `columns` values). A row at a time and not one array of
     * all points: a chain of nodes then moves the points in one small buffer.
     */
    readRow(y: number, out: Float64Array): void
    /**
     * Where a field is read for each point. Every source must give the same homes for the same rows and columns:
     * Displace Points keeps its results by the size of the grid and does not compare the homes.
     */
    home: Pick<Places, 'x' | 'y' | 'z' | 'rows'>
}
/** The points of an input with no wire. */
export const NO_POINTS: Points = {
    rows: 0,
    columns: 0,
    readRow: () => {},
    home: { x: new Float64Array(0), y: new Float64Array(0), z: new Float64Array(0), rows: 0 },
}

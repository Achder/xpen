export interface FieldContext {
    /** Factor on the frequency of a pattern. */
    scale: number
    /** Moves the pattern. */
    shift: number
    /** 1: a second pattern, independent of the first. */
    variant: 0 | 1
    /** The error that the caller accepts in a value. */
    tolerance: number
}
/** Places as parts of the frame (0 to 1); z is 0 for a flat source. */
export interface Places {
    x: Float64Array
    y: Float64Array
    z: Float64Array
}
/** What a `field` wire carries: a value for each place. */
export interface Field {
    /** Pattern calculations for one place. */
    cost: number
    /** Writes one value for each place into `out`. */
    sample(at: Places, ctx: FieldContext, out: Float64Array): void
}
/** The field of an input with no wire. */
export const ZERO_FIELD: Field = { cost: 0, sample: (at, _ctx, out) => void out.fill(0, 0, at.x.length) }

/** The pattern calculations that one `prepare` of one node may need. */
const MAX_WORK = 40_000_000

/** Throws when the field at `places` places is over the work limit. */
export function checkWork(field: Field, places: number): void {
    // written so that NaN and Infinity are refused too
    if (!(field.cost * places <= MAX_WORK)) {
        throw new Error('This pattern needs too much calculation. Use fewer octaves or fewer points.')
    }
}

/** What a `points` wire carries: a grid of points, row by row. */
export interface Points {
    rows: number
    columns: number
    /** x and y of each point. */
    xy: Float64Array
    /** Where a field is read for each point. */
    home: Places
}
/** The points of an input with no wire. */
export const NO_POINTS: Points = {
    rows: 0,
    columns: 0,
    xy: new Float64Array(0),
    home: { x: new Float64Array(0), y: new Float64Array(0), z: new Float64Array(0) },
}

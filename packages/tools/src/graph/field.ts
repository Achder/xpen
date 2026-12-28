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
    /**
     * Pattern calculations for one place at this tolerance; it never rises with the tolerance. Infinity: more than
     * `MAX_COST`. 0: at this tolerance and above, the field has the same values for every scale, shift and variant.
     */
    cost(tolerance: number): number
    /** Writes one value for each place into `out`. */
    sample(at: Places, ctx: FieldContext, out: Float64Array): void
}
/** The field of an input with no wire. */
export const ZERO_FIELD: Field = { cost: () => 0, sample: (at, _ctx, out) => void out.fill(0, 0, at.x.length) }

/** The pattern calculations that one `prepare` of one node may need. */
const MAX_WORK = 40_000_000

/**
 * The largest cost for one place that is counted: a chain of nodes that each repeat their input can need 16^200. The
 * work limit allows it for 4,000 places.
 */
export const MAX_COST = 10_000

/** Throws when `cost` pattern calculations for each of `places` places are over the work limit. */
export function checkWork(cost: number, places: number): void {
    // written so that NaN and Infinity are refused too
    if (!(cost * places <= MAX_WORK)) {
        throw new Error('This pattern needs too much calculation. Use fewer octaves or fewer points.')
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
    home: Places
}
/** The points of an input with no wire. */
export const NO_POINTS: Points = {
    rows: 0,
    columns: 0,
    readRow: () => {},
    home: { x: new Float64Array(0), y: new Float64Array(0), z: new Float64Array(0) },
}

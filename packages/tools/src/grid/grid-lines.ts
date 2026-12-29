import type { Size } from '@xpen/vector/types'
import type { ShapeLines, ShapePaints, StrokeStyle } from '../graph/types'

type Lines = ShapeLines['lines']

/** What decides the lines of a grid of points: its size, and the stroke widths (at 0 a direction is not drawn). */
export interface GridLook {
    /** Points in each row. */
    xShapes: number
    /** The number of rows. */
    yShapes: number
    xStrokeWidth: number
    yStrokeWidth: number
}
/** x and y of each point: row by row, and column by column. */
export interface GridPlaces {
    readonly rows: Float32Array
    readonly columns: Float32Array
}

/**
 * The grid as a surface: each band of cells between two rows is a shape that hides what lies behind it, and lower rows
 * are in front. A band draws its top row (part 0) and its column pieces (part 1); the bottom row belongs to the next
 * band. The pieces stay unjoined: Join Edges joins them after the hidden lines are gone.
 */
function surfaceLines(p: GridLook, rows: Float32Array): { lines: Lines; fills: number[][][] } {
    const { xShapes, yShapes } = p
    const drawRows = p.xStrokeWidth > 0 && xShapes > 1
    const drawColumns = p.yStrokeWidth > 0 && yShapes > 1

    const lines: Lines = []
    const fills: number[][][] = []
    for (let y = 0; y < yShapes; y++) {
        const fill: number[][] = []
        // where rows y and y + 1 start in `rows`
        const top = y * xShapes * 2
        const bottom = top + xShapes * 2
        if (drawRows) lines.push({ part: 0, shape: y, points: Array.from(rows.subarray(top, bottom)) })
        if (y + 1 < yShapes) {
            if (drawColumns) {
                for (let x = 0; x < xShapes; x++) {
                    lines.push({
                        part: 1,
                        shape: y,
                        points: [
                            rows[top + 2 * x],
                            rows[top + 2 * x + 1],
                            rows[bottom + 2 * x],
                            rows[bottom + 2 * x + 1],
                        ],
                    })
                }
            }
            for (let x = 0; x + 1 < xShapes; x++) {
                // the cell's corners a b (row y) and d c (row y + 1), read straight from `rows` (no arrays per
                // corner: a grid has many cells)
                const ax = rows[top + 2 * x]
                const ay = rows[top + 2 * x + 1]
                const bx = rows[top + 2 * x + 2]
                const by = rows[top + 2 * x + 3]
                const cx = rows[bottom + 2 * x + 2]
                const cy = rows[bottom + 2 * x + 3]
                const dx = rows[bottom + 2 * x]
                const dy = rows[bottom + 2 * x + 1]
                // one winding direction, so neighbors in a band never cancel out (nonzero rule)
                let area = ax * by - bx * ay
                area += bx * cy - cx * by
                area += cx * dy - dx * cy
                area += dx * ay - ax * dy
                fill.push(
                    area < 0 ? [dx, dy, cx, cy, bx, by, ax, ay, dx, dy] : [ax, ay, bx, by, cx, cy, dx, dy, ax, ay]
                )
            }
        }
        fills.push(fill)
    }
    return { lines, fills }
}

/** The whole rows (part 0), then the whole columns (part 1). */
function wholeLines(p: GridLook, rows: Float32Array, columns: Float32Array): Lines {
    const { xShapes, yShapes } = p
    const out: Lines = []
    // With one shape in a direction its lines are single points (dots); they are not drawn.
    if (p.xStrokeWidth > 0 && xShapes > 1) {
        for (let y = 0; y < yShapes; y++) {
            out.push({ part: 0, points: Array.from(rows.subarray(y * xShapes * 2, (y + 1) * xShapes * 2)) })
        }
    }
    if (p.yStrokeWidth > 0 && yShapes > 1) {
        for (let x = 0; x < xShapes; x++) {
            out.push({ part: 1, points: Array.from(columns.subarray(x * yShapes * 2, (x + 1) * yShapes * 2)) })
        }
    }
    return out
}

/**
 * The lines of the grid; with `fill` on its bands of cells hide each other. Built at the first read, one time: with
 * Fill off Hidden Lines' prepare reads no lines, and with Fill on the line art after it reads none.
 */
export function gridShapes(p: GridLook & { fill: boolean }, grid: () => GridPlaces): ShapeLines {
    if (!p.fill) {
        let lines: Lines | undefined
        const build = () => {
            const { rows, columns } = grid()
            return wholeLines(p, rows, columns)
        }
        return {
            count: 2,
            get lines() {
                return (lines ??= build())
            },
            hides: false,
            prepared: true,
            whole: true,
        }
    }
    let built: ReturnType<typeof surfaceLines> | undefined
    const surface = () => (built ??= surfaceLines(p, grid().rows))
    return {
        count: 2,
        shapeCount: p.yShapes,
        get lines() {
            return surface().lines
        },
        get fills() {
            return surface().fills
        },
        hides: true,
        prepared: true,
    }
}

/**
 * The rows and the columns, one path each, in the stroke paint of the colour node; the widths are the grid's own, as
 * they also decide which lines plot. The surface has no fill in colour.
 */
export function gridPaints(p: GridLook, frame: Size, { rows, columns }: GridPlaces): ShapePaints {
    const { xShapes, yShapes } = p
    const unit = frame.w / 100
    const styleOf = ({ stroke, strokeOpacity }: StrokeStyle, strokeWidth: number) =>
        strokeOpacity < 1 ? { stroke, strokeWidth, strokeOpacity } : { stroke, strokeWidth }
    return {
        strokeUnit: unit,
        // evenly inside a ramp: its end colours can be the colour of the sheet (Swirly: black on black)
        shapes: [
            {
                t: 1 / 3,
                paint(target, _fill, stroke) {
                    target.path(
                        Array.from({ length: yShapes }, (_, y) =>
                            rows.subarray(y * xShapes * 2, (y + 1) * xShapes * 2)
                        ),
                        false,
                        styleOf(stroke, p.xStrokeWidth * unit)
                    )
                },
            },
            {
                t: 2 / 3,
                paint(target, _fill, stroke) {
                    target.path(
                        Array.from({ length: xShapes }, (_, x) =>
                            columns.subarray(x * yShapes * 2, (x + 1) * yShapes * 2)
                        ),
                        false,
                        styleOf(stroke, p.yStrokeWidth * unit)
                    )
                },
            },
        ],
    }
}

/** Says why nothing is drawn. */
export const gridMessages = (p: Pick<GridLook, 'xStrokeWidth' | 'yStrokeWidth'>): string[] =>
    p.xStrokeWidth === 0 && p.yStrokeWidth === 0 ? ['Both stroke widths are 0 — nothing to draw.'] : []

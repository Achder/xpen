import type { Size } from '@xpen/vector/types'
import type { GestureAxis } from '../define'
import { isDraft } from '../draft'
import { FULL_TOLERANCE, sheetSize, toleranceFor, type Field, type Places, type Points } from '../graph/field'
import { defineNode } from '../graph/types'
import { gridSheet } from '../grid/grid'
import { gridMessages, gridPaints, gridShapes, type GridLook, type GridPlaces } from '../grid/grid-lines'

const pointsInput = { key: 'points', label: 'Points', type: 'points' } as const

/** `points` with other places: `move` changes a row in place. A field is still read where the points were. */
const moved = (points: Points, move: (row: Float64Array, y: number) => void): Points => ({
    rows: points.rows,
    columns: points.columns,
    readRow(y, out) {
        points.readRow(y, out)
        move(out, y)
    },
    get home() {
        return points.home
    },
})

/** Points in straight rows and columns over the frame. */
export const gridPointsNode = defineNode({
    type: 'grid-points',
    name: 'Grid Points',
    category: 'points',
    inputs: [],
    output: 'points',
    params: {
        columns: { ...gridSheet.xShapes, label: 'Columns' },
        rows: { ...gridSheet.yShapes, label: 'Rows' },
        xOffset: gridSheet.xOffset,
        yOffset: gridSheet.yOffset,
    },
    // Offsets are parts of the frame size.
    canvas: (_p, frame) => [
        {
            kind: 'drag',
            label: 'Move the grid',
            x: { key: 'xOffset', per: 1 / frame.w },
            y: { key: 'yOffset', per: 1 / frame.h },
        },
    ],
    lineArt({ columns, rows, xOffset, yOffset }, { frame }): Points {
        const left = xOffset * frame.w
        const top = yOffset * frame.h
        // the same x values in each row
        const xs = Float64Array.from({ length: columns }, (_, x) => left + (x / columns) * frame.w)
        let home: Points['home'] | undefined
        return {
            rows,
            columns,
            readRow(y, out) {
                const py = top + (y / rows) * frame.h
                for (let x = 0; x < columns; x++) {
                    out[2 * x] = xs[x]
                    out[2 * x + 1] = py
                }
            },
            // made at the first read: Displace Points reads no home while its last result is still right
            get home() {
                return (home ??= gridHome(rows, columns))
            },
        }
    },
})

function gridHome(rows: number, columns: number): Points['home'] {
    const n = rows * columns
    const home = { x: new Float64Array(n), y: new Float64Array(n), z: new Float64Array(n), rows }
    let i = 0
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
            home.x[i] = x / columns
            home.y[i++] = y / rows
        }
    }
    return home
}

/** How far each point moves, for an amount of 1: (dx, dy), row by row. */
type Displacement = { displacement: Float32Array }

// The last results of drafts and of full prepares, the latest used at the end: every param upstream is a prepare dep, and
// an offset does not change the field. A drag runs a draft and then a full prepare for each step, so each keeps its own.
// More than one, so that a few of these nodes in one graph do not drop each other's result.
const KEPT = 4
/**
 * `form` and `size`: those of the sheet, each only when a field read it; without them the result is right for each
 * sheet.
 */
type Result = Displacement & { form?: string; size?: string }
type Kept = (Result & { key: string })[]
const kept: Record<'draft' | 'full', Kept> = { draft: [], full: [] }

/**
 * The places of one `sample` call: each node of a chain keeps arrays of this length, not of all places. Warp and Bend
 * keep two, two more when the input reads the places as parts of the sheet, and one more when it reads the depth at a
 * scale other than 1: at most about 0.7 MB.
 */
const BLOCK = 16_384

/** The form of a sheet: equal for two sheets with the same ratio of the sides. */
const formOf = (frame: Size) => Object.values(sheetSize(frame)).join(' ')
/** The size of a sheet in mm. */
const sizeOf = ({ w, h }: Size) => `${w} ${h}`

/** The values of the two fields at the homes of the points; a value that is not finite counts as 0. */
function sampleBoth(points: Points, x: Field, y: Field, yVariant: 0 | 1, tolerance: number, frame: Size): Result {
    const n = points.rows * points.columns
    const out = new Float32Array(n * 2)
    const { x: hx, y: hy, z: hz, rows } = points.home
    const block = new Float64Array(Math.min(n, BLOCK))
    const { sizeX, sizeY } = sheetSize(frame)
    let formRead = false
    let sizeRead = false
    const read = (field: Field, variant: 0 | 1, axis: 0 | 1) => {
        for (let start = 0; start < n; start += BLOCK) {
            const end = Math.min(n, start + BLOCK)
            const at: Places = {
                x: hx.subarray(start, end),
                y: hy.subarray(start, end),
                z: hz.subarray(start, end),
                rows,
                get sizeX() {
                    formRead = true
                    return sizeX
                },
                get sizeY() {
                    formRead = true
                    return sizeY
                },
                get frame() {
                    sizeRead = true
                    return frame
                },
            }
            const values = block.subarray(0, end - start)
            field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance }, values)
            for (let i = 0, k = start * 2 + axis; i < values.length; i++, k += 2) {
                out[k] = values[i]
                // after the store: a large value is infinite only in 32 bits
                if (!Number.isFinite(out[k])) out[k] = 0
            }
        }
    }
    read(x, 0, 0)
    read(y, yVariant, 1)
    return {
        displacement: out,
        form: formRead ? formOf(frame) : undefined,
        size: sizeRead ? sizeOf(frame) : undefined,
    }
}

/** Moves each point by the value of a field: `x` to the side, `y` up and down. */
export const displacePointsNode = defineNode({
    type: 'displace-points',
    name: 'Displace Points',
    category: 'points',
    inputs: [
        pointsInput,
        { key: 'x', label: 'x', type: 'field' },
        // with no wire: a second pattern of the x field
        { key: 'y', label: 'y', type: 'field' },
    ],
    output: 'points',
    params: {
        xAmount: { ...gridSheet.xAmp, label: 'x - Amount' },
        yAmount: { ...gridSheet.yAmp, label: 'y - Amount' },
    },
    worker: true,
    // a draft reads the amounts (and the point scale): they decide which octaves show
    prepareDeps: ['xAmount', 'yAmount'],
    prepareUsesFrame: true,

    prepare({ xAmount, yAmount }, { frame, pointScale = 1 }, inputs, { keyOf, spend }): Displacement {
        const { points, x } = inputs
        const { rows, columns } = points
        const yKey = keyOf('y')
        const y = yKey === '' ? x : inputs.y
        // one unit of a field moves a point by up to `reach` mm
        const reach = Math.max(Math.abs(xAmount) * frame.w, Math.abs(yAmount) * frame.h) * pointScale
        const slot = isDraft() ? 'draft' : 'full'
        const tolerance = toleranceFor(reach)
        // the work of the full result, in a draft and for a kept result too: the same graph is always refused or never
        spend(x.cost(FULL_TOLERANCE) + y.cost(FULL_TOLERANCE), rows * columns)
        // The costs stand for the tolerance: with the same nodes upstream, an equal cost means that the same octaves
        // count, so a small step of an amount or the scale calculates nothing. The homes:
        // see `Points.home`.
        const key = [keyOf('x'), yKey, rows, columns, x.cost(tolerance), y.cost(tolerance)].join('\n')
        const form = formOf(frame)
        const size = sizeOf(frame)
        const fits = (r: Result) => (r.form ?? form) === form && (r.size ?? size) === size
        const result = kept[slot].find((r) => r.key === key && fits(r)) ?? {
            key,
            ...sampleBoth(points, x, y, yKey === '' ? 1 : 0, tolerance, frame),
        }
        kept[slot] = [...kept[slot].filter((r) => r !== result), result].slice(-KEPT)
        // a copy: the result's buffers are transferred out of the worker
        return { displacement: result.displacement.slice() }
    },

    lineArt({ xAmount, yAmount }, { frame }, { points }, { displacement }) {
        const dx = xAmount * frame.w
        const dy = yAmount * frame.h
        const width = points.columns * 2
        return moved(points, (row, y) => {
            const start = y * width
            for (let k = 0; k < width; k += 2) {
                row[k] += displacement[start + k] * dx
                row[k + 1] += displacement[start + k + 1] * dy
            }
        })
    },
})

/** Makes the points larger or smaller around the center of the frame. */
export const scalePointsNode = defineNode({
    type: 'scale-points',
    name: 'Scale Points',
    category: 'points',
    inputs: [pointsInput],
    output: 'points',
    params: { scale: gridSheet.scale },
    canvas: () => [{ kind: 'scale', label: 'Grid scale', key: 'scale' }],
    canvasAfter: true,
    inputPointScale: ({ scale }) => scale,
    inputPointScaleDeps: ['scale'],
    // a drag before the scale moves the points `scale` times as far
    mapGestures({ scale }, _frame, gestures) {
        const axis = (a: GestureAxis | undefined) => a && { ...a, per: 1 / ((1 / a.per) * scale) }
        return gestures.map((g) => {
            if (g.kind !== 'drag') return g
            const out = { ...g }
            if (g.x) out.x = axis(g.x)
            if (g.y) out.y = axis(g.y)
            return out
        })
    },
    lineArt({ scale }, { frame }, { points }) {
        const cx = frame.w / 2
        const cy = frame.h / 2
        const width = points.columns * 2
        return moved(points, (row) => {
            for (let k = 0; k < width; k += 2) {
                row[k] = (row[k] - cx) * scale + cx
                row[k + 1] = (row[k + 1] - cy) * scale + cy
            }
        })
    },
})

const MAX_FLOAT32 = 3.4e38
/** Many Scale Points in a row can move a point past the 32-bit numbers: it stays at their end, and is not infinite. */
const inFloat32 = (v: number) => (v > MAX_FLOAT32 ? MAX_FLOAT32 : v < -MAX_FLOAT32 ? -MAX_FLOAT32 : v)

/** The points in 32 bits: row by row and, when they are asked for, column by column. */
function gridOf(points: Points, withColumns: boolean): GridPlaces {
    const width = points.columns * 2
    const height = points.rows * 2
    const rows = new Float32Array(points.rows * width)
    const columns = new Float32Array(withColumns ? points.rows * width : 0)
    const row = new Float64Array(width)
    for (let y = 0; y < points.rows; y++) {
        points.readRow(y, row)
        const start = y * width
        for (let k = 0, c = y * 2; k < width; k += 2, c += height) {
            const px = inFloat32(row[k])
            const py = inFloat32(row[k + 1])
            rows[start + k] = px
            rows[start + k + 1] = py
            if (withColumns) {
                columns[c] = px
                columns[c + 1] = py
            }
        }
    }
    return { rows, columns }
}

/** Rows (part 0) and columns (part 1) through the points; with Fill on their bands of cells hide each other. */
export const gridLinesNode = defineNode({
    type: 'grid-lines',
    name: 'Grid Lines',
    category: 'points',
    inputs: [pointsInput],
    output: 'shapes',
    params: {
        fill: gridSheet.fill,
        xStrokeWidth: gridSheet.xStrokeWidth,
        yStrokeWidth: gridSheet.yStrokeWidth,
    },
    lineArt: (p, _ctx, { points }) =>
        gridShapes({ ...look(p, points), fill: p.fill }, () => gridOf(points, !p.fill && p.yStrokeWidth > 0)),
    paints: (p, { frame }, { points }) => gridPaints(look(p, points), frame, gridOf(points, true)),
    messages: gridMessages,
})

const look = (p: Pick<GridLook, 'xStrokeWidth' | 'yStrokeWidth'>, { rows, columns }: Points): GridLook => ({
    xShapes: columns,
    yShapes: rows,
    xStrokeWidth: p.xStrokeWidth,
    yStrokeWidth: p.yStrokeWidth,
})

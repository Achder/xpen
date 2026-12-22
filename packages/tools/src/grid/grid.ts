import type { LinearGradient, Size } from '@xpen/vector/types'
import type { ParamValue, ParamValues } from '../define'
import { isMulti } from '../border'
import { defineNode, type ShapeLines, type StrokeStyle } from '../graph/types'
import { shapeGeometry } from '../nodes/ramp-colours'
import { gradientLine } from '../paint'
import { isDraft } from '../draft'
import { computeDisplacement, usefulOctaves } from './field'

const noise = 'Noise'
const grid = 'Grid'
const stroke = 'Stroke'
const gridColor = 'Grid Color'
const background = 'Background'
const pens = 'Pens'

/** The params of the Grid tool, in panel order: the template takes their order, defaults, resets and hints. */
export const gridSheet = {
    noiseFreq: {
        kind: 'number',
        label: 'Noise Freq',
        section: noise,
        min: 0.1,
        max: 3,
        default: 0.78821,
        step: 0.00001,
        reset: 0.001,
        hint: 'How tight the bends are: high values give small, busy ripples.',
        visual: 'frequency',
    },
    time: {
        kind: 'number',
        label: 'Time',
        section: noise,
        min: 0.001,
        max: 2,
        default: 0.8924,
        step: 0.0001,
        reset: 0.001,
        hint: 'Slides through the noise: small steps change the bends a little.',
        visual: 'phase',
    },
    octaves: {
        kind: 'number',
        label: 'Octaves',
        section: noise,
        min: 1,
        max: 16,
        default: 13,
        step: 1,
        reset: 1,
        hint: 'How many layers of finer bends sit on top of the large ones.',
        visual: 'noise',
    },
    lacunarity: {
        kind: 'number',
        label: 'Lacunarity',
        section: noise,
        min: 0.1,
        max: 5,
        default: 2.231,
        step: 0.001,
        reset: 1,
        hint: 'How much finer each layer of bends is than the layer before.',
        visual: 'noise',
    },
    gain: {
        kind: 'number',
        label: 'Gain',
        section: noise,
        min: 0,
        max: 1,
        default: 0.357,
        step: 0.001,
        reset: 0.5,
        hint: 'How strong the fine layers are: high values make the lines rougher.',
        visual: 'noise',
    },
    seed: { kind: 'seed', label: 'Seed', section: noise, default: 0.4242, hint: 'Picks a different noise pattern.' },

    xShapes: {
        kind: 'number',
        label: 'x - Shapes',
        section: grid,
        min: 1,
        max: 500,
        default: 135,
        step: 1,
        reset: 20,
        hint: 'How many points each row has, and so how many columns cross the sheet.',
        visual: 'count',
    },
    yShapes: {
        kind: 'number',
        label: 'y - Shapes',
        section: grid,
        min: 1,
        max: 500,
        default: 371,
        step: 1,
        reset: 20,
        hint: 'How many rows cross the sheet.',
        visual: 'count',
    },
    xAmp: {
        kind: 'number',
        label: 'x - Amp',
        section: grid,
        min: -1,
        max: 1,
        default: 0.848,
        step: 0.001,
        reset: 1,
        hint: 'How far the noise pushes the points to the side.',
        visual: 'amplitude',
    },
    yAmp: {
        kind: 'number',
        label: 'y - Amp',
        section: grid,
        min: -1,
        max: 1,
        default: 0.698,
        step: 0.001,
        reset: 1,
        hint: 'How far the noise pushes the points up and down.',
        visual: 'amplitude',
    },
    xOffset: {
        kind: 'number',
        label: 'x - Offset',
        section: grid,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'Moves the grid left or right, as a part of the sheet width.',
        visual: 'offset',
    },
    yOffset: {
        kind: 'number',
        label: 'y - Offset',
        section: grid,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'Moves the grid up or down, as a part of the sheet height.',
        visual: 'offset',
    },
    scale: {
        kind: 'number',
        label: 'Scale',
        section: grid,
        min: 0.1,
        max: 2,
        default: 0.59,
        step: 0.01,
        reset: 1,
        hint: 'Makes the whole grid larger or smaller around the sheet center.',
        visual: 'size',
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: grid,
        only: 'lineArt',
        default: true,
        hint: 'Treats the grid as a solid surface: front parts hide the lines behind.',
    },

    xStrokeWidth: {
        kind: 'number',
        label: 'x - Stroke Width',
        section: stroke,
        min: 0,
        max: 1,
        default: 0.159,
        step: 0.001,
        hint: 'How thick the rows are; at 0 the rows are not drawn.',
        visual: 'stroke',
    },
    yStrokeWidth: {
        kind: 'number',
        label: 'y - Stroke Width',
        section: stroke,
        min: 0,
        max: 1,
        default: 0,
        step: 0.001,
        hint: 'How thick the columns are; at 0 the columns are not drawn.',
        visual: 'stroke',
    },

    gridAngle: {
        kind: 'number',
        label: 'Grid Angle',
        section: gridColor,
        only: 'color',
        min: 0,
        max: 360,
        default: 271,
        step: 1,
        hint: 'The direction the line color gradient runs across the sheet.',
        control: 'dial',
        unit: '°',
        tint: ['gridStart', 'gridEnd'],
    },
    gridStart: {
        kind: 'color',
        label: 'Grid Start',
        section: gridColor,
        only: 'color',
        default: '#a6ff00',
        hint: 'The line color where the gradient starts.',
    },
    gridEnd: {
        kind: 'color',
        label: 'Grid End',
        section: gridColor,
        only: 'color',
        default: '#00ffe1',
        hint: 'The line color where the gradient ends.',
    },
    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 132,
        step: 1,
        hint: 'The direction the background gradient runs across the sheet.',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
    },
    bgStart: {
        kind: 'color',
        label: 'Background Start',
        section: background,
        only: 'color',
        default: '#3d0000',
        hint: 'The background color where the gradient starts.',
    },
    bgEnd: {
        kind: 'color',
        label: 'Background End',
        section: background,
        only: 'color',
        default: '#1b0029',
        hint: 'The background color where the gradient ends.',
    },
    rowPen: {
        kind: 'pen',
        label: 'Row Pen',
        section: pens,
        default: 1,
        hint: 'The pen that draws the rows.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && (p.xStrokeWidth as number) > 0,
    },
    columnPen: {
        kind: 'pen',
        label: 'Column Pen',
        section: pens,
        default: 1,
        hint: 'The pen that draws the columns.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && (p.yStrokeWidth as number) > 0,
    },
} as const

/** The params of the warped grid: the noise, grid and stroke keys of the sheet, with the same specs. */
const warpedParams = {
    noiseFreq: gridSheet.noiseFreq,
    time: gridSheet.time,
    octaves: gridSheet.octaves,
    lacunarity: gridSheet.lacunarity,
    gain: gridSheet.gain,
    seed: gridSheet.seed,
    xShapes: gridSheet.xShapes,
    yShapes: gridSheet.yShapes,
    xAmp: gridSheet.xAmp,
    yAmp: gridSheet.yAmp,
    xOffset: gridSheet.xOffset,
    yOffset: gridSheet.yOffset,
    scale: gridSheet.scale,
    fill: gridSheet.fill,
    xStrokeWidth: gridSheet.xStrokeWidth,
    yStrokeWidth: gridSheet.yStrokeWidth,
}

type P = ParamValues<typeof warpedParams>
type Lines = ShapeLines['lines']
/** The noise: (dx, dy) of each point, row by row. */
type Data = { displacement: Float32Array }

const NOISE_DEPS = ['xShapes', 'yShapes', 'noiseFreq', 'lacunarity', 'gain', 'time', 'seed', 'octaves'] as const

/** A draft leaves out the noise octaves that together move a point by less than this (mm). */
const DRAFT_NOISE_MM = 0.5

// The last noise field of a draft and of a full prepare: Hidden Lines makes every grid param a prepare dep, and
// most of them do not change the noise. A drag runs a draft and then a full prepare for each step, so each keeps its own.
const lastNoise: Record<'draft' | 'full', { key: string; displacement: Float32Array } | null> = {
    draft: null,
    full: null,
}

function noiseField(p: P, size: Size): Float32Array {
    // one unit of displacement moves a point by up to `reach` mm (see `warp`)
    const reach = Math.max(Math.abs(p.xAmp) * size.w, Math.abs(p.yAmp) * size.h) * p.scale
    const slot = isDraft() ? 'draft' : 'full'
    const octaves = slot === 'draft' ? usefulOctaves(p, DRAFT_NOISE_MM / reach) : usefulOctaves(p)
    const key = JSON.stringify([...NOISE_DEPS.map((k) => p[k]), octaves])
    let last = lastNoise[slot]
    if (last?.key !== key) {
        last = { key, displacement: computeDisplacement(p, 0, p.yShapes, octaves) }
        lastNoise[slot] = last
    }
    // a copy: the result's buffers are transferred out of the worker
    return last.displacement.slice()
}

/**
 * The grid as a surface: each band of cells between two rows is a shape that hides what lies behind it, and lower rows
 * are in front. A band draws its top row (part 0) and its column pieces (part 1); the bottom row belongs to the next
 * band. The pieces stay unjoined: Join Edges joins them after the hidden lines are gone.
 */
function surfaceLines(p: P, rows: Float32Array): { lines: Lines; fills: number[][][] } {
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
function wholeLines(p: P, rows: Float32Array, columns: Float32Array): Lines {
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

// two-color gradient across the frame, mixed in srgb
function gradient(size: Size, angle: number, start: string, end: string): LinearGradient {
    return {
        ...gradientLine(size, angle),
        stops: [
            { offset: 0, color: start },
            { offset: 1, color: end },
        ],
    }
}

// warp the grid and scale it around the center; rows are xShapes points, columns yShapes points
function warp(p: P, size: Size, displacement: Float32Array) {
    const { xShapes, yShapes, scale } = p
    const xOffset = p.xOffset * size.w
    const yOffset = p.yOffset * size.h
    const xAmp = p.xAmp * size.w
    const yAmp = p.yAmp * size.h
    const rows = new Float32Array(xShapes * yShapes * 2)
    const columns = new Float32Array(xShapes * yShapes * 2)

    const cx = size.w / 2
    const cy = size.h / 2
    for (let y = 0; y < yShapes; y++) {
        for (let x = 0; x < xShapes; x++) {
            const k = (y * xShapes + x) * 2
            const px = (xOffset + (x / xShapes) * size.w + displacement[k] * xAmp - cx) * scale + cx
            const py = (yOffset + (y / yShapes) * size.h + displacement[k + 1] * yAmp - cy) * scale + cy

            rows[k] = px
            rows[k + 1] = py

            const c = (x * yShapes + y) * 2
            columns[c] = px
            columns[c + 1] = py
        }
    }
    return { rows, columns }
}

/** A grid of rows (part 0) and columns (part 1), bent by noise; with Fill on its bands of cells hide each other. */
export const warpedGridNode = defineNode({
    type: 'warped-grid',
    name: 'Warped Grid',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: warpedParams,
    // Offsets are parts of the frame size, and the grid is scaled about the center after the offset.
    canvas: (p, frame) => [
        {
            kind: 'drag',
            label: 'Move the grid',
            x: { key: 'xOffset', per: 1 / (frame.w * p.scale) },
            y: { key: 'yOffset', per: 1 / (frame.h * p.scale) },
        },
        { kind: 'scale', label: 'Grid scale', key: 'scale' },
    ],
    worker: true,
    // a draft reads the amplitudes and the scale too: they decide which octaves show
    prepareDeps: [...NOISE_DEPS, 'xAmp', 'yAmp', 'scale'],
    prepareUsesFrame: true,

    prepare: (p, { frame }): Data => ({ displacement: noiseField(p, frame) }),

    // Built at the first read, one time: with Fill off Hidden Lines' prepare reads no lines, and with Fill on the line
    // art after it reads none.
    lineArt(p, { frame }, _inputs, { displacement }): ShapeLines {
        if (!p.fill) {
            let lines: Lines | undefined
            const build = () => {
                const { rows, columns } = warp(p, frame, displacement)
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
        const surface = () => (built ??= surfaceLines(p, warp(p, frame, displacement).rows))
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
    },

    // The rows and the columns, one path each, in the stroke paint of the colour node; the widths are the grid's own,
    // as they also decide which lines plot. The surface has no fill in colour.
    paints(p, { frame }, _inputs, { displacement }) {
        const { xShapes, yShapes } = p
        const { rows, columns } = warp(p, frame, displacement)
        const unit = frame.w / 100
        const styleOf = ({ stroke, strokeOpacity }: StrokeStyle, strokeWidth: number) =>
            strokeOpacity < 1 ? { stroke, strokeWidth, strokeOpacity } : { stroke, strokeWidth }
        return {
            strokeUnit: unit,
            shapes: [
                {
                    t: 0,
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
                    t: 1,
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
    },

    messages: (p) =>
        p.xStrokeWidth === 0 && p.yStrokeWidth === 0 ? ['Both stroke widths are 0 — nothing to draw.'] : [],
})

/**
 * Draws a gradient background, then the lines of the shapes in one gradient across the frame, with no fill. A source
 * that ignores `fillOpacity` (Fabric Sheet) gets the background colour, so its faces hide and the lines show.
 */
export const gridColoursNode = defineNode({
    type: 'grid-colours',
    name: 'Grid Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    // the GL mesh preview cannot draw a gradient stroke
    gpuPreview: false,
    params: {
        gridAngle: gridSheet.gridAngle,
        gridStart: gridSheet.gridStart,
        gridEnd: gridSheet.gridEnd,
        bgAngle: gridSheet.bgAngle,
        bgStart: gridSheet.bgStart,
        bgEnd: gridSheet.bgEnd,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, { frame }, inputs) {
        const v = inputs.shapes
        const grid = gradient(frame, p.gridAngle, p.gridStart, p.gridEnd)
        const background = gradient(frame, p.bgAngle, p.bgStart, p.bgEnd)
        target.rect(0, 0, frame.w, frame.h, { fill: background })
        // Warped Grid has its own stroke widths; the shapes of another source get a thin line
        const stroke: StrokeStyle = { stroke: grid, strokeOpacity: 1, strokeWidth: 0.2 * v.strokeUnit }
        for (const s of v.shapes) s.paint(target, { fill: p.bgStart, fillOpacity: 0 }, stroke)
    },
})

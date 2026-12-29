import type { Geometry } from '@xpen/vector/geometry'
import type { LinearGradient, Size } from '@xpen/vector/types'
import { defineTool, type ParamValue, type ParamValues } from '../define'
import { isMulti } from '../border'
import {
    DRAFT_RES,
    MIN_PIECE_MM,
    joinByPen,
    longEnough,
    occludeGeometry,
    packParts,
    unpackParts,
    type OccludeShape,
    type PackedParts,
} from '../occlude'
import { gradientLine } from '../paint'
import { isDraft } from '../draft'
import { computeDisplacement, usefulOctaves } from './field'

const noise = 'Noise'
const grid = 'Grid'
const stroke = 'Stroke'
const gridColor = 'Grid Color'
const background = 'Background'
const pens = 'Pens'

const waveDetailVisible = (p: Record<string, ParamValue>) => p.pattern === 'waves' && Number(p.waveDetail) > 0

const noiseOnly = (p: Record<string, ParamValue>) => !p.pattern || p.pattern === 'noise'

const params = {
    pattern: {
        kind: 'select',
        label: 'Pattern',
        section: noise,
        options: [
            { value: 'noise', label: 'Noise' },
            { value: 'waves', label: 'Waves' },
            { value: 'rings', label: 'Rings' },
        ],
        default: 'noise',
        hint: 'Noise makes organic folds; Waves makes regular bends; Rings makes ripples around the center.',
    },
    waveVariation: {
        kind: 'number',
        label: 'Wave variation',
        section: noise,
        min: 0,
        max: 100,
        step: 1,
        default: 0,
        reset: 0,
        unit: '%',
        hint: 'Adds smooth, seeded changes to wave spacing and strength; 0 keeps regular waves.',
        visual: 'noise',
        visibleWhen: (p: Record<string, ParamValue>) => p.pattern === 'waves',
    },
    variationScale: {
        kind: 'number',
        label: 'Variation scale',
        section: noise,
        min: 0.25,
        max: 4,
        step: 0.05,
        default: 1.5,
        reset: 1.5,
        hint: 'Low values give broad irregular bends; high values give smaller, more frequent variations.',
        visual: 'frequency',
        visibleWhen: (p: Record<string, ParamValue>) => p.pattern === 'waves' && Number(p.waveVariation) > 0,
    },
    waveDetail: {
        kind: 'number',
        label: 'Fine detail',
        section: noise,
        min: 0,
        max: 100,
        step: 1,
        default: 0,
        reset: 0,
        unit: '%',
        visual: 'noise',
        hint: 'Adds smaller seeded bends on top of the waves; 0 preserves the broad pattern alone.',
        visibleWhen: (p: Record<string, ParamValue>) => p.pattern === 'waves',
    },
    waveDetailLayers: {
        kind: 'number',
        label: 'Detail layers',
        section: noise,
        min: 1,
        max: 6,
        step: 1,
        default: 3,
        reset: 3,
        visual: 'noise',
        hint: 'Adds progressively finer layers, like terrain octaves; detail too fine for the grid is faded out.',
        visibleWhen: waveDetailVisible,
    },
    waveDetailFrequency: {
        kind: 'number',
        label: 'Detail frequency',
        section: noise,
        min: 1.25,
        max: 4,
        step: 0.05,
        default: 2,
        reset: 2,
        visual: 'frequency',
        hint: 'Frequency multiplier per layer: 2 makes each layer twice as fine as the one before.',
        visibleWhen: waveDetailVisible,
    },
    waveDetailPersistence: {
        kind: 'number',
        label: 'Detail persistence',
        section: noise,
        min: 0,
        max: 0.8,
        step: 0.01,
        default: 0.5,
        reset: 0.5,
        visual: 'amplitude',
        hint: 'Strength retained by each finer layer: 0.5 halves it; 0 leaves only the first layer.',
        visibleWhen: waveDetailVisible,
    },
    patternStretch: {
        kind: 'number',
        label: 'Pattern stretch',
        section: noise,
        min: 0.25,
        max: 4,
        step: 0.01,
        default: 1,
        reset: 1,
        hint: 'Above 1 stretches the pattern horizontally and compresses it vertically; below 1 reverses this.',
        visual: 'stretch',
    },
    bendAngle: {
        kind: 'number',
        label: 'Bend direction',
        section: noise,
        min: 0,
        max: 360,
        step: 1,
        default: 0,
        reset: 0,
        unit: '°',
        control: 'dial',
        hint: 'Rotates the direction points move, without rotating the grid itself.',
    },
    distortion: {
        kind: 'number',
        label: 'Distortion',
        section: noise,
        min: 0,
        max: 100,
        default: 35,
        step: 1,
        reset: 0,
        unit: '%',
        hint: 'Overall bend strength: 0 gives a straight grid; 100 uses the full axis amplitudes.',
        visual: 'warp',
    },
    pinEdges: {
        kind: 'toggle',
        label: 'Hold edges',
        section: noise,
        default: true,
        hint: 'Keeps the outer rows and columns in place while the interior bends.',
    },
    edgeFalloff: {
        kind: 'number',
        label: 'Edge falloff',
        section: noise,
        min: 0.25,
        max: 4,
        step: 0.05,
        default: 1,
        reset: 1,
        hint: 'High values concentrate bends near the center; low values spread them toward the held edges.',
        visual: 'softness',
        visibleWhen: (p: Record<string, ParamValue>) => p.pinEdges === true,
    },
    noiseFreq: {
        kind: 'number',
        label: 'Bend frequency',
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
        label: 'Phase',
        section: noise,
        min: 0.001,
        max: 2,
        default: 0.8924,
        step: 0.0001,
        reset: 0.001,
        hint: 'Moves through the pattern: small steps shift the bends gradually.',
        visual: 'phase',
    },
    octaves: {
        visibleWhen: noiseOnly,
        kind: 'number',
        label: 'Detail layers',
        section: noise,
        min: 1,
        max: 16,
        default: 4,
        step: 1,
        reset: 1,
        hint: 'How many layers of finer bends sit on top of the large ones.',
        visual: 'noise',
    },
    lacunarity: {
        visibleWhen: noiseOnly,
        kind: 'number',
        label: 'Detail frequency',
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
        visibleWhen: noiseOnly,
        kind: 'number',
        label: 'Detail strength',
        section: noise,
        min: 0,
        max: 1,
        default: 0.25,
        step: 0.001,
        reset: 0.5,
        hint: 'How strong the fine layers are: high values make the lines rougher.',
        visual: 'noise',
    },
    seed: {
        visibleWhen: (p: Record<string, ParamValue>) =>
            noiseOnly(p) || (p.pattern === 'waves' && (Number(p.waveVariation) > 0 || Number(p.waveDetail) > 0)),
        kind: 'seed',
        label: 'Seed',
        section: noise,
        default: 0.4242,
        hint: 'Picks a different noise pattern, wave variation, or fine detail.',
    },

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

type P = ParamValues<typeof params>
/** `lines`: the visible lines with Fill on. */
type Data = { displacement: Float32Array; lines: PackedParts | null }

const NOISE_DEPS = [
    'pattern',
    'patternStretch',
    'waveVariation',
    'variationScale',
    'waveDetail',
    'waveDetailLayers',
    'waveDetailFrequency',
    'waveDetailPersistence',
    'xShapes',
    'yShapes',
    'noiseFreq',
    'lacunarity',
    'gain',
    'time',
    'seed',
    'octaves',
] as const

/** A draft leaves out the noise octaves that together move a point by less than this (mm). */
const DRAFT_NOISE_MM = 0.1

// The last noise field of a draft and of a full prepare: Fill makes every grid param a prepare dep, and most of them
// do not change the noise. A drag runs a draft and then a full prepare for each step, so each keeps its own.
const lastNoise: Record<'draft' | 'full', { key: string; displacement: Float32Array } | null> = {
    draft: null,
    full: null,
}

function noiseField(p: P, size: Size): Float32Array {
    // one unit of displacement moves a point by up to `reach` mm (see `warp`)
    const angle = (p.bendAngle * Math.PI) / 180
    const ax = Math.abs(p.xAmp) * size.w
    const ay = Math.abs(p.yAmp) * size.h
    const reach =
        Math.max(
            ax * Math.abs(Math.cos(angle)) + ay * Math.abs(Math.sin(angle)),
            ax * Math.abs(Math.sin(angle)) + ay * Math.abs(Math.cos(angle))
        ) *
        p.scale *
        (p.distortion / 100)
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
 * The grid as a surface: each band of cells between two rows hides what lies behind it, and lower rows are in
 * front. A band draws its top row and its column pieces; the bottom row belongs to the next band.
 */
function surfaceLines(p: P, size: Size, rows: Float32Array): PackedParts {
    const { xShapes, yShapes } = p
    const drawRows = p.xStrokeWidth > 0 && xShapes > 1
    const drawColumns = p.yStrokeWidth > 0 && yShapes > 1

    const shapes: OccludeShape[] = []
    for (let y = 0; y < yShapes; y++) {
        const lines: number[][] = []
        // the part of each line: 0 rows, 1 columns
        const parts: number[] = []
        const fill: number[][] = []
        // where rows y and y + 1 start in `rows`
        const top = y * xShapes * 2
        const bottom = top + xShapes * 2
        if (drawRows) {
            lines.push(Array.from(rows.subarray(top, bottom)))
            parts.push(0)
        }
        if (y + 1 < yShapes) {
            if (drawColumns) {
                for (let x = 0; x < xShapes; x++) {
                    lines.push([
                        rows[top + 2 * x],
                        rows[top + 2 * x + 1],
                        rows[bottom + 2 * x],
                        rows[bottom + 2 * x + 1],
                    ])
                    parts.push(1)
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
        shapes.push({ lines, fill, pens: parts })
    }
    // the pieces stay unjoined: a column is cut into one piece per band, and `lineArt` joins them again (per pen) so
    // it plots without pen lifts. Keep short band pieces here: only complete joined lines may be filtered.
    return packParts(occludeGeometry(shapes, size, 0.1, DRAFT_RES, 0))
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
    const xAmp = p.xAmp * size.w * (p.distortion / 100)
    const yAmp = p.yAmp * size.h * (p.distortion / 100)
    const rows = new Float32Array(xShapes * yShapes * 2)
    const columns = new Float32Array(xShapes * yShapes * 2)

    const angle = (p.bendAngle * Math.PI) / 180
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const cx = size.w / 2
    const cy = size.h / 2
    for (let y = 0; y < yShapes; y++) {
        for (let x = 0; x < xShapes; x++) {
            const k = (y * xShapes + x) * 2
            // Smoothly fade the displacement to zero at the actual outer samples. A singleton axis
            // has no pair of edges, so it leaves the other axis free to bend.
            const u = xShapes > 1 ? x / (xShapes - 1) : 0.5
            const v = yShapes > 1 ? y / (yShapes - 1) : 0.5
            const envelope = p.pinEdges ? (16 * u * (1 - u) * v * (1 - v)) ** p.edgeFalloff : 1
            const dx = displacement[k] * xAmp * envelope
            const dy = displacement[k + 1] * yAmp * envelope
            const px = (xOffset + (x / xShapes) * size.w + (cos * dx - sin * dy) - cx) * scale + cx
            const py = (yOffset + (y / yShapes) * size.h + (sin * dx + cos * dy) - cy) * scale + cy

            rows[k] = px
            rows[k + 1] = py

            const c = (x * yShapes + y) * 2
            columns[c] = px
            columns[c + 1] = py
        }
    }
    return { rows, columns }
}

export const gridTool = defineTool<typeof params, Data>({
    id: 'grid',
    name: 'Grid',
    params,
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
    prepareDeps: [
        'distortion',
        'pinEdges',
        'edgeFalloff',
        'bendAngle',
        ...NOISE_DEPS,
        'xOffset',
        'yOffset',
        'xAmp',
        'yAmp',
        'scale',
        'xStrokeWidth',
        'yStrokeWidth',
        'fill',
    ],
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        const displacement = noiseField(p, frame)
        if (!p.fill) return { displacement, lines: null }
        return { displacement, lines: surfaceLines(p, frame, warp(p, frame, displacement).rows) }
    },

    color(target, p, { frame }, { displacement }) {
        const grid = gradient(frame, p.gridAngle, p.gridStart, p.gridEnd)
        const background = gradient(frame, p.bgAngle, p.bgStart, p.bgEnd)
        target.rect(0, 0, frame.w, frame.h, { fill: background })

        const { xShapes, yShapes } = p
        const { rows, columns } = warp(p, frame, displacement)
        const unit = frame.w / 100

        target.path(
            Array.from({ length: yShapes }, (_, y) => rows.subarray(y * xShapes * 2, (y + 1) * xShapes * 2)),
            false,
            { stroke: grid, strokeWidth: p.xStrokeWidth * unit }
        )
        target.path(
            Array.from({ length: xShapes }, (_, x) => columns.subarray(x * yShapes * 2, (x + 1) * yShapes * 2)),
            false,
            { stroke: grid, strokeWidth: p.yStrokeWidth * unit }
        )
    },

    lineArt(p, { frame }, { displacement, lines }) {
        // one pen in single mode, so rows and columns still join
        const [rowPen, columnPen] = isMulti(p) ? [p.rowPen, p.columnPen] : [1, 1]
        if (lines) {
            return joinByPen(unpackParts(lines, [rowPen, columnPen]), 0.25).filter((line) =>
                longEnough(line.points, MIN_PIECE_MM)
            )
        }
        const { xShapes, yShapes } = p
        const { rows, columns } = warp(p, frame, displacement)
        const out: Geometry = []

        // With one shape in a direction its lines are single points (dots); they are not drawn.
        if (p.xStrokeWidth > 0 && xShapes > 1) {
            for (let y = 0; y < yShapes; y++) {
                out.push({ pen: rowPen, points: Array.from(rows.subarray(y * xShapes * 2, (y + 1) * xShapes * 2)) })
            }
        }
        if (p.yStrokeWidth > 0 && yShapes > 1) {
            for (let x = 0; x < xShapes; x++) {
                out.push({
                    pen: columnPen,
                    points: Array.from(columns.subarray(x * yShapes * 2, (x + 1) * yShapes * 2)),
                })
            }
        }
        return out
    },

    messages: (p) =>
        p.xStrokeWidth === 0 && p.yStrokeWidth === 0 ? ['Both stroke widths are 0 — nothing to draw.'] : [],
})

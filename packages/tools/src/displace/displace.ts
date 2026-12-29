import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import { penListParam } from '../border'
import type { NumberSpec, ParamValue, ParamValues } from '../define'
import { coarser } from '../draft'
import {
    FULL_TOLERANCE,
    sheetSize,
    toleranceFor,
    ZERO_FIELD,
    type Field,
    type Places,
    type Spend,
} from '../graph/field'
import { defineNode, type ShapeLines } from '../graph/types'
import { simplex3 } from '../noise'
import { packLines, pointsOf, unpackLines, type PackedLines } from '../occlude'
import { shapeGeometry } from '../nodes/ramp-colours'
import { areaBelow } from '../rows'

const lines = 'Lines'
const noise = 'Noise'
const areas = 'Areas'
const colors = 'Colors'

const STYLES = [
    { value: 'smooth', label: 'Smooth', glyph: 'smooth' },
    { value: 'ridged', label: 'Ridged', glyph: 'ridged' },
    { value: 'billow', label: 'Billow', glyph: 'billow' },
    { value: 'stepped', label: 'Stepped', glyph: 'stepped' },
] as const

const num = <const M extends Partial<NumberSpec> = {}>(
    label: string,
    section: string,
    min: number,
    max: number,
    def: number,
    step: number,
    more: M = {} as M
) => ({ kind: 'number', label, section, min, max, default: def, step, ...more }) as const
const color = (label: string, def: string) =>
    ({ kind: 'color', label, section: colors, only: 'color', default: def }) as const

/** The params of the Displace tool, in panel order: the template takes their order, defaults, resets and hints. */
export const displaceSheet = {
    rows: num('Rows', lines, 2, 400, 90, 1, {
        visual: 'count',
        reset: 90,
        hint: 'How many horizontal lines run down the sheet.',
    }),
    detail: num('Detail', lines, 20, 2000, 500, 1, {
        visual: 'detail',
        reset: 500,
        hint: 'How many points make each line. More points give finer shapes.',
    }),
    marginX: num('x - Margin', lines, 0, 0.4, 0.06, 0.001, {
        visual: 'margin',
        hint: 'The empty space at the left and right edges, as a part of the width.',
    }),
    marginY: num('y - Margin', lines, 0, 0.4, 0.08, 0.001, {
        visual: 'margin',
        hint: 'The empty space at the top and bottom edges, as a part of the height.',
    }),
    amplitude: num('Amplitude', lines, -30, 30, 10, 0.01, {
        visual: 'amplitude',
        reset: 0,
        hint: 'How far the noise lifts the lines. Below zero pushes them down.',
    }),
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: lines,
        only: 'lineArt',
        default: true,
        hint: 'Each line hides the lines behind it, like a solid surface.',
    },
    flat: {
        kind: 'toggle',
        label: 'Flat Lines',
        section: lines,
        only: 'lineArt',
        default: true,
        hint: 'Keeps the flat parts of each line. Off draws only the raised parts.',
    },

    style: {
        kind: 'select',
        label: 'Style',
        section: noise,
        options: STYLES,
        default: 'ridged',
        hint: 'The shape of the hills: smooth, sharp ridges, round bumps or terraces.',
    },
    scale: num('Scale', noise, 0.2, 30, 4, 0.01, {
        visual: 'frequency',
        reset: 4,
        hint: 'How many hills fit on the sheet. Higher gives smaller hills.',
    }),
    octaves: num('Octaves', noise, 1, 8, 5, 1, {
        visual: 'noise',
        hint: 'How many layers of finer detail sit on top of the big hills.',
    }),
    warp: num('Warp', noise, 0, 3, 0.6, 0.001, {
        visual: 'warp',
        reset: 0,
        hint: 'How much the hills twist and swirl.',
    }),
    seed: {
        kind: 'seed',
        label: 'Seed',
        section: noise,
        default: 7,
        hint: 'Picks a different random pattern of hills.',
    },

    coverage: num('Coverage', areas, 0, 1, 0.55, 0.001, {
        reset: 1,
        hint: 'How much of the sheet has hills. The rest stays flat.',
    }),
    areaScale: num('Area Scale', areas, 0.2, 10, 1.6, 0.01, {
        visual: 'frequency',
        reset: 1.6,
        visibleWhen: (p: Record<string, ParamValue>) => (p.coverage as number) < 1,
        hint: 'How many hilly areas fit on the sheet. Higher gives smaller areas.',
    }),
    softness: num('Softness', areas, 0.01, 1, 0.25, 0.001, {
        visual: 'softness',
        visibleWhen: (p: Record<string, ParamValue>) => (p.coverage as number) < 1,
        hint: 'How gently the hilly areas fade into the flat areas.',
    }),

    background: { ...color('Background', '#0d0b14'), hint: 'The color of the sheet behind the lines.' },
    fillColor: { ...color('Fill', '#0d0b14'), hint: 'The color of the surface under each line.' },
    strokeStart: { ...color('Stroke Start', '#f2ede4'), hint: 'The line color at the top of the sheet.' },
    strokeEnd: { ...color('Stroke End', '#ff7a45'), hint: 'The line color at the bottom of the sheet.' },
    strokeAlpha: num('Stroke Alpha', colors, 0, 1, 1, 0.01, {
        only: 'color',
        tint: ['strokeStart'],
        hint: 'How solid the lines are. Zero hides them.',
    }),
    strokeWidth: num('Stroke Width', colors, 0, 1, 0.2, 0.001, {
        visual: 'stroke',
        only: 'color',
        hint: 'How thick the lines are.',
    }),

    ...colorParams('oklch'),
    pens: penListParam('The pens, spread evenly from the first row to the last.'),
} as const

/** The params of the rows: the line and area keys of the sheet, with the same specs. */
const rowParams = {
    rows: displaceSheet.rows,
    detail: displaceSheet.detail,
    marginX: displaceSheet.marginX,
    marginY: displaceSheet.marginY,
    amplitude: displaceSheet.amplitude,
    fill: displaceSheet.fill,
    flat: displaceSheet.flat,
    coverage: displaceSheet.coverage,
    areaScale: displaceSheet.areaScale,
    softness: displaceSheet.softness,
}

type P = ParamValues<typeof rowParams>

interface Data {
    /** The full rows, top to bottom: what each row hides with Fill on. */
    rows: PackedLines
    /** The drawn pieces of the rows (the whole rows with Flat Lines on) and the row of each. */
    pieces: PackedLines
    pieceRow: Uint32Array
}

/** Params that change the rows and their pieces. */
const GEOMETRY = [
    'rows',
    'detail',
    'marginX',
    'marginY',
    'amplitude',
    'flat',
    'coverage',
    'areaScale',
    'softness',
] as const satisfies readonly (keyof P)[]

/** A draft samples each row at a quarter of the points, but keeps one point per this many mm (never more than Detail). */
const DRAFT_SAMPLE_MM = 0.5
/** With Flat Lines off, a point counts as flat when it moved less than this (mm), and a piece is left out when no point moved more than `MIN_LIFT`. */
const FLAT = 0.05
const MIN_LIFT = 0.5
/** The farthest that a pattern moves a point (mm): a very large value stays finite. */
const MAX_LIFT = 1e6

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => x * x * (3 - 2 * x)

/** The noise of Displace: layer `i` is a pattern of its own; variant 1 reads far away from all layers of variant 0. */
export function layerNoise(seed: number, variant: 0 | 1 = 0): (x: number, y: number, i: number) => number {
    const z = (Math.abs(seed) % 1000) * 1.731
    const far = variant * 1000
    // the order of the operations decides the last bits
    return (x, y, i) => simplex3(x, y, z + i * 17.1 + far)
}

/** How much of the lift is left at (u, v), 0 to 1, in short sides of the sheet: 0 in the flat areas. */
function areaOf(p: P, seed: number): (u: number, v: number) => number {
    const layer = layerNoise(seed)
    return (u, v) => {
        if (p.coverage >= 1) return 1
        if (p.coverage <= 0) return 0
        const a = p.areaScale
        const m = 0.5 + 0.7 * (0.7 * layer(u * a + 31, v * a, 50) + 0.3 * layer(u * a * 2.1, v * a * 2.1 + 7, 51))
        return smooth(clamp01((m - (1 - p.coverage)) / p.softness + 0.5))
    }
}

export interface Row {
    points: number[]
    /** The y of the row before it is moved. */
    base: number
}

/** The rows, top to bottom; y grows down the page. With a positive Amplitude, `pattern` lifts the lines where it is over 0. */
export function displaceRows(p: P, frame: Size, pattern: Field, spend: Spend): Row[] {
    const left = p.marginX * frame.w
    const top = p.marginY * frame.h
    const width = frame.w - 2 * left
    const n = Math.max(2, Math.round(p.rows))
    const detail = Math.max(2, Math.round(p.detail))
    // amplitudes are in row spacings, so the overlap does not depend on the row count
    const spacing = (frame.h - 2 * top) / (n - 1)
    const samples = coarser(detail, 0.25, Math.min(detail, Math.ceil(width / DRAFT_SAMPLE_MM)))
    const unit = Math.min(frame.w, frame.h)
    const area = areaOf(p, pattern.seed ?? 0)

    // one unit of the pattern moves a point by `reach` mm; at 0 neither the pattern nor the area noise is read
    const reach = pattern === ZERO_FIELD ? 0 : Math.abs(p.amplitude) * spacing
    const values = new Float64Array(samples + 1)
    const xs = Float64Array.from(values, (_, k) => left + (k / samples) * width)
    const shortX = xs.map((x) => x / unit)
    const shortY = new Float64Array(samples + 1)
    const at: Places = {
        x: xs.map((x) => x / frame.w),
        y: new Float64Array(samples + 1),
        z: new Float64Array(samples + 1),
        rows: n,
        ...sheetSize(frame),
        frame,
        shortX,
        shortY,
    }
    const tolerance = reach > 0 ? toleranceFor(reach) : 0
    // the work of the full result, in a draft too: the same graph is always refused or never
    if (reach > 0) spend(pattern.cost(FULL_TOLERANCE), n * (detail + 1))

    const out: Row[] = []
    for (let i = 0; i < n; i++) {
        const base = top + i * spacing
        const v = base / unit
        if (reach > 0) {
            at.y.fill(base / frame.h)
            shortY.fill(v)
            pattern.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance }, values)
        }
        const points = new Array<number>((samples + 1) * 2)
        for (let k = 0; k <= samples; k++) {
            points[2 * k] = xs[k]
            let lift = 0
            if (reach > 0 && Number.isFinite(values[k])) {
                // the order of the operations decides the last bits
                lift = Math.max(-MAX_LIFT, Math.min(MAX_LIFT, p.amplitude * spacing * values[k])) * area(shortX[k], v)
            }
            points[2 * k + 1] = base - lift
        }
        out.push({ points, base })
    }
    return out
}

/** The moved parts of a row, each with one unmoved point at both ends. */
function displacedPieces({ points, base }: Row): number[][] {
    const out: number[][] = []
    const n = points.length / 2
    let start = -1
    let most = 0
    for (let k = 0; k <= n; k++) {
        const lift = k < n ? Math.abs(points[2 * k + 1] - base) : 0
        if (lift > FLAT && start < 0) start = Math.max(0, k - 1)
        if (start >= 0) most = Math.max(most, lift)
        if (lift <= FLAT && start >= 0) {
            if (most > MIN_LIFT) out.push(points.slice(2 * start, 2 * Math.min(n, k + 1)))
            start = -1
            most = 0
        }
    }
    return out
}

/** Rows that a pattern lifts, as shapes, top (back) to bottom (front); with Fill on, each full row hides the area below it. */
export const liftedRowsNode = defineNode({
    type: 'lifted-rows',
    name: 'Lifted Rows',
    category: 'source',
    inputs: [{ key: 'pattern', label: 'Pattern', type: 'field' }],
    output: 'shapes',
    params: rowParams,
    // The pattern of many rows takes a moment, so it runs off the main thread.
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare(p, { frame }, { pattern }, { spend }): Data {
        const rows = displaceRows(p, frame, pattern, spend)
        const drawn = rows.map((r) => (p.flat ? [r.points] : displacedPieces(r)))
        return {
            rows: packLines(rows.map((r) => r.points)),
            pieces: packLines(drawn.flat()),
            pieceRow: Uint32Array.from(drawn.flatMap((d, i) => d.map(() => i))),
        }
    },

    // the lines are the pieces of each row, but a row hides with the full row: also a row with no pieces;
    // with Fill off nothing hides, so no outlines (this line art runs on every draw then); the pieces are unpacked at
    // the first read: when nothing hides, Hidden Lines' prepare reads no lines
    lineArt(p, _ctx, _inputs, data) {
        let lines: ShapeLines['lines'] | undefined
        const fills = p.fill ? unpackLines(data.rows).map((r) => [r.points]) : undefined
        const points = pointsOf(data.rows)
        const leftOut = data.rows.ends.length * (Math.max(2, Math.round(p.detail)) + 1) - points
        return {
            count: data.rows.ends.length,
            get lines() {
                return (lines ??= unpackLines(data.pieces).map((l, i) => ({
                    part: data.pieceRow[i],
                    points: l.points,
                })))
            },
            hides: p.fill,
            below: p.fill,
            fills,
            prepared: true,
            // the pieces are about the same part of the rows in a draft
            leftOut: { lines: (leftOut * pointsOf(data.pieces)) / points, fills: leftOut },
        }
    },

    // paints the prepared rows, so a draft's color frame is coarse too and no noise runs here
    paints(_p, ctx, _inputs, data) {
        const rows = unpackLines(data.rows)
        const pieces = unpackLines(data.pieces)
        const last = Math.max(1, rows.length - 1)
        let k = 0
        return {
            strokeUnit: ctx.frame.w / 100,
            shapes: rows.map(({ points }, i) => {
                const mine: number[][] = []
                for (; k < pieces.length && data.pieceRow[k] === i; k++) mine.push(pieces[k].points)
                return {
                    t: i / last,
                    paint(target, fill, stroke) {
                        if (fill.fillOpacity > 0) target.path([areaBelow(points, ctx.frame)], true, fill)
                        if (stroke.strokeOpacity > 0 && stroke.strokeWidth > 0 && mine.length > 0) {
                            target.path(mine, false, stroke)
                        }
                    },
                }
            }),
        }
    },
})

/** Paints the rows in one fill colour and a stroke ramp of two colours, from the first row to the last. */
export const displaceColoursNode = defineNode({
    type: 'displace-colours',
    name: 'Displace Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    // Stroke Alpha tints Stroke Start, so both are here
    params: {
        fillColor: displaceSheet.fillColor,
        strokeStart: displaceSheet.strokeStart,
        strokeEnd: displaceSheet.strokeEnd,
        strokeAlpha: displaceSheet.strokeAlpha,
        strokeWidth: displaceSheet.strokeWidth,
        colorSpace: displaceSheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const strokeRamp = colorRamp([p.strokeStart, p.strokeEnd], p.colorSpace)
        // a ramp of one colour gives the colour as lower-case 6-digit hex
        const fill = colorRamp([p.fillColor], p.colorSpace)(0)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        for (const s of v.shapes) {
            s.paint(
                target,
                { fill, fillOpacity: 1 },
                { stroke: strokeRamp(s.t), strokeOpacity: p.strokeAlpha, strokeWidth }
            )
        }
    },
})

import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import { penListParam } from '../border'
import type { ParamValue, ParamValues } from '../define'
import { coarser } from '../draft'
import { FULL_TOLERANCE, sheetSize, toleranceFor, type Field, type Places, type Spend } from '../graph/field'
import { defineNode, type ShapeLines } from '../graph/types'
import { packLines, pointsOf, unpackLines, type PackedLines } from '../occlude'
import { shapeGeometry } from '../nodes/ramp-colours'
import { areaBelow } from '../rows'

const rows = 'Rows'
const wave = 'Wave'
const harmonic = 'Harmonic'
const morph = 'Morph'
const noise = 'Noise'
const envelope = 'Envelope'
const stroke = 'Stroke'
const fill = 'Fill'
const background = 'Background'

const SHAPES = [
    { value: 'sine', label: 'Sine', glyph: 'sine' },
    { value: 'triangle', label: 'Triangle', glyph: 'triangle' },
    { value: 'square', label: 'Square', glyph: 'square' },
    { value: 'saw', label: 'Saw', glyph: 'saw' },
    { value: 'hills', label: 'Hills', glyph: 'hills' },
] as const

/** The params of the Waves tool, in panel order: the template takes their order, defaults, resets and hints. */
export const wavesSheet = {
    rows: {
        kind: 'number',
        visual: 'count',
        label: 'Rows',
        hint: 'How many rows of waves cross the sheet.',
        section: rows,
        min: 1,
        max: 400,
        default: 60,
        step: 1,
        reset: 60,
    },
    detail: {
        kind: 'number',
        visual: 'detail',
        label: 'Detail',
        hint: 'How many points make each row. More points give smoother lines.',
        section: rows,
        min: 20,
        max: 2000,
        default: 400,
        step: 1,
        reset: 400,
    },
    marginX: {
        kind: 'number',
        visual: 'margin',
        label: 'x - Margin',
        hint: 'The empty space left and right of the waves.',
        section: rows,
        min: 0,
        max: 0.4,
        default: 0.08,
        step: 0.001,
    },
    marginY: {
        kind: 'number',
        visual: 'margin',
        label: 'y - Margin',
        hint: 'The empty space above and below the waves.',
        section: rows,
        min: 0,
        max: 0.4,
        default: 0.1,
        step: 0.001,
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        hint: 'Hides the parts of the rows that sit behind the rows in front.',
        section: rows,
        only: 'lineArt',
        default: true,
    },
    connect: {
        kind: 'toggle',
        label: 'Connect Rows',
        hint: 'Joins all rows into one line, so the pen does not lift.',
        section: rows,
        only: 'lineArt',
        default: false,
        visibleWhen: (p: Record<string, ParamValue>) => p.fill === false,
    },

    shape: {
        kind: 'select',
        label: 'Shape',
        hint: 'The form of each wave: smooth, pointed, square and more.',
        section: wave,
        options: SHAPES,
        default: 'sine',
    },
    amplitude: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Amplitude',
        hint: 'How high the waves rise, compared to the space between rows.',
        section: wave,
        min: 0,
        max: 20,
        default: 3,
        step: 0.01,
        reset: 1,
    },
    frequency: {
        kind: 'number',
        visual: 'frequency',
        label: 'Frequency',
        hint: 'How many waves fit across each row.',
        section: wave,
        min: 0,
        max: 40,
        default: 3,
        step: 0.01,
        reset: 3,
    },
    phase: {
        kind: 'number',
        label: 'Phase',
        hint: 'Moves the waves sideways along the rows.',
        unit: '°',
        control: 'dial',
        section: wave,
        min: 0,
        max: 360,
        default: 0,
        step: 1,
        reset: 0,
    },

    harmonicAmp: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Harmonic Amp',
        hint: 'How strong a second, smaller wave on top of the main wave is.',
        section: harmonic,
        min: 0,
        max: 1,
        default: 0.25,
        step: 0.001,
        reset: 0,
    },
    harmonicRatio: {
        kind: 'number',
        visual: 'frequency',
        label: 'Harmonic Ratio',
        hint: 'How many times faster the second wave repeats than the main wave.',
        section: harmonic,
        min: 0.1,
        max: 12,
        default: 2.5,
        step: 0.01,
        reset: 2,
    },
    harmonicPhaseStep: {
        kind: 'number',
        label: 'Harmonic Drift',
        hint: 'How much the second wave moves sideways from one row to the next.',
        unit: '°',
        control: 'dial',
        section: harmonic,
        min: -45,
        max: 45,
        default: -6,
        step: 0.1,
        reset: 0,
    },

    phaseStep: {
        kind: 'number',
        label: 'Phase Drift',
        hint: 'How much the waves move sideways from one row to the next.',
        unit: '°',
        control: 'dial',
        section: morph,
        min: -45,
        max: 45,
        default: 6,
        step: 0.1,
        reset: 0,
    },
    freqMorph: {
        kind: 'number',
        visual: 'frequency',
        label: 'Frequency Morph',
        hint: 'Adds more or fewer waves to the rows toward the bottom.',
        section: morph,
        min: -1,
        max: 3,
        default: 0.3,
        step: 0.001,
        reset: 0,
    },
    ampMorph: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Amplitude Morph',
        hint: 'Makes the waves taller or flatter toward the bottom.',
        section: morph,
        min: -1,
        max: 3,
        default: 0,
        step: 0.001,
        reset: 0,
    },
    swell: {
        kind: 'number',
        label: 'Swell',
        hint: 'Makes the middle rows taller than the top and bottom rows.',
        section: morph,
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.001,
        reset: 0,
    },
    tilt: {
        kind: 'number',
        visual: 'skew',
        label: 'Tilt',
        hint: 'Slopes all rows up or down from left to right.',
        section: morph,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
    },
    fan: {
        kind: 'number',
        label: 'Fan',
        hint: 'Slopes the top and bottom rows in opposite directions, like a fan.',
        section: morph,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
    },

    noiseAmp: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Noise Amp',
        hint: 'How much random wobble the rows get.',
        section: noise,
        min: 0,
        max: 10,
        default: 1.5,
        step: 0.01,
        reset: 0,
    },
    noiseScale: {
        kind: 'number',
        visual: 'noise',
        label: 'Noise Scale',
        hint: 'How busy the wobble is. Higher values give tighter bumps.',
        section: noise,
        min: 0.1,
        max: 20,
        default: 3,
        step: 0.01,
        reset: 3,
    },
    noiseMorph: {
        kind: 'number',
        visual: 'noise',
        label: 'Noise Morph',
        hint: 'How much the wobble changes from one row to the next.',
        section: noise,
        min: 0,
        max: 0.5,
        default: 0.08,
        step: 0.001,
        reset: 0.04,
    },
    seed: { kind: 'seed', label: 'Seed', hint: 'Picks a different random wobble.', section: noise, default: 0.4242 },

    taper: {
        kind: 'number',
        visual: 'taper',
        label: 'Edge Taper',
        hint: 'Flattens the waves toward the left and right ends.',
        section: envelope,
        min: 0,
        max: 1,
        default: 0.3,
        step: 0.001,
        reset: 0,
    },
    focus: {
        kind: 'number',
        label: 'Focus',
        hint: 'Keeps the waves tall only near one spot across the sheet.',
        section: envelope,
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.001,
        reset: 0,
    },
    focusCenter: {
        kind: 'number',
        label: 'Focus Center',
        hint: 'Where across the sheet the tall waves sit.',
        section: envelope,
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.001,
        reset: 0.5,
        visibleWhen: (p: Record<string, ParamValue>) => (p.focus as number) > 0,
    },

    strokeStart: {
        kind: 'color',
        label: 'Stroke Start',
        hint: 'The line color of the top row.',
        section: stroke,
        only: 'color',
        default: '#f5f0e6',
    },
    strokeMid: {
        kind: 'color',
        label: 'Stroke Mid',
        hint: 'The line color of the middle row.',
        section: stroke,
        only: 'color',
        default: '#ffb000',
    },
    strokeEnd: {
        kind: 'color',
        label: 'Stroke End',
        hint: 'The line color of the bottom row.',
        section: stroke,
        only: 'color',
        default: '#ff2e63',
    },
    strokeAlpha: {
        kind: 'number',
        label: 'Stroke Alpha',
        hint: 'How see-through the lines are.',
        tint: ['strokeEnd'],
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 1,
        step: 0.01,
    },
    strokeWidth: {
        kind: 'number',
        visual: 'stroke',
        label: 'Stroke Width',
        hint: 'How thick the lines look in the preview.',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.25,
        step: 0.001,
    },

    fillStart: {
        kind: 'color',
        label: 'Fill Start',
        hint: 'The fill color below the top row.',
        section: fill,
        only: 'color',
        default: '#0d0221',
    },
    fillEnd: {
        kind: 'color',
        label: 'Fill End',
        hint: 'The fill color below the bottom row.',
        section: fill,
        only: 'color',
        default: '#241734',
    },
    fillAlpha: {
        kind: 'number',
        label: 'Fill Alpha',
        hint: 'How see-through the fill below each row is.',
        tint: ['fillEnd'],
        section: fill,
        only: 'color',
        min: 0,
        max: 1,
        default: 1,
        step: 0.01,
    },

    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        hint: 'The direction of the background color gradient.',
        unit: '°',
        control: 'dial',
        tint: ['bgStart', 'bgEnd'],
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 90,
        step: 1,
    },
    bgStart: {
        kind: 'color',
        label: 'Bg Start',
        hint: 'The first color of the background gradient.',
        section: background,
        only: 'color',
        default: '#0d0221',
    },
    bgEnd: {
        kind: 'color',
        label: 'Bg End',
        hint: 'The last color of the background gradient.',
        section: background,
        only: 'color',
        default: '#0d0221',
    },

    ...colorParams('oklch'),
    pens: penListParam('The pens, spread evenly from the first row to the last.'),
} as const

/** The params of the rows: the row keys of the sheet but Connect Rows and those of Row Noise, with the same specs. */
const rowParams = {
    rows: wavesSheet.rows,
    detail: wavesSheet.detail,
    marginX: wavesSheet.marginX,
    marginY: wavesSheet.marginY,
    fill: wavesSheet.fill,
    shape: wavesSheet.shape,
    amplitude: wavesSheet.amplitude,
    frequency: wavesSheet.frequency,
    phase: wavesSheet.phase,
    harmonicAmp: wavesSheet.harmonicAmp,
    harmonicRatio: wavesSheet.harmonicRatio,
    harmonicPhaseStep: wavesSheet.harmonicPhaseStep,
    phaseStep: wavesSheet.phaseStep,
    freqMorph: wavesSheet.freqMorph,
    ampMorph: wavesSheet.ampMorph,
    swell: wavesSheet.swell,
    tilt: wavesSheet.tilt,
    fan: wavesSheet.fan,
    noiseAmp: wavesSheet.noiseAmp,
    taper: wavesSheet.taper,
    focus: wavesSheet.focus,
    focusCenter: wavesSheet.focusCenter,
}

type P = ParamValues<typeof rowParams>

interface Data {
    /** The wave rows (points of `waveRows`), top to bottom, and the `t` of each. */
    rows: PackedLines
    t: Float64Array
}

/** Params that change the wave rows. */
const GEOMETRY = [
    'rows',
    'detail',
    'marginX',
    'marginY',
    'shape',
    'amplitude',
    'frequency',
    'phase',
    'harmonicAmp',
    'harmonicRatio',
    'harmonicPhaseStep',
    'phaseStep',
    'freqMorph',
    'ampMorph',
    'swell',
    'tilt',
    'fan',
    'noiseAmp',
    'taper',
    'focus',
    'focusCenter',
] as const satisfies readonly (keyof P)[]

/** A draft samples each row at a quarter of the points, but keeps one point per this many mm (never more than Detail). */
const DRAFT_SAMPLE_MM = 0.5

/**
 * Where these points are fewer than this for each wave, a draft takes every f-th point of the full row and the last one:
 * fewer would cut off the tops of fast waves. This is so with Fill off too, as a draft must stay close to the full
 * result (rule 2 of `draft.ts`). A line through some of the full points is never longer than the full row, so Hidden
 * Lines does not refuse a draft of an allowed drawing. The even points of slow waves can count up to 1.5 % too much.
 */
const DRAFT_WAVE_SAMPLES = 16

/** The farthest that a pattern moves a point (mm): a very large value stays finite. */
const MAX_MOVE = 1e6

const TAU = Math.PI * 2
const frac = (x: number) => x - Math.floor(x)
const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/** One period per unit of `x`, range -1..1; at x = 0 every shape is 0 and rising, except hills (a trough). */
function waveform(shape: string, x: number): number {
    switch (shape) {
        case 'triangle':
            return 1 - 4 * Math.abs(frac(x + 0.25) - 0.5)
        case 'square':
            // a soft square: steep but never vertical, so it plots cleanly
            return Math.tanh(4 * Math.sin(TAU * x)) / Math.tanh(4)
        case 'saw':
            return 2 * frac(x + 0.5) - 1
        case 'hills':
            return 2 * Math.abs(Math.sin(Math.PI * x)) - 1
        default:
            return Math.sin(TAU * x)
    }
}

/** Amplitude factor across the row at `u` (0..1): edge taper times a bump around the focus center. */
function envelopeAt(p: P, u: number): number {
    let e = 1
    if (p.taper > 0) e *= smoothstep(Math.min(u, 1 - u) / (p.taper / 2))
    if (p.focus > 0) {
        const d = (u - p.focusCenter) / (0.05 + 0.5 * (1 - p.focus))
        e *= 1 - p.focus + p.focus * Math.exp(-d * d)
    }
    return e
}

export interface WaveRow {
    /** Row position, 0 at the top row and 1 at the bottom row. */
    t: number
    points: number[]
}

/** The wave rows, top (back) to bottom (front); y grows down the page. `pattern` moves the points up and down. */
export function waveRows(p: P, frame: Size, pattern: Field, spend: Spend): WaveRow[] {
    const left = p.marginX * frame.w
    const right = frame.w - left
    const top = p.marginY * frame.h
    const bottom = frame.h - top
    const width = right - left
    const n = p.rows
    // amplitudes are in row spacings, so overlap does not depend on the row count
    const spacing = n > 1 ? (bottom - top) / (n - 1) : (bottom - top) / 10
    const waves =
        p.amplitude > 0
            ? p.frequency * Math.max(1, 1 + p.freqMorph) * (p.harmonicAmp > 0 ? Math.max(1, p.harmonicRatio) : 1)
            : 0
    const even = coarser(p.detail, 0.25, Math.min(p.detail, Math.ceil(width / DRAFT_SAMPLE_MM)))
    const fast = waves * DRAFT_WAVE_SAMPLES > even
    // 1 in a full result: every point
    const f = fast ? Math.max(1, Math.floor(p.detail / (waves * DRAFT_WAVE_SAMPLES))) : 1
    const samples = fast ? Math.ceil(p.detail / f) : even
    /** Where point `k` is across the row, 0 to 1. */
    const across = (k: number) => (fast ? Math.min(k * f, p.detail) / p.detail : k / samples)

    // the envelope does not depend on the row
    const env = Float64Array.from({ length: samples + 1 }, (_, k) => envelopeAt(p, across(k)))

    // one unit of the pattern moves a point by `reach` mm; at 0 the pattern is not read
    const reach = p.noiseAmp * spacing
    const values = new Float64Array(samples + 1)
    const at: Places = {
        x: Float64Array.from(values, (_, k) => across(k)),
        y: new Float64Array(samples + 1),
        z: new Float64Array(samples + 1),
        rows: n,
        ...sheetSize(frame),
        frame,
    }
    const tolerance = reach > 0 ? toleranceFor(reach) : 0
    // the work of the full result, in a draft too: the same graph is always refused or never
    if (reach > 0) spend(pattern.cost(FULL_TOLERANCE), n * (p.detail + 1))

    const out: WaveRow[] = []
    for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) : 0
        const base = n > 1 ? top + i * spacing : (top + bottom) / 2
        const freq = p.frequency * Math.max(0, 1 + p.freqMorph * t)
        const amp =
            p.amplitude * spacing * Math.max(0, 1 + p.ampMorph * t) * (1 - p.swell + p.swell * Math.sin(Math.PI * t))
        const phase = (p.phase + p.phaseStep * i) / 360
        const phase2 = (p.harmonicPhaseStep * i) / 360
        const slope = p.tilt + p.fan * (2 * t - 1)
        if (reach > 0) {
            at.y.fill(i / n)
            pattern.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance }, values)
        }

        const points = new Array<number>((samples + 1) * 2)
        for (let k = 0; k <= samples; k++) {
            const u = across(k)
            let v = waveform(p.shape, freq * u + phase)
            if (p.harmonicAmp > 0) v += p.harmonicAmp * waveform(p.shape, freq * p.harmonicRatio * u + phase2)
            let d = amp * v
            if (reach > 0 && Number.isFinite(values[k])) {
                d += Math.max(-MAX_MOVE, Math.min(MAX_MOVE, reach * values[k]))
            }
            points[2 * k] = left + u * width
            points[2 * k + 1] = base + slope * (u - 0.5) * width - d * env[k]
        }
        out.push({ t, points })
    }
    return out
}

/** The wave rows as shapes, top (back) to bottom (front); with Fill on, each row hides the area below it. */
export const waveLinesNode = defineNode({
    type: 'wave-lines',
    name: 'Wave Lines',
    category: 'source',
    inputs: [{ key: 'pattern', label: 'Pattern', type: 'field' }],
    output: 'shapes',
    params: rowParams,
    // A larger phase moves the waves left: dragging right lowers it by one turn per wave length.
    canvas: (p, frame) => {
        const width = frame.w * (1 - 2 * p.marginX)
        return p.frequency > 0 && width > 0
            ? [
                  {
                      kind: 'drag',
                      label: 'Slide the waves',
                      x: { key: 'phase', per: (-360 * p.frequency) / width, wrap: true },
                  },
              ]
            : []
    },
    // Many rows with a pattern take a moment, so they run off the main thread.
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare(p, { frame }, { pattern }, { spend }): Data {
        const rows = waveRows(p, frame, pattern, spend)
        return { rows: packLines(rows.map((r) => r.points)), t: Float64Array.from(rows, (r) => r.t) }
    },

    // the rows are unpacked at the first read: when nothing hides, Hidden Lines' prepare reads no lines
    lineArt(p, _ctx, _inputs, data) {
        let lines: ShapeLines['lines'] | undefined
        const leftOut = data.rows.ends.length * (p.detail + 1) - pointsOf(data.rows)
        return {
            count: data.rows.ends.length,
            get lines() {
                return (lines ??= unpackLines(data.rows).map(({ points }, part) => ({ part, points })))
            },
            hides: p.fill,
            below: p.fill,
            prepared: true,
            leftOut: { lines: leftOut, fills: leftOut },
        }
    },

    // paints the prepared rows, so a draft's color frame is coarse too and no noise runs here
    paints: (_p, ctx, _inputs, data) => ({
        strokeUnit: ctx.frame.w / 100,
        shapes: unpackLines(data.rows).map(({ points }, i) => ({
            t: data.t[i],
            paint(target, fill, stroke) {
                if (fill.fillOpacity > 0) target.path([areaBelow(points, ctx.frame)], true, fill)
                if (stroke.strokeOpacity > 0 && stroke.strokeWidth > 0) target.path([points], false, stroke)
            },
        })),
    }),
})

/** Paints the rows in a stroke ramp of three colours and a fill ramp of two, from the first row to the last. */
export const waveColoursNode = defineNode({
    type: 'wave-colours',
    name: 'Wave Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        strokeStart: wavesSheet.strokeStart,
        strokeMid: wavesSheet.strokeMid,
        strokeEnd: wavesSheet.strokeEnd,
        strokeAlpha: wavesSheet.strokeAlpha,
        strokeWidth: wavesSheet.strokeWidth,
        fillStart: wavesSheet.fillStart,
        fillEnd: wavesSheet.fillEnd,
        fillAlpha: wavesSheet.fillAlpha,
        colorSpace: wavesSheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd], p.colorSpace)
        const fillRamp = colorRamp([p.fillStart, p.fillEnd], p.colorSpace)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        for (const s of v.shapes) {
            s.paint(
                target,
                { fill: fillRamp(s.t), fillOpacity: p.fillAlpha },
                { stroke: strokeRamp(s.t), strokeOpacity: p.strokeAlpha, strokeWidth },
                fillRamp
            )
        }
    },
})

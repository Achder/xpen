import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import { penListParam } from '../border'
import type { ParamValue, ParamValues } from '../define'
import { coarser } from '../draft'
import { defineNode, type ShapeLines } from '../graph/types'
import { shapeGeometry } from '../nodes/ramp-colours'
import { packLines, unpackLines, type PackedLines } from '../occlude'

const shaping = 'Shape'
const stacking = 'Stack'
const waving = 'Waves'
const fillSection = 'Fill'
const stroke = 'Stroke'
const background = 'Background'

const SHAPES = [
    { value: 'ellipse', label: 'Ellipse', glyph: 'ellipse' },
    { value: 'polygon', label: 'Polygon', glyph: 'polygon' },
    { value: 'star', label: 'Star', glyph: 'star' },
    { value: 'squircle', label: 'Squircle', glyph: 'squircle' },
    { value: 'heart', label: 'Heart', glyph: 'heart' },
] as const

const WAVEFORMS = [
    { value: 'sine', label: 'Sine', glyph: 'sine' },
    { value: 'zigzag', label: 'Zigzag', glyph: 'zigzag' },
    { value: 'scallop', label: 'Scallop', glyph: 'scallop' },
] as const

const hasCorners = (p: Record<string, ParamValue>) => p.shape === 'polygon' || p.shape === 'star'
const isEllipse = (p: Record<string, ParamValue>) => p.shape === 'ellipse'
const bulges = (p: Record<string, ParamValue>) => (p.bulge as number) !== 0
const bends = (p: Record<string, ParamValue>) => (p.bend as number) !== 0
const lobed = (p: Record<string, ParamValue>) => (p.amplitude as number) > 0

/** The params of the Twist tool, in panel order: the template takes their order, defaults, resets and hints. */
export const twistSheet = {
    shape: {
        kind: 'select',
        label: 'Shape',
        section: shaping,
        options: SHAPES,
        default: 'polygon',
        hint: 'The outline every layer of the stack uses.',
    },
    sides: {
        kind: 'number',
        label: 'Sides',
        section: shaping,
        min: 3,
        max: 12,
        default: 4,
        step: 1,
        reset: 4,
        visibleWhen: hasCorners,
        hint: 'How many corners the polygon or star has.',
        visual: 'polygon',
    },
    innerRadius: {
        kind: 'number',
        label: 'Star Depth',
        section: shaping,
        min: 0.1,
        max: 0.95,
        default: 0.5,
        step: 0.01,
        reset: 0.5,
        visibleWhen: (p: Record<string, ParamValue>) => p.shape === 'star',
        hint: 'How far the star points cut in toward the center.',
    },
    ellipseWidth: {
        kind: 'number',
        label: 'Ellipse Width',
        section: shaping,
        min: 0.05,
        max: 1,
        default: 1,
        step: 0.001,
        reset: 1,
        visibleWhen: isEllipse,
        hint: 'How wide the ellipse is.',
        visual: 'stretch',
    },
    ellipseHeight: {
        kind: 'number',
        label: 'Ellipse Height',
        section: shaping,
        min: 0.05,
        max: 1,
        default: 0.4,
        step: 0.001,
        reset: 0.4,
        visibleWhen: isEllipse,
        hint: 'How tall the ellipse is.',
    },
    squareness: {
        kind: 'number',
        label: 'Squareness',
        section: shaping,
        min: 2,
        max: 20,
        default: 4,
        step: 0.1,
        reset: 4,
        visibleWhen: (p: Record<string, ParamValue>) => p.shape === 'squircle',
        hint: 'How square the squircle is: low is round, high is boxy.',
        visual: 'sharpness',
    },
    size: {
        kind: 'number',
        label: 'Size',
        section: shaping,
        min: 0.02,
        max: 0.6,
        default: 0.3,
        step: 0.001,
        hint: 'How big each shape is, compared to the frame.',
        visual: 'size',
    },

    count: {
        kind: 'number',
        label: 'Shapes',
        section: stacking,
        min: 2,
        max: 1500,
        default: 400,
        step: 1,
        hint: 'How many shapes stack up.',
        visual: 'count',
    },
    height: {
        kind: 'number',
        label: 'Height',
        section: stacking,
        min: 0,
        max: 3,
        default: 0.6,
        step: 0.001,
        hint: 'How tall the stack is, compared to the frame height.',
    },
    tilt: {
        kind: 'number',
        label: 'Tilt',
        section: stacking,
        min: -1,
        max: 1,
        default: 0.3,
        step: 0.001,
        reset: 0.3,
        hint: 'How much you look down on the shapes; below zero you look up.',
    },
    twist: {
        kind: 'number',
        label: 'Twist',
        section: stacking,
        min: -1440,
        max: 1440,
        default: 240,
        step: 1,
        reset: 0,
        hint: 'How far the shapes turn from the bottom to the top of the stack.',
        control: 'dial',
        unit: '°',
    },
    taper: {
        kind: 'number',
        label: 'Taper',
        section: stacking,
        min: -1,
        max: 0.95,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'Makes the shapes smaller toward the top, or larger when below zero.',
        visual: 'taper',
    },
    rotation: {
        kind: 'number',
        label: 'Rotation',
        section: stacking,
        min: -180,
        max: 180,
        default: 0,
        step: 1,
        reset: 0,
        hint: 'Turns the whole stack on the sheet.',
        control: 'dial',
        unit: '°',
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: stacking,
        only: 'lineArt',
        default: true,
        hint: 'Upper shapes hide the lines of the shapes behind them.',
    },

    bulge: {
        kind: 'number',
        label: 'Bulge',
        section: waving,
        min: -0.9,
        max: 0.9,
        default: 0.2,
        step: 0.001,
        reset: 0,
        hint: 'How much the shape size swells and shrinks up the stack.',
        visual: 'amplitude',
    },
    bulgeWaves: {
        kind: 'number',
        label: 'Bulge Waves',
        section: waving,
        min: 0.25,
        max: 12,
        default: 1,
        step: 0.05,
        reset: 1,
        visibleWhen: bulges,
        hint: 'How many swells go up the stack.',
        visual: 'frequency',
    },
    bulgePhase: {
        kind: 'number',
        label: 'Bulge Phase',
        section: waving,
        min: -180,
        max: 180,
        default: 0,
        step: 1,
        reset: 0,
        visibleWhen: bulges,
        hint: 'Moves the swells up or down the stack.',
        control: 'dial',
        unit: '°',
    },
    bend: {
        kind: 'number',
        label: 'Bend',
        section: waving,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'How far the stack swings from side to side.',
        visual: 'bend',
    },
    bendWaves: {
        kind: 'number',
        label: 'Bend Waves',
        section: waving,
        min: 0.25,
        max: 12,
        default: 1,
        step: 0.05,
        reset: 1,
        visibleWhen: bends,
        hint: 'How many side-to-side swings go up the stack.',
        visual: 'frequency',
    },
    bendPhase: {
        kind: 'number',
        label: 'Bend Phase',
        section: waving,
        min: -180,
        max: 180,
        default: 0,
        step: 1,
        reset: 0,
        visibleWhen: bends,
        hint: 'Moves the swings up or down the stack.',
        control: 'dial',
        unit: '°',
    },
    amplitude: {
        kind: 'number',
        label: 'Outline Wave',
        section: waving,
        min: 0,
        max: 0.4,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'How deep the wavy edge on each shape outline is.',
        visual: 'amplitude',
    },
    lobes: {
        kind: 'number',
        label: 'Lobes',
        section: waving,
        min: 1,
        max: 48,
        default: 8,
        step: 1,
        reset: 8,
        visibleWhen: lobed,
        hint: 'How many waves go around each shape outline.',
        visual: 'frequency',
    },
    waveform: {
        kind: 'select',
        label: 'Waveform',
        section: waving,
        options: WAVEFORMS,
        default: 'sine',
        visibleWhen: lobed,
        hint: 'The form of the outline waves: smooth, sharp or scalloped.',
    },
    lobeShift: {
        kind: 'number',
        label: 'Lobe Shift',
        section: waving,
        min: -1440,
        max: 1440,
        default: 0,
        step: 1,
        reset: 0,
        visibleWhen: lobed,
        hint: 'Turns the outline waves more and more up the stack.',
        control: 'dial',
        unit: '°',
    },

    fillStart: {
        kind: 'color',
        label: 'Fill Start',
        section: fillSection,
        only: 'color',
        default: '#101010',
        hint: 'Fill color of the bottom shapes.',
    },
    fillMid: {
        kind: 'color',
        label: 'Fill Mid',
        section: fillSection,
        only: 'color',
        default: '#8a8a8a',
        hint: 'Fill color of the middle shapes.',
    },
    fillEnd: {
        kind: 'color',
        label: 'Fill End',
        section: fillSection,
        only: 'color',
        default: '#f4f1ea',
        hint: 'Fill color of the top shapes.',
    },
    fillAlpha: {
        kind: 'number',
        label: 'Fill Alpha',
        section: fillSection,
        only: 'color',
        min: 0,
        max: 1,
        default: 1,
        step: 0.01,
        hint: 'How solid the shape fills are.',
        tint: ['fillEnd'],
    },
    strokeStart: {
        kind: 'color',
        label: 'Stroke Start',
        section: stroke,
        only: 'color',
        default: '#000000',
        hint: 'Outline color of the bottom shapes.',
    },
    strokeEnd: {
        kind: 'color',
        label: 'Stroke End',
        section: stroke,
        only: 'color',
        default: '#3a3a3a',
        hint: 'Outline color of the top shapes.',
    },
    strokeAlpha: {
        kind: 'number',
        label: 'Stroke Alpha',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 1,
        step: 0.01,
        hint: 'How solid the shape outlines are.',
        tint: ['strokeEnd'],
    },
    strokeWidth: {
        kind: 'number',
        label: 'Stroke Width',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.08,
        step: 0.001,
        hint: 'How thick the shape outlines are.',
        visual: 'stroke',
    },
    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 90,
        step: 1,
        hint: 'Direction of the background gradient.',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
    },
    bgStart: {
        kind: 'color',
        label: 'Bg Start',
        section: background,
        only: 'color',
        default: '#fbfaf7',
        hint: 'Color where the background gradient starts.',
    },
    bgEnd: {
        kind: 'color',
        label: 'Bg End',
        section: background,
        only: 'color',
        default: '#e8e4dc',
        hint: 'Color where the background gradient ends.',
    },

    ...colorParams('oklch'),
    pens: penListParam('The pens, spread evenly up the stack of layers.'),
} as const

/** The params of the stack: the shape, stack and wave keys of the sheet, with the same specs. */
const stackParams = {
    shape: twistSheet.shape,
    sides: twistSheet.sides,
    innerRadius: twistSheet.innerRadius,
    ellipseWidth: twistSheet.ellipseWidth,
    ellipseHeight: twistSheet.ellipseHeight,
    squareness: twistSheet.squareness,
    size: twistSheet.size,
    count: twistSheet.count,
    height: twistSheet.height,
    tilt: twistSheet.tilt,
    twist: twistSheet.twist,
    taper: twistSheet.taper,
    rotation: twistSheet.rotation,
    fill: twistSheet.fill,
    bulge: twistSheet.bulge,
    bulgeWaves: twistSheet.bulgeWaves,
    bulgePhase: twistSheet.bulgePhase,
    bend: twistSheet.bend,
    bendWaves: twistSheet.bendWaves,
    bendPhase: twistSheet.bendPhase,
    amplitude: twistSheet.amplitude,
    lobes: twistSheet.lobes,
    waveform: twistSheet.waveform,
    lobeShift: twistSheet.lobeShift,
}

type P = ParamValues<typeof stackParams>

/** The shape outlines in paint order (back to front) with their position 0..1 up the stack. */
interface Data {
    outlines: PackedLines
    t: Float64Array
}

/** Params that change the outlines. */
const GEOMETRY = [
    'shape',
    'sides',
    'innerRadius',
    'ellipseWidth',
    'ellipseHeight',
    'squareness',
    'size',
    'count',
    'height',
    'tilt',
    'twist',
    'taper',
    'rotation',
    'bulge',
    'bulgeWaves',
    'bulgePhase',
    'bend',
    'bendWaves',
    'bendPhase',
    'amplitude',
    'lobes',
    'waveform',
    'lobeShift',
] as const satisfies readonly (keyof P)[]

const TAU = Math.PI * 2
const DEG = Math.PI / 180
/** Points around a round outline. */
const ROUND = 180
/** Points per outline wave lobe at least. */
const PER_LOBE = 16

/** The waveform at angle x, from −1 to 1, with period 2π. */
function wave(shape: string, x: number): number {
    if (shape === 'zigzag') return (2 / Math.PI) * Math.asin(Math.sin(x))
    if (shape === 'scallop') return 2 * Math.abs(Math.sin(x / 2)) - 1
    return Math.sin(x)
}

/**
 * The base shape as an open ring of points (about radius 1, y up, the closing point not repeated) with the outline
 * position u (0..1) of each point. A plain polygon or star is only its corners; with an outline wave its edges are
 * sampled evenly, corners included.
 */
export function baseShape(p: P): { points: number[]; u: number[] } {
    const lobes = p.amplitude > 0 ? Math.round(p.lobes) : 0
    const points: number[] = []
    const u: number[] = []
    if (hasCorners(p)) {
        const n = Math.round(p.sides)
        const star = p.shape === 'star'
        const m = star ? 2 * n : n
        const per = lobes > 0 ? Math.ceil(coarser(Math.max(ROUND, lobes * PER_LOBE), 0.4, 48) / m) : 1
        for (let e = 0; e < m; e++) {
            const a0 = Math.PI / 2 + (TAU * e) / m
            const a1 = Math.PI / 2 + (TAU * (e + 1)) / m
            const r0 = star && e % 2 === 1 ? p.innerRadius : 1
            const r1 = star && (e + 1) % 2 === 1 ? p.innerRadius : 1
            const [x0, y0, x1, y1] = [r0 * Math.cos(a0), r0 * Math.sin(a0), r1 * Math.cos(a1), r1 * Math.sin(a1)]
            for (let k = 0; k < per; k++) {
                const f = k / per
                points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f)
                u.push((e + f) / m)
            }
        }
    } else {
        const total = coarser(Math.max(ROUND, lobes * PER_LOBE), 0.4, 48)
        const e = 2 / p.squareness
        for (let k = 0; k < total; k++) {
            const t = k / total
            const a = TAU * t
            const c = Math.cos(a)
            const s = Math.sin(a)
            if (p.shape === 'squircle') {
                points.push(Math.sign(c) * Math.abs(c) ** e, Math.sign(s) * Math.abs(s) ** e)
            } else if (p.shape === 'heart') {
                // the classic heart curve, tip down, about radius 1 around a point inside it
                const y = 13 * c - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)
                points.push(s ** 3, (y + 2.5) / 14.5)
            } else {
                points.push(c * p.ellipseWidth, s * p.ellipseHeight)
            }
            u.push(t)
        }
    }
    return { points, u }
}

/**
 * The stacked shapes as closed outlines in frame mm, back to front, with their position t (0 bottom, 1 top). Shape t
 * is the base shape turned by `twist`·t, pushed in and out by the outline wave (turned by `lobeShift`·t), scaled by
 * `size`, `taper` and the `bulge` wave, squashed by `tilt` as if seen from above (below when negative), and put on
 * the stack axis: `height` of the frame tall, swung sideways by the `bend` wave and turned by `rotation`. Seen from
 * above, the higher shapes are in front.
 */
export function twistShapes(p: P, frame: Size): { outlines: number[][]; t: number[] } {
    const n = Math.max(2, Math.round(p.count))
    const base = baseShape(p)
    const lobes = Math.round(p.lobes)
    const unit = Math.min(frame.w, frame.h)
    const cr = Math.cos(p.rotation * DEG)
    const sr = Math.sin(p.rotation * DEG)
    const outlines: number[][] = []
    const ts: number[] = []
    for (let i = 0; i < n; i++) {
        const t = i / (n - 1)
        const size =
            p.size *
            unit *
            Math.max(0, 1 - p.taper * t) *
            Math.max(0, 1 + p.bulge * Math.sin(TAU * p.bulgeWaves * t + p.bulgePhase * DEG))
        if (!(size > 1e-6)) continue
        const turn = p.twist * (t - 0.5) * DEG
        const c = Math.cos(turn)
        const s = Math.sin(turn)
        const shift = p.lobeShift * t * DEG
        // the axis point, before `rotation`: up the frame, swung sideways
        const ax = p.bend * (unit / 2) * Math.sin(TAU * p.bendWaves * t + p.bendPhase * DEG)
        const ay = (0.5 - t) * p.height * frame.h
        const line = new Array<number>(base.points.length + 2)
        for (let k = 0; k < base.points.length; k += 2) {
            const r =
                p.amplitude > 0
                    ? size * (1 + p.amplitude * wave(p.waveform, TAU * lobes * base.u[k / 2] + shift))
                    : size
            const bx = base.points[k] * r
            const by = base.points[k + 1] * r
            // turned in its own plane, then the plane tilted away: its depth axis shrinks by `tilt`; y down
            const x = ax + bx * c - by * s
            const y = ay - (bx * s + by * c) * p.tilt
            line[k] = frame.w / 2 + x * cr - y * sr
            line[k + 1] = frame.h / 2 + x * sr + y * cr
        }
        line[base.points.length] = line[0]
        line[base.points.length + 1] = line[1]
        outlines.push(line)
        ts.push(t)
    }
    // seen from below, the lower shapes are in front
    if (p.tilt < 0) {
        outlines.reverse()
        ts.reverse()
    }
    return { outlines, t: ts }
}

/** The stacked shapes, back to front; with Fill on, each hides what is behind it. */
export const twistStackNode = defineNode({
    type: 'twist-stack',
    name: 'Twist Stack',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: stackParams,
    canvas: (_p, frame) => [
        { kind: 'drag', label: 'Tilt the stack', y: { key: 'tilt', per: 2 / frame.h } },
        { kind: 'rotate', label: 'Stack rotation', key: 'rotation', sign: 1 },
    ],
    // Hidden Lines over hundreds of shapes takes a moment, and the tool runs off the main thread only when every heavy
    // node does.
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare(p, { frame }): Data {
        const { outlines, t } = twistShapes(p, frame)
        return { outlines: packLines(outlines), t: Float64Array.from(t) }
    },

    // The outlines hide in paint order, so each is its own shape; the pens and colours go by the layer up the stack,
    // which a negative tilt turned around. Unpacked at the first read: with Fill off Hidden Lines' prepare reads none.
    lineArt(p, _ctx, _inputs, data) {
        const n = data.outlines.ends.length
        const layer = (i: number) => (p.tilt < 0 ? n - 1 - i : i)
        let lines: ShapeLines['lines'] | undefined
        return {
            count: n,
            shapeCount: n,
            get lines() {
                return (lines ??= unpackLines(data.outlines).map(({ points }, i) => ({
                    part: layer(i),
                    shape: i,
                    points,
                })))
            },
            hides: p.fill,
            prepared: true,
        }
    },

    // one path for each outline: its fill and its stroke
    paints: (_p, ctx, _inputs, data) => ({
        strokeUnit: ctx.frame.w / 100,
        shapes: unpackLines(data.outlines).map(({ points }, i) => ({
            t: data.t[i],
            paint: (target, fill, stroke) => target.path([points], true, { ...fill, ...stroke }),
        })),
    }),
})

/** Paints the shapes in a fill ramp of three colours and a stroke ramp of two, from the bottom of the stack to the top. */
export const twistColoursNode = defineNode({
    type: 'twist-colours',
    name: 'Twist Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        fillStart: twistSheet.fillStart,
        fillMid: twistSheet.fillMid,
        fillEnd: twistSheet.fillEnd,
        fillAlpha: twistSheet.fillAlpha,
        strokeStart: twistSheet.strokeStart,
        strokeEnd: twistSheet.strokeEnd,
        strokeAlpha: twistSheet.strokeAlpha,
        strokeWidth: twistSheet.strokeWidth,
        colorSpace: twistSheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd], p.colorSpace)
        const strokeRamp = colorRamp([p.strokeStart, p.strokeEnd], p.colorSpace)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        for (const s of v.shapes) {
            s.paint(
                target,
                { fill: fillRamp(s.t), fillOpacity: p.fillAlpha },
                { stroke: strokeRamp(s.t), strokeOpacity: strokeWidth > 0 ? p.strokeAlpha : 0, strokeWidth },
                fillRamp
            )
        }
    },
})

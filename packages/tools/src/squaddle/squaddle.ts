import type { Geometry } from '@xpen/vector/geometry'
import { colorParams, colorRamp, linearGradient } from '../color/mix'
import { isMulti, penListParam } from '../border'
import { defineTool, type ParamValues } from '../define'
import { occludeGeometry, packParts, unpackParts, type PackedParts } from '../occlude'
import { spreadPens } from '../pens'
import { isDraft } from '../draft'
import { ellipseOutline } from '../ellipse'
import { stump } from '../form'

const shape = 'Shape'
const motion = 'Motion'
const radius = 'Radius'
const fill = 'Fill'
const stroke = 'Stroke'
const background = 'Background'

const params = {
    shapes: {
        kind: 'number',
        label: 'Shapes',
        section: shape,
        min: 2,
        max: 1500,
        default: 541,
        step: 1,
        hint: 'How many rings sit along the path.',
        visual: 'count',
    },
    rotation: {
        kind: 'number',
        label: 'Rotation',
        section: shape,
        min: 0,
        max: 720,
        default: 361,
        step: 1,
        hint: 'How far the rings turn from the middle to each end of the path.',
        control: 'dial',
        unit: '°',
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: shape,
        only: 'lineArt',
        default: true,
        hint: 'Treats each ring as solid: later rings hide the lines behind them.',
    },

    xStride: {
        kind: 'number',
        label: 'x - Stride',
        section: motion,
        min: -1,
        max: 1,
        default: 0.1,
        step: 0.001,
        hint: 'How far each ring steps to the side from the one before.',
        visual: 'offset',
    },
    yStride: {
        kind: 'number',
        label: 'y - Stride',
        section: motion,
        min: -1,
        max: 1,
        default: 0.2,
        step: 0.001,
        hint: 'How far each ring steps up or down from the one before.',
        visual: 'offset',
    },
    xAmplitude: {
        kind: 'number',
        label: 'x - Amplitude',
        section: motion,
        min: -1,
        max: 1,
        default: 0.3,
        step: 0.001,
        hint: 'How far the path waves left and right.',
        visual: 'amplitude',
    },
    yAmplitude: {
        kind: 'number',
        label: 'y - Amplitude',
        section: motion,
        min: -1,
        max: 1,
        default: -0.1,
        step: 0.001,
        hint: 'How far the path waves up and down.',
        visual: 'amplitude',
    },
    xWobbleFreq: {
        kind: 'number',
        label: 'x - Frequency',
        section: motion,
        min: 0.1,
        max: 2,
        default: 0.59,
        step: 0.01,
        hint: 'How many side-to-side waves the path makes.',
        visual: 'frequency',
    },
    yWobbleFreq: {
        kind: 'number',
        label: 'y - Frequency',
        section: motion,
        min: 0.1,
        max: 2,
        default: 0.6,
        step: 0.01,
        hint: 'How many up-and-down waves the path makes.',
        visual: 'frequency',
    },
    xWobblePhase: {
        kind: 'number',
        label: 'x - Phase',
        section: motion,
        min: 0,
        max: Math.PI * 2,
        default: 0,
        step: 0.01,
        hint: 'Shifts where the side-to-side waves start along the path.',
        visual: 'phase',
    },
    yWobblePhase: {
        kind: 'number',
        label: 'y - Phase',
        section: motion,
        min: 0,
        max: Math.PI * 2,
        default: 0,
        step: 0.01,
        hint: 'Shifts where the up-and-down waves start along the path.',
        visual: 'phase',
    },

    radiusX: {
        kind: 'number',
        label: 'Radius X',
        section: radius,
        min: 0,
        max: 1,
        default: 0.2,
        step: 0.001,
        hint: 'How wide the rings are; rings shrink to nothing at both ends.',
        visual: 'size',
    },
    radiusY: {
        kind: 'number',
        label: 'Radius Y',
        section: radius,
        min: 0,
        max: 1,
        default: 0.3,
        step: 0.001,
        hint: 'How tall the rings are; rings shrink to nothing at both ends.',
        visual: 'size',
    },
    radiusWobble: {
        kind: 'number',
        label: 'Radius Wobble',
        section: radius,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        hint: 'How much the ring size swells and shrinks along the path.',
        visual: 'amplitude',
    },
    radiusFreq: {
        kind: 'number',
        label: 'Radius Frequency',
        section: radius,
        min: 1,
        max: 10,
        default: 1,
        step: 0.1,
        hint: 'How many times the ring size swells along the path.',
        visual: 'frequency',
    },

    fillStart: {
        kind: 'color',
        label: 'Fill Start',
        section: fill,
        only: 'color',
        default: '#000000',
        hint: 'The fill color of the first rings.',
    },
    fillMid: {
        kind: 'color',
        label: 'Fill Mid',
        section: fill,
        only: 'color',
        default: '#7300ff',
        hint: 'The fill color of the middle rings.',
    },
    fillEnd: {
        kind: 'color',
        label: 'Fill End',
        section: fill,
        only: 'color',
        default: '#fbff00',
        hint: 'The fill color of the last rings.',
    },
    fillAlpha: {
        kind: 'number',
        label: 'Fill Alpha',
        section: fill,
        only: 'color',
        min: 0,
        max: 1,
        default: 1,
        step: 0.01,
        hint: 'How solid the fill is: 0 is clear, 1 hides what is behind.',
        tint: ['fillEnd'],
    },

    strokeStart: {
        kind: 'color',
        label: 'Stroke Start',
        section: stroke,
        only: 'color',
        default: '#000000',
        hint: 'The outline color of the first rings.',
    },
    strokeMid: {
        kind: 'color',
        label: 'Stroke Mid',
        section: stroke,
        only: 'color',
        default: '#0011ff',
        hint: 'The outline color of the middle rings.',
    },
    strokeEnd: {
        kind: 'color',
        label: 'Stroke End',
        section: stroke,
        only: 'color',
        default: '#ff0000',
        hint: 'The outline color of the last rings.',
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
        hint: 'How solid the outlines are: 0 is clear, 1 is full color.',
        tint: ['strokeEnd'],
    },
    strokeWidth: {
        kind: 'number',
        label: 'Stroke Width',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.1,
        step: 0.001,
        hint: 'How thick the ring outlines are.',
        visual: 'stroke',
    },

    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 360,
        step: 1,
        hint: 'The direction the background gradient runs across the sheet.',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
    },
    bgStart: {
        kind: 'color',
        label: 'Bg Start',
        section: background,
        only: 'color',
        default: '#000000',
        hint: 'The background color where the gradient starts.',
    },
    bgEnd: {
        kind: 'color',
        label: 'Bg End',
        section: background,
        only: 'color',
        default: '#000000',
        hint: 'The background color where the gradient ends.',
    },

    ...colorParams('hwb'),
    pens: penListParam('The pens, spread evenly along the path of rings.'),
} as const

type P = ParamValues<typeof params>

/** The visible lines with Fill on. */
type Data = { lines: PackedParts; count: number } | null

interface Ellipse {
    t: number
    cx: number
    cy: number
    rx: number
    ry: number
    rotation: number
}

// The homepage loop: shapes + 1 ellipses along a wobbling path, tapering to nothing at both ends.
function* ellipses(p: P, size: { w: number; h: number }): Generator<Ellipse> {
    const xStride = p.xStride * (size.w / 100)
    const yStride = p.yStride * (size.w / 100)
    const xAmp = p.xAmplitude * (size.w / 2)
    const yAmp = p.yAmplitude * (size.h / 2)
    const rx0 = p.radiusX * size.w
    const ry0 = p.radiusY * size.w
    const wobble = p.radiusWobble * (size.w / 10)
    const cx = size.w / 2
    const cy = size.h / 2

    for (let i = 0; i <= p.shapes; i++) {
        const t = i / p.shapes
        const nt = (t - 0.5) * 2
        const piNt = nt * Math.PI * 2
        const s = stump(t)
        const rOff = Math.sin(piNt * p.radiusFreq) * wobble

        yield {
            t,
            cx: cx + (i - p.shapes / 2) * xStride + Math.sin(piNt * p.xWobbleFreq + p.xWobblePhase) * xAmp,
            cy: cy + (i - p.shapes / 2) * yStride + Math.sin(piNt * p.yWobbleFreq + p.yWobblePhase) * yAmp,
            rx: (rx0 + rOff) * s,
            ry: (ry0 + rOff) * s,
            rotation: nt * p.rotation,
        }
    }
}

/** A draft flattens the rings with longer chords (mm): fewer points to fill, still smooth on screen. */
const DRAFT_TOLERANCE = 0.15
const DRAFT_MAX_SEGMENT = 3

// One closed ring per drawable ellipse, back to front (the paint order of color mode).
function outlines(p: P, size: { w: number; h: number }, draft = false): number[][] {
    const out: number[][] = []
    for (const e of ellipses(p, size)) {
        const points = draft
            ? ellipseOutline(e.cx, e.cy, e.rx, e.ry, e.rotation, DRAFT_TOLERANCE, DRAFT_MAX_SEGMENT)
            : ellipseOutline(e.cx, e.cy, e.rx, e.ry, e.rotation)
        if (points) out.push(points)
    }
    return out
}

export const squaddleTool = defineTool<typeof params, Data>({
    id: 'squaddle',
    name: 'Squaddle',
    params,
    // Fill removes hidden lines, which takes up to about a second, so it runs off the main thread.
    worker: true,
    prepareDeps: [
        'shapes',
        'rotation',
        'xStride',
        'yStride',
        'xAmplitude',
        'yAmplitude',
        'xWobbleFreq',
        'yWobbleFreq',
        'xWobblePhase',
        'yWobblePhase',
        'radiusX',
        'radiusY',
        'radiusWobble',
        'radiusFreq',
        'fill',
    ],
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        if (!p.fill) return null
        const rings = outlines(p, frame, isDraft())
        // the pen holds the ring index until `lineArt` picks the pens
        const shapes = rings.map((ring, i) => ({ lines: [ring], pen: i }))
        return { lines: packParts(occludeGeometry(shapes, frame)), count: rings.length }
    },

    color(target, p, { frame }) {
        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd], p.colorSpace)
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd], p.colorSpace)
        const strokeWidth = p.strokeWidth * (frame.w / 100)

        target.rect(0, 0, frame.w, frame.h, {
            fill: linearGradient(frame, p.bgAngle, [p.bgStart, p.bgEnd], 10),
        })

        for (const e of ellipses(p, frame)) {
            target.ellipse(e.cx, e.cy, e.rx, e.ry, e.rotation, {
                fill: fillRamp(e.t),
                fillOpacity: p.fillAlpha,
                stroke: strokeRamp(e.t),
                strokeOpacity: p.strokeAlpha,
                strokeWidth,
            })
        }
    },

    lineArt(p, { frame }, data) {
        const rings = data ? null : outlines(p, frame)
        const n = data ? data.count : rings!.length
        const pens = isMulti(p) ? spreadPens(p.pens, n) : new Array<number>(n).fill(1)
        if (data) return unpackParts(data.lines, pens)
        return rings!.map((points, i): Geometry[number] => ({ pen: pens[i], points }))
    },
})

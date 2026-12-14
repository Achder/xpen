import type { Geometry } from '@xpen/vector/geometry'
import { colorParams, colorRamp, linearGradient } from '../color/mix'
import { isMulti, penListParam } from '../border'
import { defineTool, type ParamValues } from '../define'
import { occludeGeometry, packParts, unpackParts, type PackedParts } from '../occlude'
import { spreadPens } from '../pens'
import { ellipseOutline } from '../ellipse'

const shape = 'Shape'
const radius = 'Radius'
const motion = 'Motion'
const fill = 'Fill'
const stroke = 'Stroke'
const background = 'Background'

const params = {
    stride: {
        kind: 'number',
        label: 'Stride',
        section: shape,
        min: 0.05,
        max: 1,
        default: 0.4,
        step: 0.001,
        hint: 'The gap between rings: small values give many close rings.',
        visual: 'spacing',
    },
    rotation: {
        kind: 'number',
        label: 'Rotation',
        section: shape,
        min: 0,
        max: 720,
        default: 56,
        step: 1,
        hint: 'How far the rings turn from the outer ring to the inner ring.',
        control: 'dial',
        unit: '°',
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: shape,
        only: 'lineArt',
        default: true,
        hint: 'Treats each ring as solid: inner rings hide the lines behind them.',
    },

    radiusX: {
        kind: 'number',
        label: 'Radius X',
        section: radius,
        min: 0,
        max: 1,
        default: 0.68,
        step: 0.001,
        hint: 'How wide the rings are.',
        visual: 'size',
    },
    radiusY: {
        kind: 'number',
        label: 'Radius Y',
        section: radius,
        min: 0,
        max: 1,
        default: 0.32,
        step: 0.001,
        hint: 'How tall the rings are.',
        visual: 'size',
    },
    radiusMin: {
        kind: 'number',
        label: 'Radius Min',
        section: radius,
        min: 0,
        max: 1,
        default: 0.01,
        step: 0.001,
        hint: 'Size added to every ring, so the inner rings stay this large.',
        visual: 'size',
    },

    freq: {
        kind: 'number',
        label: 'Frequency',
        section: motion,
        min: -5,
        max: 5,
        default: 0.5,
        step: 0.1,
        hint: 'How many times the ring centers circle around; the sign sets direction.',
        visual: 'frequency',
    },
    offsetX: {
        kind: 'number',
        label: 'Offset X',
        section: motion,
        min: -1,
        max: 1,
        default: 0.35,
        step: 0.001,
        hint: 'How far the ring centers swing left and right.',
        visual: 'amplitude',
    },
    offsetY: {
        kind: 'number',
        label: 'Offset Y',
        section: motion,
        min: -1,
        max: 1,
        default: -0.6,
        step: 0.001,
        hint: 'How far the ring centers swing up and down.',
        visual: 'amplitude',
    },

    fillStart: {
        kind: 'color',
        label: 'Fill Start',
        section: fill,
        only: 'color',
        default: '#ff0000',
        hint: 'The fill color of the outer rings.',
    },
    fillMid: {
        kind: 'color',
        label: 'Fill Mid',
        section: fill,
        only: 'color',
        default: '#ff9500',
        hint: 'The fill color of the middle rings.',
    },
    fillEnd: {
        kind: 'color',
        label: 'Fill End',
        section: fill,
        only: 'color',
        default: '#007bff',
        hint: 'The fill color of the inner rings.',
    },
    fillAlpha: {
        kind: 'number',
        label: 'Fill Alpha',
        section: fill,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.29,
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
        hint: 'The outline color of the outer rings.',
    },
    strokeMid: {
        kind: 'color',
        label: 'Stroke Mid',
        section: stroke,
        only: 'color',
        default: '#0091ff',
        hint: 'The outline color of the middle rings.',
    },
    strokeEnd: {
        kind: 'color',
        label: 'Stroke End',
        section: stroke,
        only: 'color',
        default: '#ff00ea',
        hint: 'The outline color of the inner rings.',
    },
    strokeAlpha: {
        kind: 'number',
        label: 'Stroke Alpha',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.44,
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
        default: 0.2,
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
        default: 0,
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

    ...colorParams('lch'),
    pens: penListParam('The pens, spread evenly from the outermost ring to the innermost.'),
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

// The homepage loop: one ellipse per step, shrinking from the frame height towards the center.
function* ellipses(p: P, size: { w: number; h: number }): Generator<Ellipse> {
    const radiusMin = p.radiusMin * (size.w / 2)
    const offsetX = p.offsetX * (size.w / 2)
    const offsetY = p.offsetY * (size.w / 2)
    const stride = p.stride * (size.w / 10)

    // homepage quirk: the unscaled radiusY param
    const steps = (size.h + p.radiusY) / stride
    const cx = size.w / 2
    const cy = size.h / 2

    for (let i = 0; i < steps; i++) {
        const t = i / steps
        const piT = t * Math.PI * 2 * p.freq
        const r = (1 - t) * size.h + 10

        yield {
            t,
            cx: cx + Math.sin(piT) * offsetX,
            cy: cy + Math.cos(piT) * offsetY,
            rx: radiusMin + r * p.radiusX,
            ry: radiusMin + r * p.radiusY,
            rotation: (t - 0.5) * p.rotation,
        }
    }
}

// One closed ring per drawable ellipse, back to front (the paint order of color mode).
function outlines(p: P, size: { w: number; h: number }): number[][] {
    const out: number[][] = []
    for (const e of ellipses(p, size)) {
        const points = ellipseOutline(e.cx, e.cy, e.rx, e.ry, e.rotation)
        if (points) out.push(points)
    }
    return out
}

export const swirlyTool = defineTool<typeof params, Data>({
    id: 'swirly',
    name: 'Swirly',
    params,
    // Fill removes hidden lines, which takes up to about a second, so it runs off the main thread.
    worker: true,
    prepareDeps: ['stride', 'rotation', 'radiusMin', 'radiusX', 'radiusY', 'freq', 'offsetX', 'offsetY', 'fill'],
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        if (!p.fill) return null
        const rings = outlines(p, frame)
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

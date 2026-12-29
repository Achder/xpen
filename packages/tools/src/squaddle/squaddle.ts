import { ellipseSegments } from '@xpen/vector/geometry'
import { colorParams } from '../color/mix'
import { penListParam } from '../border'
import type { ParamValues } from '../define'
import { isDraft } from '../draft'
import { ELLIPSE_MAX_SEGMENT_MM, ELLIPSE_TOLERANCE_MM, ellipseOutline } from '../ellipse'
import { stump } from '../form'
import { defineNode } from '../graph/types'

const shape = 'Shape'
const motion = 'Motion'
const radius = 'Radius'
const fill = 'Fill'
const stroke = 'Stroke'
const background = 'Background'

/** The params of the Squaddle tool, in panel order: the template takes their order, defaults, resets and hints. */
export const squaddleSheet = {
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

/** The params of the shapes: the shape keys of the sheet, with the same specs. */
const shapeParams = {
    shapes: squaddleSheet.shapes,
    rotation: squaddleSheet.rotation,
    fill: squaddleSheet.fill,
    xStride: squaddleSheet.xStride,
    yStride: squaddleSheet.yStride,
    xAmplitude: squaddleSheet.xAmplitude,
    yAmplitude: squaddleSheet.yAmplitude,
    xWobbleFreq: squaddleSheet.xWobbleFreq,
    yWobbleFreq: squaddleSheet.yWobbleFreq,
    xWobblePhase: squaddleSheet.xWobblePhase,
    yWobblePhase: squaddleSheet.yWobblePhase,
    radiusX: squaddleSheet.radiusX,
    radiusY: squaddleSheet.radiusY,
    radiusWobble: squaddleSheet.radiusWobble,
    radiusFreq: squaddleSheet.radiusFreq,
}

type P = ParamValues<typeof shapeParams>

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

/** How many points the rings of a draft have less than those of the full result. */
function pointsLeftOut(p: P, size: { w: number; h: number }): number {
    let n = 0
    for (const { rx, ry } of ellipses(p, size)) {
        if (!(rx > 0 && ry > 0)) continue
        n += ellipseSegments(rx, ry, ELLIPSE_TOLERANCE_MM, ELLIPSE_MAX_SEGMENT_MM)
        n -= ellipseSegments(rx, ry, DRAFT_TOLERANCE, DRAFT_MAX_SEGMENT)
    }
    return n
}

/** The rings of the Squaddle tool as shapes, back to front; with Fill on, each ring hides what is behind it. */
export const squaddleShapesNode = defineNode({
    type: 'squaddle-shapes',
    name: 'Squaddle Shapes',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: shapeParams,
    lineArt(p, ctx) {
        // only Fill removes hidden lines, the step that a draft makes faster
        const draft = p.fill && isDraft()
        const rings = outlines(p, ctx.frame, draft)
        const lines = rings.map((points, part) => ({ part, points }))
        const leftOut = draft ? pointsLeftOut(p, ctx.frame) : 0
        return { count: rings.length, lines, hides: p.fill, leftOut: { lines: leftOut, fills: leftOut } }
    },
    // every ellipse, also the two ends with radius 0 that `outlines` drops
    paints: (p, ctx) => ({
        strokeUnit: ctx.frame.w / 100,
        shapes: Array.from(ellipses(p, ctx.frame), ({ t, cx, cy, rx, ry, rotation }) => ({
            t,
            paint: (target, fill, stroke) => target.ellipse(cx, cy, rx, ry, rotation, { ...fill, ...stroke }),
        })),
    }),
})

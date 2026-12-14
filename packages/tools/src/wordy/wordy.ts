import type { Geometry } from '@xpen/vector/geometry'
import { colorParams, colorRamp, linearGradient } from '../color/mix'
import { occludeGeometry, packParts, unpackParts, type OccludeShape, type PackedParts } from '../occlude'
import { spreadPens } from '../pens'
import { isMulti, penListParam } from '../border'
import { defineTool, type ParamValue, type ParamValues, type ToolMessage } from '../define'
import { seesaw } from '../form'
import { OUTLINE_FONTS, getFont } from './fonts'
import { HERSHEY_FONTS, hersheySkipped, hersheyText } from './hershey'
import { missingChars, textOutline } from './outline'

const text = 'Text'
const shape = 'Shape'
const motion = 'Motion'
const fill = 'Fill'
const stroke = 'Stroke'
const background = 'Background'

const params = {
    text: {
        kind: 'text',
        label: 'Text',
        section: text,
        default: 'Hello',
        maxLength: 200,
        hint: 'The words that are drawn again and again.',
    },
    font: {
        kind: 'select',
        label: 'Font',
        section: text,
        options: OUTLINE_FONTS.map(({ value, label }) => ({ value, label })),
        default: 'cal-sans',
        hint: 'The typeface of the letters.',
    },
    fontSize: {
        kind: 'number',
        label: 'Font Size',
        section: text,
        min: 0.1,
        max: 1,
        default: 0.3,
        step: 0.001,
        reset: 0.25,
        hint: 'How large the letters are.',
        visual: 'size',
    },
    fontScale: {
        kind: 'number',
        label: 'Font Scale',
        section: text,
        min: -1,
        max: 1,
        default: 0.2,
        step: 0.01,
        reset: 0,
        hint: 'Shrinks the letters toward the last copy, or toward the first if below 0.',
        visual: 'taper',
    },
    lineFont: {
        kind: 'select',
        label: 'Line Font',
        section: text,
        only: 'lineArt',
        options: [{ value: 'outline', label: 'Outline' }, ...HERSHEY_FONTS],
        default: 'outline',
        hint: 'Outline draws letter edges; the other fonts draw each letter as one line.',
    },

    shapes: {
        kind: 'number',
        label: 'Shapes',
        section: shape,
        min: 2,
        max: 300,
        default: 25,
        step: 1,
        reset: 50,
        hint: 'How many copies of the text sit along the path.',
        visual: 'count',
    },
    rotation: {
        kind: 'number',
        label: 'Rotation',
        section: shape,
        min: -720,
        max: 720,
        default: 40,
        step: 1,
        reset: 0,
        hint: 'How far the copies turn from the first copy to the last.',
        control: 'dial',
        unit: '°',
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: shape,
        only: 'lineArt',
        default: true,
        // Hershey letters are single strokes with no area to fill
        visibleWhen: (p: Record<string, ParamValue>) => p.lineFont === 'outline',
        hint: 'Treats letters as solid: later copies hide the lines behind them.',
    },

    xStride: {
        kind: 'number',
        label: 'x - Stride',
        section: motion,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'How far each copy steps to the side from the one before.',
        visual: 'offset',
    },
    yStride: {
        kind: 'number',
        label: 'y - Stride',
        section: motion,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'How far each copy steps up or down from the one before.',
        visual: 'offset',
    },
    xAmplitude: {
        kind: 'number',
        label: 'x - Amplitude',
        section: motion,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'How far the path reaches left and right.',
        visual: 'amplitude',
    },
    yAmplitude: {
        kind: 'number',
        label: 'y - Amplitude',
        section: motion,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'How far the path reaches up and down.',
        visual: 'amplitude',
    },
    xWobbleFreq: {
        kind: 'number',
        label: 'x - Frequency',
        section: motion,
        min: 0.5,
        max: 3,
        default: 1.4,
        step: 0.01,
        reset: 0.5,
        hint: 'How many side-to-side waves the path makes when Wobble is up.',
        visual: 'frequency',
    },
    yWobbleFreq: {
        kind: 'number',
        label: 'y - Frequency',
        section: motion,
        min: 0.5,
        max: 3,
        default: 0.5,
        step: 0.01,
        reset: 0.5,
        hint: 'How many up-and-down waves the path makes when Wobble is up.',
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
    wobble: {
        kind: 'number',
        label: 'Wobble',
        section: motion,
        min: 0,
        max: 1,
        default: 0,
        step: 0.01,
        reset: 0,
        hint: 'Blends the path from a straight line (0) into waves (1).',
    },

    fillStart: {
        kind: 'color',
        label: 'Fill Start',
        section: fill,
        only: 'color',
        default: '#ff00c8',
        hint: 'The fill color of the first copies.',
    },
    fillMid: {
        kind: 'color',
        label: 'Fill Mid',
        section: fill,
        only: 'color',
        default: '#ff0000',
        hint: 'The fill color of the middle copies.',
    },
    fillEnd: {
        kind: 'color',
        label: 'Fill End',
        section: fill,
        only: 'color',
        default: '#000000',
        hint: 'The fill color of the last copies.',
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
        reset: 1,
        hint: 'How solid the fill is: 0 is clear, 1 hides what is behind.',
        tint: ['fillEnd'],
    },
    fillAlphaScale: {
        kind: 'number',
        label: 'Fill Alpha Scale',
        section: fill,
        only: 'color',
        min: -1,
        max: 1,
        default: 0,
        step: 0.01,
        reset: 0,
        hint: 'Fades the fill toward the last copy, or toward the first if below 0.',
    },

    strokeStart: {
        kind: 'color',
        label: 'Stroke Start',
        section: stroke,
        only: 'color',
        default: '#ff0000',
        hint: 'The outline color of the first copies.',
    },
    strokeMid: {
        kind: 'color',
        label: 'Stroke Mid',
        section: stroke,
        only: 'color',
        default: '#00ff59',
        hint: 'The outline color of the middle copies.',
    },
    strokeEnd: {
        kind: 'color',
        label: 'Stroke End',
        section: stroke,
        only: 'color',
        default: '#eeff00',
        hint: 'The outline color of the last copies.',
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
        reset: 0.1,
        hint: 'How thick the letter outlines are.',
        visual: 'stroke',
    },
    strokeAlpha: {
        kind: 'number',
        label: 'Stroke Alpha',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.75,
        step: 0.01,
        reset: 1,
        hint: 'How solid the outlines are: 0 is clear, 1 is full color.',
        tint: ['strokeEnd'],
    },
    strokeAlphaScale: {
        kind: 'number',
        label: 'Stroke Alpha Scale',
        section: stroke,
        only: 'color',
        min: -1,
        max: 1,
        default: 0,
        step: 0.01,
        reset: 0,
        hint: 'Fades the outlines toward the last copy, or toward the first if below 0.',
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
        default: '#240042',
        hint: 'The background color where the gradient starts.',
    },
    bgEnd: {
        kind: 'color',
        label: 'Bg End',
        section: background,
        only: 'color',
        default: '#380000',
        hint: 'The background color where the gradient ends.',
    },

    ...colorParams('hwb'),
    pens: penListParam('The pens, spread evenly from the first copy of the text to the last.'),
} as const

type P = ParamValues<typeof params>

/** The visible lines with Fill on. */
type Data = { lines: PackedParts; count: number } | null

interface Placement {
    t: number
    x: number
    y: number
    size: number
    rotation: number
}

// The homepage loop: shapes + 1 copies of the text along a wobbling path, scaled by the font scale seesaw.
function* placements(p: P, frame: { w: number; h: number }): Generator<Placement> {
    if (p.text.trim() === '') return
    const fontSize = p.fontSize * (frame.w / 10)
    const xStride = p.xStride * (frame.w / 10)
    const yStride = p.yStride * (frame.w / 10)
    const xAmp = p.xAmplitude * frame.w
    const yAmp = p.yAmplitude * frame.h

    for (let i = 0; i <= p.shapes; i++) {
        const t = i / p.shapes
        const nt = (t - 0.5) * 2
        const piNt = nt * Math.PI * 2

        const xSine = Math.sin(piNt * p.xWobbleFreq + p.xWobblePhase) * xAmp
        const ySine = Math.sin(piNt * p.yWobbleFreq + p.yWobblePhase) * yAmp
        const xLinear = nt * xAmp
        const yLinear = nt * yAmp
        const xOffset = (i - p.shapes / 2) * xStride + xLinear + (xSine - xLinear) * p.wobble
        const yOffset = (i - p.shapes / 2) * yStride + yLinear + (ySine - yLinear) * p.wobble

        yield {
            t,
            x: frame.w / 2 + xOffset,
            y: frame.h / 2 + yOffset,
            size: fontSize * seesaw(p.fontScale, t) * 16,
            rotation: (nt - 0.5) * p.rotation,
        }
    }
}

export const wordyTool = defineTool<typeof params, Data>({
    id: 'wordy',
    name: 'Wordy',
    params,
    // Fill removes hidden lines (20 ms – 1 s), so it runs off the main thread.
    worker: true,
    prepareDeps: [
        'text',
        'font',
        'fontSize',
        'fontScale',
        'lineFont',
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
        'wobble',
        'fill',
    ],
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        if (!p.fill || p.lineFont !== 'outline') return null
        const font = getFont(p.font)
        const shapes: OccludeShape[] = []
        for (const q of placements(p, frame)) {
            // the pen holds the copy index until `lineArt` picks the pens
            if (q.size > 0)
                shapes.push({ lines: textOutline(font, p.text, q.x, q.y, q.size, q.rotation), pen: shapes.length })
        }
        return { lines: packParts(occludeGeometry(shapes, frame)), count: shapes.length }
    },

    color(target, p, { frame }) {
        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd], p.colorSpace)
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd], p.colorSpace)
        const strokeWidth = p.strokeWidth * (frame.w / 25)
        const font = getFont(p.font)

        target.rect(0, 0, frame.w, frame.h, {
            fill: linearGradient(frame, p.bgAngle, [p.bgStart, p.bgEnd], 10),
        })

        for (const q of placements(p, frame)) {
            if (!(q.size > 0)) continue
            const polylines = textOutline(font, p.text, q.x, q.y, q.size, q.rotation)
            if (polylines.length === 0) continue
            // the homepage paints the stroke first, then the fill over it
            target.path(polylines, true, {
                stroke: strokeRamp(q.t),
                strokeOpacity: p.strokeAlpha * seesaw(p.strokeAlphaScale, q.t),
                strokeWidth,
            })
            target.path(polylines, true, {
                fill: fillRamp(q.t),
                fillOpacity: p.fillAlpha * seesaw(p.fillAlphaScale, q.t),
            })
        }
    },

    lineArt(p, { frame }, data) {
        const copies = data ? [] : [...placements(p, frame)].filter((q) => q.size > 0)
        const n = data ? data.count : copies.length
        const pens = isMulti(p) ? spreadPens(p.pens, n) : new Array<number>(n).fill(1)
        if (data) return unpackParts(data.lines, pens)
        const out: Geometry = []
        const font = p.lineFont === 'outline' ? getFont(p.font) : null
        for (const [i, q] of copies.entries()) {
            const lines = font
                ? textOutline(font, p.text, q.x, q.y, q.size, q.rotation)
                : hersheyText(p.lineFont, p.text, q.x, q.y, q.size, q.rotation).lines
            for (const points of lines) out.push({ pen: pens[i], points })
        }
        return out
    },

    messages(p) {
        if (p.text.trim() === '') return ['Type some text to draw.']
        const out: ToolMessage[] = []
        // color mode always draws outlines
        const missing = missingChars(getFont(p.font), p.text)
        if (missing.length > 0) out.push(`Not in this font: ${missing.join('')}`)
        if (p.lineFont !== 'outline') {
            const skipped = hersheySkipped(p.lineFont, p.text)
            if (skipped.length > 0) {
                out.push(`Line art with Hershey fonts draws only basic Latin; skipped: ${skipped.join('')}`)
            }
        }
        return out
    },
})

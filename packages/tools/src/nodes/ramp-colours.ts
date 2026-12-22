import type { Geometry } from '@xpen/vector/geometry'
import { colorParams, colorRamp } from '../color/mix'
import { seesaw } from '../form'
import { defineNode, type ShapeLines } from '../graph/types'

const fill = 'Fill'
const stroke = 'Stroke'

/** The lines of the shapes, each on the pen of its shape (pen 1 with no pens). */
export function shapeGeometry(v: ShapeLines): Geometry {
    return v.lines.map((l) => ({ pen: v.pens ? v.pens[l.part] : 1, points: l.points }))
}

/** Paints the shapes in colours that run from the first shape to the last; the shapes become art. */
export const rampColoursNode = defineNode({
    type: 'ramp-colours',
    name: 'Ramp Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        fillStart: {
            kind: 'color',
            label: 'Fill Start',
            section: fill,
            only: 'color',
            default: '#ff0000',
            hint: 'The fill color of the first shape.',
        },
        fillMid: {
            kind: 'color',
            label: 'Fill Mid',
            section: fill,
            only: 'color',
            default: '#ff9500',
            hint: 'The fill color of the middle shapes.',
        },
        fillEnd: {
            kind: 'color',
            label: 'Fill End',
            section: fill,
            only: 'color',
            default: '#007bff',
            hint: 'The fill color of the last shape.',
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
            hint: 'Fades the fill toward the last shape, or toward the first if below 0.',
        },
        strokeStart: {
            kind: 'color',
            label: 'Stroke Start',
            section: stroke,
            only: 'color',
            default: '#000000',
            hint: 'The outline color of the first shape.',
        },
        strokeMid: {
            kind: 'color',
            label: 'Stroke Mid',
            section: stroke,
            only: 'color',
            default: '#0091ff',
            hint: 'The outline color of the middle shapes.',
        },
        strokeEnd: {
            kind: 'color',
            label: 'Stroke End',
            section: stroke,
            only: 'color',
            default: '#ff00ea',
            hint: 'The outline color of the last shape.',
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
            hint: 'How thick the shape outlines are.',
            visual: 'stroke',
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
            hint: 'Fades the outlines toward the last shape, or toward the first if below 0.',
        },
        ...colorParams('lch'),
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd], p.colorSpace)
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd], p.colorSpace)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        for (const s of v.shapes) {
            s.paint(
                target,
                { fill: fillRamp(s.t), fillOpacity: p.fillAlpha * seesaw(p.fillAlphaScale, s.t) },
                {
                    stroke: strokeRamp(s.t),
                    strokeOpacity: p.strokeAlpha * seesaw(p.strokeAlphaScale, s.t),
                    strokeWidth,
                },
                fillRamp
            )
        }
    },
})

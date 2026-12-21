import { linearGradient } from '../color/mix'
import { defineNode } from '../graph/types'

const background = 'Background'

/** A gradient behind the art. */
export const backgroundNode = defineNode({
    type: 'background',
    name: 'Background',
    category: 'modify',
    inputs: [{ key: 'art', label: 'Art', type: 'art' }],
    output: 'art',
    params: {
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
    },
    lineArt: (_p, _ctx, inputs) => inputs.art,
    color(target, p, { frame }, inputs) {
        target.rect(0, 0, frame.w, frame.h, {
            fill: linearGradient(frame, p.bgAngle, [p.bgStart, p.bgEnd], 10),
        })
        inputs.art(target)
    },
})

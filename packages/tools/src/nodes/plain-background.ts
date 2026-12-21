import { colorRamp } from '../color/mix'
import { defineNode } from '../graph/types'

/** One colour behind the art. */
export const plainBackgroundNode = defineNode({
    type: 'plain-background',
    name: 'Plain Background',
    category: 'modify',
    inputs: [{ key: 'art', label: 'Art', type: 'art' }],
    output: 'art',
    params: {
        background: {
            kind: 'color',
            label: 'Background',
            section: 'Colors',
            only: 'color',
            default: '#0d0b14',
            hint: 'The color of the sheet behind the lines.',
        },
    },
    lineArt: (_p, _ctx, inputs) => inputs.art,
    color(target, p, { frame }, inputs) {
        // a ramp of one colour ignores the colour space: it gives the colour as lower-case 6-digit hex
        target.rect(0, 0, frame.w, frame.h, { fill: colorRamp([p.background], 'oklch')(0) })
        inputs.art(target)
    },
})

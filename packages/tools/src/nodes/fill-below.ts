import { defineNode } from '../graph/types'
import { edgesBelow } from '../rows'
import { linesByShape } from './shape-lines'

/** Lets each shape hide the area below it, down past the frame, instead of the area inside its lines. */
export const fillBelowNode = defineNode({
    type: 'fill-below',
    name: 'Fill Below',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {},
    lineArt: (_p, ctx, inputs) => {
        const v = inputs.shapes
        if (!v.hides) return v
        // each top, then the edges that close it below: Hidden Lines takes them as one outline
        const fills = linesByShape(v).map((ls, s) => {
            const tops = v.fills?.[s] ?? ls
            return [...tops, ...tops.map((t) => edgesBelow(t, ctx.frame))]
        })
        return { ...v, fills }
    },
})

import { defineNode } from '../graph/types'
import { closedBelow } from './shape-lines'

/** Lets each shape hide the area below it, down past the frame, instead of the area inside its lines. */
export const fillBelowNode = defineNode({
    type: 'fill-below',
    name: 'Fill Below',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {},
    lineArt: (_p, ctx, { shapes }) => (shapes.hides ? closedBelow(shapes, ctx.frame) : shapes),
})

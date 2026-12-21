import { isMulti, penListParam } from '../border'
import { defineNode } from '../graph/types'
import { spreadPens } from '../pens'

/** Gives the shapes the pens of the pen list, spread evenly from the first shape to the last. */
export const spreadPensNode = defineNode({
    type: 'spread-pens',
    name: 'Spread Pens',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: { pens: penListParam('The pens, spread evenly from the first shape to the last.') },
    lineArt: (p, _ctx, inputs) => {
        const v = inputs.shapes
        return { ...v, pens: isMulti(p) ? spreadPens(p.pens, v.count) : new Array<number>(v.count).fill(1) }
    },
})

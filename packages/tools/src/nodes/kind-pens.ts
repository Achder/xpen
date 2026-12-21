import { isMulti } from '../border'
import type { ParamSchema } from '../define'
import { defineNode, type AnyNodeType } from '../graph/types'

/**
 * A node that gives the two kinds of line (part 0 and part 1) a pen each. `specs` holds the `pen` params under the
 * keys `first` and `second`; `first` and `second` are the keys that the node stores them by.
 */
export function kindPensNode(
    type: string,
    name: string,
    first: string,
    second: string,
    specs: ParamSchema
): AnyNodeType {
    return defineNode({
        type,
        name,
        category: 'modify',
        inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
        output: 'shapes',
        params: { [first]: specs.first, [second]: specs.second } as ParamSchema,
        lineArt: (p, _ctx, inputs) => ({
            ...inputs.shapes,
            pens: isMulti(p) ? [p[first] as number, p[second] as number] : [1, 1],
        }),
    })
}

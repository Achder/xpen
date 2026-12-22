import { isMulti } from '../border'
import type { ParamSchema } from '../define'
import { defineNode, type AnyNodeType } from '../graph/types'

/**
 * A node that gives the two kinds of line a pen each: the even parts (part 0, the first kind) the first pen and the odd
 * parts (part 1, the second kind) the second; every part has a pen, also when the source has more than two. Pen 1 for
 * all in single mode. `specs` holds the `pen` params under the keys `first` and `second`; `first` and `second` are the
 * keys that the node stores them by.
 */
export function kindPensNode(
    type: string,
    name: string,
    first: string,
    second: string,
    specs: ParamSchema
): AnyNodeType {
    return defineNode<ParamSchema, unknown, 'shapes', 'shapes'>({
        type,
        name,
        category: 'modify',
        inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
        output: 'shapes',
        params: { [first]: specs.first, [second]: specs.second } as ParamSchema,
        lineArt: (p, _ctx, inputs) => {
            const multi = isMulti(p)
            const pens = Array.from({ length: Math.max(2, inputs.shapes.count) }, (_, i) =>
                multi ? (p[i % 2 === 0 ? first : second] as number) : 1
            )
            return { ...inputs.shapes, pens }
        },
    })
}

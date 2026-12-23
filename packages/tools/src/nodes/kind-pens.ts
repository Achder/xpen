import { isMulti } from '../border'
import type { ParamSchema } from '../define'
import { defineNode, type AnyNodeType } from '../graph/types'

/**
 * A node that gives each kind of line a pen: part i gets the pen of `keys[i]`, and past the last key it starts again at
 * the first, so every part has a pen, also when the source has more parts than keys. Pen 1 for all in single mode.
 * `specs` holds the `pen` params under those keys, in panel order; each pen shows in multi mode only.
 */
export function kindPensNode(type: string, name: string, keys: readonly string[], specs: ParamSchema): AnyNodeType {
    return defineNode<ParamSchema, unknown, 'shapes', 'shapes'>({
        type,
        name,
        category: 'modify',
        inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
        output: 'shapes',
        params: Object.fromEntries(Object.entries(specs).map(([k, s]) => [k, { ...s, visibleWhen: isMulti }])),
        lineArt: (p, _ctx, inputs) => {
            const multi = isMulti(p)
            const pens = Array.from({ length: Math.max(keys.length, inputs.shapes.count) }, (_, i) =>
                multi ? (p[keys[i % keys.length]] as number) : 1
            )
            return { ...inputs.shapes, pens }
        },
    })
}

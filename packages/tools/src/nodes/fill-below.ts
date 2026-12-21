import { defineNode } from '../graph/types'
import { edgesBelow } from '../rows'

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
        const lines: number[][][] = Array.from({ length: v.count }, () => [])
        for (const l of v.lines) if (l.part >= 0 && l.part < v.count) lines[l.part].push(l.points)
        // each top, then the edges that close it below: Hidden Lines takes them as one outline
        const fills = lines.map((ls, i) => {
            const tops = v.fills?.[i] ?? ls
            return [...tops, ...tops.map((t) => edgesBelow(t, ctx.frame))]
        })
        return { ...v, fills }
    },
})

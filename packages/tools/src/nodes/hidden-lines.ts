import { occludeGeometry, occludeWork, packParts, unpackPieces, type OccludeShape, type PackedParts } from '../occlude'
import { defineNode } from '../graph/types'
import { closedBelow, linesByShape } from './shape-lines'

/**
 * The visible lines of the shapes (all of them while the shapes do not hide each other), the pen of each holding its
 * part; `cut`: hidden lines were removed. null or absent: not prepared (or the source prepared its lines and
 * they hide nothing), the line art reads its input.
 */
type Data = { lines: PackedParts; count: number; cut: boolean } | null

/**
 * Removes what the shapes hide of the shapes behind them: each shape is solid. Gives no pens: Spread Pens goes after it.
 */
export const hiddenLinesNode = defineNode({
    type: 'hidden-lines',
    name: 'Hidden Lines',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {},
    // Removing hidden lines can take some seconds, so it runs off the main thread.
    worker: true,
    prepareDeps: [],
    prepareUsesFrame: true,

    prepare(_p, ctx, inputs, { spendHiding }): Data {
        let v = inputs.shapes
        const hide = (shapes: OccludeShape[], count: number): Data => {
            spendHiding(occludeWork(shapes, ctx.frame, v.leftOut))
            return { lines: packParts(occludeGeometry(shapes, ctx.frame)), count, cut: true }
        }
        // the source reads its own prepared lines again at no cost: no second copy here
        if (!v.hides && v.prepared) return null
        // the lines as they are: the line art then never runs the source again
        if (!v.hides) {
            const lines = packParts(v.lines.map((l) => ({ pen: l.part, points: l.points })))
            return { lines, count: v.count, cut: v.cut === true }
        }
        if (v.below) v = closedBelow(v, ctx.frame)
        // the pen holds the part until Spread Pens picks the pens; no outline: the shape hides with its lines
        if (v.shapeCount === undefined) {
            const shapes = linesByShape(v).map((ls, i) => ({ lines: ls, fill: v.fills?.[i], pen: i }))
            return hide(shapes, v.count)
        }
        // lines that carry their shape: each line keeps its own part
        const parts: number[][] = []
        const shapes = linesByShape(v, parts).map((ls, s) => ({ lines: ls, pens: parts[s], fill: v.fills?.[s] }))
        return hide(shapes, v.count)
    },

    // with data the outlines are used up: the nodes after this one get no `fills`
    lineArt(_p, _ctx, inputs, data) {
        if (data) return { count: data.count, lines: unpackPieces(data.lines), hides: false, cut: data.cut }
        // the templates take this path: the input as it is, its lines still packed
        if (!inputs.shapes.pens) return inputs.shapes
        const { pens: _, ...rest } = inputs.shapes
        return rest
    },
})

import { occludeGeometry, packParts, unpackPieces, type PackedParts } from '../occlude'
import { defineNode } from '../graph/types'

/** The visible lines of the shapes, or null while the shapes do not hide each other. */
type Data = { lines: PackedParts; count: number } | null

/** Removes what the shapes hide of the shapes behind them: each shape is solid. */
export const hiddenLinesNode = defineNode({
    type: 'hidden-lines',
    name: 'Hidden Lines',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {},
    // Removing hidden lines takes up to about a second, so it runs off the main thread.
    worker: true,
    prepareDeps: [],
    prepareUsesFrame: true,

    prepare(_p, ctx, inputs): Data {
        const v = inputs.shapes
        if (!v.hides) return null
        const lines: number[][][] = Array.from({ length: v.count }, () => [])
        for (const l of v.lines) if (l.part >= 0 && l.part < v.count) lines[l.part].push(l.points)
        // the pen holds the shape index until Spread Pens picks the pens
        const shapes = lines.map((ls, i) => ({ lines: ls, pen: i }))
        return { lines: packParts(occludeGeometry(shapes, ctx.frame)), count: v.count }
    },

    lineArt(_p, _ctx, inputs, data) {
        if (data) return { count: data.count, lines: unpackPieces(data.lines), hides: false }
        const { count, lines, hides } = inputs.shapes
        return { count, lines, hides }
    },
})

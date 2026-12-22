import { polylineLength } from '@xpen/vector/geometry'
import { defineNode, type ShapeLines } from '../graph/types'
import { joinByPen } from '../occlude'

/** Joins the pieces that Hidden Lines cut, per pen, and drops what is left under a millimetre. */
export const joinLinesNode = defineNode({
    type: 'join-lines',
    name: 'Join Lines',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {},
    lineArt: (_p, _ctx, inputs) => {
        const v = inputs.shapes
        if (!v.cut) return v
        // a joined line takes the part of the first line on its pen, so it keeps that pen
        const partOf = new Map<number, number>()
        const geometry = v.lines.map((l) => {
            const pen = v.pens ? v.pens[l.part] : 1
            if (!partOf.has(pen)) partOf.set(pen, l.part)
            return { pen, points: l.points }
        })
        // pieces under a millimetre would only plot as dots
        const lines: ShapeLines['lines'] = joinByPen(geometry, 0.25)
            .filter((l) => polylineLength(l.points) >= 1)
            .map((l) => ({ part: partOf.get(l.pen)!, points: l.points }))
        return { ...v, lines }
    },
})

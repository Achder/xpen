import { defineNode, type ShapeLines } from '../graph/types'
import { joinByPen } from '../occlude'

/** Joins the lines that share an end point, per pen, also when nothing was cut; short lines stay. */
export const joinEdgesNode = defineNode({
    type: 'join-edges',
    name: 'Join Edges',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {},
    lineArt: (_p, _ctx, inputs) => {
        const v = inputs.shapes
        // shapes that still hide go on to Hidden Lines as they are; whole lines are never joined
        if (v.hides || v.whole) return v
        // a joined line takes the part of the first line on its pen, so it keeps that pen
        const partOf = new Map<number, number>()
        const geometry = v.lines.map((l) => {
            const pen = v.pens?.[l.part] ?? 1
            if (!partOf.has(pen)) partOf.set(pen, l.part)
            return { pen, points: l.points }
        })
        const lines: ShapeLines['lines'] = joinByPen(geometry, 0.25).map((l) => ({
            part: partOf.get(l.pen)!,
            points: l.points,
        }))
        return { count: v.count, lines, hides: false, pens: v.pens, cut: v.cut }
    },
})

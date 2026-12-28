import type { Size } from '@xpen/vector/types'
import type { ShapeLines } from '../graph/types'
import { edgesBelow } from '../rows'

/**
 * The points of the lines of each shape that hides, in list order: the shape of a line is `shape ?? part`, the number
 * of shapes `shapeCount ?? count`. A line of a shape outside them is left out. `parts`: when given (empty), it gets the
 * part of each line of each shape, parallel to the lines.
 */
export function linesByShape(v: ShapeLines, parts?: number[][]): number[][][] {
    const count = v.shapeCount ?? v.count
    const lines: number[][][] = Array.from({ length: count }, () => [])
    if (parts) for (let s = 0; s < count; s++) parts.push([])
    for (const l of v.lines) {
        const s = l.shape ?? l.part
        if (s >= 0 && s < count) {
            lines[s].push(l.points)
            parts?.[s].push(l.part)
        }
    }
    return lines
}

/** The shapes, each hiding the area below it, down past the frame, instead of the area inside its lines. */
export function closedBelow({ below: _, ...v }: ShapeLines, frame: Size): ShapeLines {
    // each top, then the edges that close it below: Hidden Lines takes them as one outline
    const fills = linesByShape(v).map((ls, s) => {
        const tops = v.fills?.[s] ?? ls
        return [...tops, ...tops.map((t) => edgesBelow(t, frame))]
    })
    return { ...v, fills }
}

import { defineNode, type ShapeLines } from '../graph/types'

/** The rows as one serpentine line: odd rows run right to left. */
function serpentine(lines: readonly number[][]): number[] {
    const out: number[] = []
    lines.forEach((l, i) => {
        if (i % 2 === 0) for (const x of l) out.push(x)
        else for (let k = l.length - 2; k >= 0; k -= 2) out.push(l[k], l[k + 1])
    })
    return out
}

/** Joins whole rows into one line per run of neighbouring rows on one pen, so the pen does not lift. */
export const connectRowsNode = defineNode({
    type: 'connect-rows',
    name: 'Connect Rows',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {
        connect: {
            kind: 'toggle',
            label: 'Connect Rows',
            hint: 'Joins all rows into one line, so the pen does not lift.',
            section: 'Rows',
            only: 'lineArt',
            default: false,
        },
    },
    lineArt: (p, _ctx, inputs) => {
        const v = inputs.shapes
        // only whole rows connect: not while they hide, not after Hidden Lines cut them
        if (!p.connect || v.hides || v.cut) return v
        const pen = (l: ShapeLines['lines'][number]) => (v.pens ? v.pens[l.part] : 1)
        const lines: ShapeLines['lines'] = []
        for (let start = 0; start < v.lines.length;) {
            let end = start + 1
            while (end < v.lines.length && pen(v.lines[end]) === pen(v.lines[start])) end++
            const run = v.lines.slice(start, end).map((l) => l.points)
            lines.push({ part: v.lines[start].part, points: serpentine(run) })
            start = end
        }
        return { ...v, lines }
    },
})

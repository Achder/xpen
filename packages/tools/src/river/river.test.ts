import { describe, expect, it } from 'vitest'
import { defaultParams } from '../params'
import { riverTool } from '../registry'
import { simulate } from './river'

const frame = { w: 180, h: 267 }
const ctx = { frame }
type Data = { lines: { parts: Uint16Array }; count: number }

function params(over: Record<string, unknown> = {}) {
    return { ...defaultParams(riverTool.params), ...over } as any
}
function run(over: Record<string, unknown> = {}) {
    const p = params(over)
    const data = riverTool.prepare!(p, ctx) as Data
    return { data, lines: riverTool.lineArt(p, ctx, data) }
}
const length = (xs: number[], ys: number[]) => {
    let s = 0
    for (let i = 1; i < xs.length; i++) s += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
    return s
}

describe('river', () => {
    it('keeps one course per generation; the bends grow, so the last course is longer and wider than the first', () => {
        const courses = simulate(params({ generations: 20 }), frame, frame.h / 2, frame.h / 2, 0.3)
        expect(courses).toHaveLength(20)
        const [first, last] = [courses[0], courses[19]]
        const spread = ([, ys]: [number[], number[]]) => Math.max(...ys) - Math.min(...ys)
        expect(length(...last)).toBeGreaterThan(length(...first))
        expect(spread(last)).toBeGreaterThan(spread(first) * 3)
        // the river runs past both side edges of the frame
        expect(last[0][0]).toBeLessThan(0)
        expect(last[0][last[0].length - 1]).toBeGreaterThan(frame.w)
    })

    it('keeps each river near its own strip of the frame', () => {
        const half = frame.h / 4
        for (const [xs, ys] of simulate(params(), frame, frame.h / 4, half, 0.5)) {
            xs.forEach((x, i) => {
                if (x >= 0 && x <= frame.w) expect(Math.abs(ys[i] - frame.h / 4)).toBeLessThan(half + 5)
            })
        }
    })

    it('ends every line inside the frame on a drawn line of a newer course, never in empty space', () => {
        const { data, lines } = run()
        const course = data.lines.parts
        // the segments of all lines, in a grid of 1 mm cells, with their course
        const cells = new Map<string, number[][]>()
        lines.forEach((l, li) => {
            for (let i = 2; i < l.points.length; i += 2) {
                const seg = [l.points[i - 2], l.points[i - 1], l.points[i], l.points[i + 1], course[li]]
                const k = `${Math.floor(seg[0])},${Math.floor(seg[1])}`
                cells.set(k, [...(cells.get(k) ?? []), seg])
            }
        })
        const distance = (x: number, y: number, [ax, ay, bx, by]: number[]) => {
            const dx = bx - ax
            const dy = by - ay
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
            return Math.hypot(ax + t * dx - x, ay + t * dy - y)
        }
        const floating: string[] = []
        lines.forEach((l, li) => {
            const pts = l.points
            for (const [x, y] of [
                [pts[0], pts[1]],
                [pts[pts.length - 2], pts[pts.length - 1]],
            ]) {
                if (x < 1 || y < 1 || x > frame.w - 1 || y > frame.h - 1) continue
                let near = Infinity
                for (let gx = Math.floor(x) - 2; gx <= Math.floor(x) + 2; gx++) {
                    for (let gy = Math.floor(y) - 2; gy <= Math.floor(y) + 2; gy++) {
                        for (const seg of cells.get(`${gx},${gy}`) ?? []) {
                            if (seg[4] > course[li]) near = Math.min(near, distance(x, y, seg))
                        }
                    }
                }
                if (near > 0.15) floating.push(`${x.toFixed(1)},${y.toFixed(1)}`)
            }
        })
        expect(floating).toEqual([])
    })

    it('spreads the pens from the oldest course to the newest', () => {
        const { data, lines } = run({ penMode: 'multi', pens: [2, 5], generations: 10 })
        lines.forEach((l, i) => expect(l.pen).toBe(data.lines.parts[i] < 5 ? 2 : 5))
        expect(new Set(lines.map((l) => l.pen))).toEqual(new Set([2, 5]))
    })

    it('gives the same river for the same seed and another for another seed', () => {
        expect(run().lines).toEqual(run().lines)
        expect(run({ seed: 0.77 }).lines).not.toEqual(run().lines)
    })
})

import { describe, expect, it } from 'vitest'
import { defaultParams } from '../params'
import { riverTool } from '../registry'

const frame = { w: 180, h: 267 }
const ctx = { frame }

function run(over: Record<string, unknown> = {}) {
    const p = { ...defaultParams(riverTool.params), ...over } as any
    const data = riverTool.prepare!(p, ctx) as { courses: number[][]; oxbows: { course: number; points: number[] }[] }
    return { p, data, lines: riverTool.lineArt(p, ctx, data) }
}

describe('river', () => {
    it('keeps one course per generation, from the left end to the right end', () => {
        const { data } = run({ generations: 5, gap: 10, age: 100 })
        expect(data.courses).toHaveLength(5)
        for (const c of data.courses) {
            expect(c[0]).toBeLessThan(0)
            expect(c[c.length - 2]).toBeGreaterThan(frame.w)
        }
    })

    it('grows bends: an old river is longer than a young one', () => {
        const length = (pts: number[]) => {
            let s = 0
            for (let i = 2; i < pts.length; i += 2) s += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
            return s
        }
        const young = run({ age: 0, generations: 1 }).data.courses[0]
        const old = run({ age: 400, generations: 1 }).data.courses[0]
        expect(length(old)).toBeGreaterThan(length(young) * 1.5)
    })

    it('cuts off loops as oxbow lakes, drawn only with Oxbow Lakes on', () => {
        const on = run()
        expect(on.data.oxbows.length).toBeGreaterThan(0)
        expect(on.lines).toHaveLength(on.data.courses.length + on.data.oxbows.length)
        expect(run({ oxbows: false }).lines).toHaveLength(on.data.courses.length)
    })

    it('spreads the pens from the oldest course to the newest; an oxbow takes the pen of its course', () => {
        const { data, lines } = run({ penMode: 'multi', pens: [2, 5], generations: 4 })
        expect(lines.slice(0, 4).map((l) => l.pen)).toEqual([2, 2, 5, 5])
        data.oxbows.forEach((o, i) => expect(lines[4 + i].pen).toBe([2, 2, 5, 5][Math.min(o.course, 3)]))
    })

    it('gives the same river for the same seed and another for another seed', () => {
        expect(run().data).toEqual(run().data)
        expect(run({ seed: 0.77 }).data).not.toEqual(run().data)
    })
})

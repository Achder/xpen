import { describe, expect, it } from 'vitest'
import { optimize } from '../src/optimize'
import { penUpDistance } from '../src/stats'

function mulberry32(seed: number): () => number {
    let a = seed
    return () => {
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

describe('optimize', () => {
    it('plots pens in rising slot order, or penOrder first', () => {
        const g = [3, 1, 5, 2].map((pen, i) => ({ pen, points: [i * 10, 0, i * 10 + 5, 0] }))
        expect(optimize(g).map((l) => l.pen)).toEqual([1, 2, 3, 5])
        expect(optimize(g, { penOrder: [5, 1] }).map((l) => l.pen)).toEqual([5, 1, 2, 3])
    })

    it('orders_to_reduce_travel', () => {
        const rand = mulberry32(1)
        const g = Array.from({ length: 100 }, (_, i) => ({ pen: 1, points: [0, i * 2, 100, i * 2] }))
        for (let i = g.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1))
            ;[g[i], g[j]] = [g[j], g[i]]
        }
        const before = penUpDistance(g)
        const after = penUpDistance(optimize(g))
        expect(after).toBeLessThan(0.25 * before)
    })

    it('reverses_when_closer', () => {
        const r = optimize([
            { pen: 1, points: [0, 0, 10, 0] },
            { pen: 1, points: [20, 0, 11, 0] },
        ])
        expect(r).toEqual([
            { pen: 1, points: [0, 0, 10, 0] },
            { pen: 1, points: [11, 0, 20, 0] },
        ])
    })

    it('joins_touching_segments', () => {
        const r = optimize([
            { pen: 1, points: [0, 0, 10, 0] },
            { pen: 1, points: [10, 0, 10, 10] },
        ])
        expect(r).toEqual([{ pen: 1, points: [0, 0, 10, 0, 10, 10] }])
    })

    it('removes_reversed_duplicates', () => {
        const r = optimize([
            { pen: 1, points: [0, 0, 5, 5] },
            { pen: 1, points: [5, 5, 0, 0] },
        ])
        expect(r).toHaveLength(1)
    })

    it('groups_by_pen', () => {
        const r = optimize([
            { pen: 2, points: [0, 0, 1, 0] },
            { pen: 1, points: [50, 50, 60, 50] },
            { pen: 2, points: [20, 20, 30, 20] },
        ])
        expect(r.map((p) => p.pen)).toEqual([1, 2, 2])
    })

    it('keeps_dots', () => {
        const r = optimize([
            { pen: 1, points: [10, 0] },
            { pen: 1, points: [1, 0] },
            { pen: 1, points: [5, 0] },
        ])
        expect(r.map((p) => p.points)).toEqual([
            [1, 0],
            [5, 0],
            [10, 0],
        ])
    })

    it('does_not_mutate_input', () => {
        const g = [
            { pen: 1, points: [20, 0, 11, 0] },
            { pen: 1, points: [0, 0, 10, 0] },
        ]
        const copy = JSON.parse(JSON.stringify(g))
        optimize(g)
        expect(g).toEqual(copy)
    })

    it('optimizes_50k_dots_quickly', () => {
        const rand = mulberry32(42)
        const g = Array.from({ length: 50000 }, () => ({ pen: 1, points: [rand() * 200, rand() * 280] }))
        const t0 = performance.now()
        const r = optimize(g)
        const ms = performance.now() - t0
        console.log(`50k dots optimize: ${ms.toFixed(0)} ms`)
        expect(ms).toBeLessThan(3000)
        expect(r).toHaveLength(50000)
        expect(r.every((p) => p.points.length === 2)).toBe(true)
    })

    it('zero_length_input_becomes_dot', () => {
        expect(optimize([{ pen: 1, points: [3, 3, 3, 3] }])).toEqual([{ pen: 1, points: [3, 3] }])
    })
})

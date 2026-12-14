import { describe, expect, it } from 'vitest'
import { contours, cutByMask, smooth, type Field } from './contours'

function field(w: number, h: number, f: (x: number, y: number) => number): Field {
    const values = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) values[y * w + x] = f(x, y)
    return { w, h, values }
}

describe('contours', () => {
    it('draws closed rings around a cone', () => {
        const f = field(41, 41, (x, y) => Math.hypot(x - 20, y - 20))
        const lines = contours(f, 1)
        const rings = new Map<number, number[]>()
        for (const l of lines) {
            const level = Math.round(Math.hypot(l[0] - 20, l[1] - 20))
            if (level < 4 || level > 19) continue
            for (let i = 0; i < l.length; i += 2) {
                expect(Math.abs(Math.hypot(l[i] - 20, l[i + 1] - 20) - level)).toBeLessThan(0.05)
            }
            expect(l[0]).toBeCloseTo(l[l.length - 2], 3)
            expect(l[1]).toBeCloseTo(l[l.length - 1], 3)
            rings.set(level, l)
        }
        expect([...rings.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 4))
    })

    it('returns nothing for a constant field', () => {
        expect(
            contours(
                field(10, 10, () => 3),
                1
            )
        ).toEqual([])
    })

    it('draws vertical lines for a plane', () => {
        const lines = contours(
            field(6, 5, (x) => x),
            1
        )
        expect(lines).toHaveLength(5)
        const xs = lines.map((l) => l[0]).sort((a, b) => a - b)
        expect(xs).toEqual([1, 2, 3, 4, 5])
        for (const l of lines) {
            for (let i = 0; i < l.length; i += 2) expect(l[i]).toBeCloseTo(l[0], 6)
            const ys = [l[1], l[l.length - 1]].sort((a, b) => a - b)
            expect(ys).toEqual([0, 4])
        }
    })

    it('picks the saddle by the cell center', () => {
        const at = (lines: number[][], x: number, y: number) =>
            lines.some((l) => l.some((_, i) => i % 2 === 0 && Math.hypot(l[i] - x, l[i + 1] - y) < 1e-6))
        // a and c high, b and d low, level 0.5: the center (0.5) counts as high, so a and c are joined
        const joined = contours(
            field(2, 2, (x, y) => (x === y ? 0.6 : 0.4)),
            0.5
        )
        expect(joined).toHaveLength(2)
        expect(at(joined, 1, 0.5)).toBe(true)
        // the center is below the level: a and c are separate caps
        const apart = contours(
            field(2, 2, (x, y) => (x === y ? 0.9 : 0)),
            0.5
        )
        expect(apart).toHaveLength(2)
        expect(at(apart, 0, 0.4 / 0.9)).toBe(true)
        expect(at(apart, 1, 0.5)).toBe(false)
    })
})

describe('contours degenerate levels', () => {
    it('a single corner exactly at the level draws nothing', () => {
        const values = new Float32Array(9)
        values[4] = 1
        expect(contours({ w: 3, h: 3, values }, 1)).toEqual([])
    })

    it('a ridge exactly at the level draws no segment twice', () => {
        // column 1 is 1, the rest 0
        const values = new Float32Array(15)
        for (let y = 0; y < 5; y++) values[y * 3 + 1] = 1
        const lines = contours({ w: 3, h: 5, values }, 1)
        const seen = new Set<string>()
        for (const l of lines) {
            for (let i = 0; i + 3 < l.length; i += 2) {
                const a = `${l[i]},${l[i + 1]}`
                const b = `${l[i + 2]},${l[i + 3]}`
                const key = a < b ? `${a}|${b}` : `${b}|${a}`
                expect(seen.has(key)).toBe(false)
                seen.add(key)
            }
        }
    })
})

describe('smooth', () => {
    it('keeps a constant field', () => {
        const out = smooth(
            field(5, 4, () => 2),
            3
        )
        expect([...out.values]).toEqual(Array(20).fill(2))
    })
    it('passes 0 keeps the values', () => {
        const f = field(5, 4, (x, y) => x * y)
        const out = smooth(f, 0)
        expect([...out.values]).toEqual([...f.values])
    })
    it('blurs a spike', () => {
        const out = smooth(
            field(3, 3, (x, y) => (x === 1 && y === 1 ? 9 : 0)),
            1
        )
        expect(out.values[4]).toBeCloseTo(1, 5)
        expect(out.values[0]).toBeCloseTo(1, 5)
    })
})

describe('cutByMask', () => {
    it('splits a line where it passes through a square', () => {
        const inside = (x: number, y: number) => x >= 4 && x <= 6 && y >= -1 && y <= 1
        const pieces = cutByMask([[0, 0, 10, 0]], inside, 0.25)
        expect(pieces).toHaveLength(2)
        const [a, b] = pieces
        expect(a[0]).toBe(0)
        expect(b[b.length - 2]).toBe(10)
        const gap = b[0] - a[a.length - 2]
        expect(gap).toBeGreaterThanOrEqual(2)
        expect(gap).toBeLessThanOrEqual(2 + 2 * 0.25)
    })
    it('keeps lines that miss the mask and drops short pieces', () => {
        expect(cutByMask([[0, 0, 10, 0]], () => false, 0.25)).toEqual([[0, 0, 10, 0]])
        expect(cutByMask([[0, 0, 10, 0]], (x) => x > 0.1, 0.25)).toEqual([])
    })
})

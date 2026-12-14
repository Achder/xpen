import { describe, expect, it } from 'vitest'
import { getFont } from './fonts'
import { flattenCubic, flattenQuad, missingChars, textOutline } from './outline'

const quad = (t: number): [number, number] => [100 * t, 200 * t * (1 - t)]
const cubic = (t: number): [number, number] => {
    const u = 1 - t
    return [3 * u * t * t * 100 + t ** 3 * 100, 3 * u * u * t * 100 + 3 * u * t * t * 100]
}

// Finds the curve parameter nearest a point: coarse scan, then ternary search (x is flat at the cubic's ends, so
// bisection on x alone is ill-conditioned there).
function paramNear(curve: (t: number) => [number, number], p: number[]): number {
    const dist = (t: number) => Math.hypot(curve(t)[0] - p[0], curve(t)[1] - p[1])
    const n = 2000
    let best = 0
    for (let i = 1; i <= n; i++) if (dist(i / n) < dist(best / n)) best = i
    let lo = Math.max(0, (best - 1) / n)
    let hi = Math.min(1, (best + 1) / n)
    for (let i = 0; i < 100; i++) {
        const a = lo + (hi - lo) / 3
        const b = hi - (hi - lo) / 3
        if (dist(a) < dist(b)) hi = b
        else lo = a
    }
    return (lo + hi) / 2
}

function checkFlattened(curve: (t: number) => [number, number], start: [number, number], pts: number[][]) {
    expect(pts.length).toBeGreaterThan(2)
    let prev = start
    let prevT = 0
    for (const p of pts) {
        const t = paramNear(curve, p)
        expect(Math.hypot(p[0] - curve(t)[0], p[1] - curve(t)[1])).toBeLessThan(1e-9)
        const mid = curve((prevT + t) / 2)
        const chordMid = [(prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2]
        expect(Math.hypot(mid[0] - chordMid[0], mid[1] - chordMid[1])).toBeLessThanOrEqual(0.05)
        prev = [p[0], p[1]]
        prevT = t
    }
    expect(pts.at(-1)).toEqual([100, 0])
}

describe('flatten', () => {
    it('flattenQuad stays on the curve within tolerance', () => {
        checkFlattened(quad, [0, 0], flattenQuad([0, 0], [50, 100], [100, 0], 0.05))
    })

    it('flattenCubic stays on the curve within tolerance', () => {
        checkFlattened(cubic, [0, 0], flattenCubic([0, 0], [0, 100], [100, 100], [100, 0], 0.05))
    })

    it('a straight curve flattens to its end point', () => {
        expect(flattenQuad([0, 0], [5, 5], [10, 10], 0.05)).toEqual([[10, 10]])
    })
})

describe('textOutline', () => {
    const font = getFont('bebas-neue')

    it('centers horizontally and puts the baseline at the middle of ascender..descender', () => {
        const polys = textOutline(font, 'H', 0, 0, 100, 0)
        const half = font.getAdvanceWidth('H', 100) / 2
        const xs = polys.flatMap((p) => p.filter((_, i) => i % 2 === 0))
        const ys = polys.flatMap((p) => p.filter((_, i) => i % 2 === 1))
        expect(polys.length).toBeGreaterThan(0)
        expect(Math.max(...xs)).toBeLessThanOrEqual(half + 1e-9)
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(-half - 1e-9)
        expect(Math.abs(Math.max(...ys) - 30)).toBeLessThan(0.5)
        for (const p of polys) {
            expect(p.slice(0, 2)).toEqual(p.slice(-2))
        }
    })

    it('rotates about (x, y), clockwise on screen', () => {
        const polys = textOutline(font, 'H', 0, 0, 100, 90)
        const xs = polys.flatMap((p) => p.filter((_, i) => i % 2 === 0))
        expect(Math.abs(Math.min(...xs) - -30)).toBeLessThan(0.5)
    })

    it('missingChars lists distinct non-space characters without a glyph', () => {
        const missing = missingChars(font, 'Hé😀 😀')
        expect(missing).toContain('😀')
        expect(missing).not.toContain('H')
        expect(missing).not.toContain(' ')
        expect(missing.filter((c) => c === '😀')).toHaveLength(1)
    })
})

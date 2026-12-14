import { clipPolyline } from 'lineclip'
import { describe, expect, it } from 'vitest'
import { isDot, polylineLength, type Geometry, type Polyline, type Rect } from '@xpen/vector/geometry'
import { clipToRect } from '../src/clip'
import { collapseZeroLength } from '../src/points'

const RECT = { x: 0, y: 0, w: 20, h: 10 }

describe('clipToRect', () => {
    it('inside_untouched', () => {
        const g = [{ pen: 1, points: [1, 1, 5, 5, 10, 2] }]
        const r = clipToRect(g, RECT)
        expect(r.geometry).toEqual(g)
        expect(r.clippedLength).toBe(0)
    })

    it('crossing_line_is_cut', () => {
        const r = clipToRect([{ pen: 1, points: [-10, 5, 10, 5] }], RECT)
        expect(r.geometry).toEqual([{ pen: 1, points: [0, 5, 10, 5] }])
        expect(r.clippedLength).toBeCloseTo(10)
    })

    it('polyline_reentering_is_split_into_pieces', () => {
        const r = clipToRect([{ pen: 1, points: [2, 2, 30, 2, 30, 8, 2, 8] }], RECT)
        expect(r.geometry).toEqual([
            { pen: 1, points: [2, 2, 20, 2] },
            { pen: 1, points: [20, 8, 2, 8] },
        ])
        // input: 28 + 6 + 28 = 62; output: 18 + 18 = 36
        expect(r.clippedLength).toBeCloseTo(26)
    })

    it('dots_outside_dropped', () => {
        const r = clipToRect(
            [
                { pen: 1, points: [5, 5] },
                { pen: 1, points: [25, 5] },
            ],
            RECT
        )
        expect(r.geometry).toEqual([{ pen: 1, points: [5, 5] }])
    })

    it('dots_on_boundary_kept', () => {
        const r = clipToRect([{ pen: 1, points: [20, 10] }], RECT)
        expect(r.geometry).toHaveLength(1)
    })

    it('pen_preserved', () => {
        const r = clipToRect([{ pen: 3, points: [-10, 5, 10, 5] }], RECT)
        expect(r.geometry[0].pen).toBe(3)
    })

    it('empty_points_dropped', () => {
        const r = clipToRect([{ pen: 1, points: [] }], RECT)
        expect(r.geometry).toEqual([])
        expect(r.clippedLength).toBe(0)
    })

    it('graze_at_corner_emits_nothing', () => {
        const r = clipToRect([{ pen: 1, points: [-5, 5, 0, 0, 5, -5] }], RECT)
        expect(r.geometry).toEqual([])
    })

    it('segment_ending_on_edge_from_outside_emits_nothing', () => {
        const r = clipToRect([{ pen: 1, points: [-5, 0, 0, 0] }], RECT)
        expect(r.geometry).toEqual([])
    })

    it('zero_length_input_becomes_dot', () => {
        const r = clipToRect([{ pen: 2, points: [5, 5, 5, 5] }], RECT)
        expect(r.geometry).toEqual([{ pen: 2, points: [5, 5] }])
        expect(r.clippedLength).toBe(0)
    })

    it('zero_length_input_outside_dropped', () => {
        const r = clipToRect([{ pen: 1, points: [25, 5, 25, 5, 25, 5] }], RECT)
        expect(r.geometry).toEqual([])
    })
})

/** `clipToRect` before the all-inside fast path: the reference its output must match exactly. */
function clipToRectReference(g: Geometry, rect: Rect): { geometry: Geometry; clippedLength: number } {
    const xmin = rect.x
    const ymin = rect.y
    const xmax = rect.x + rect.w
    const ymax = rect.y + rect.h
    const out: Geometry = []
    for (const input of g) {
        if (input.points.length < 2) continue
        const p: Polyline = { pen: input.pen, points: collapseZeroLength(input.points) }
        if (isDot(p)) {
            const [x, y] = p.points
            if (x >= xmin && x <= xmax && y >= ymin && y <= ymax) out.push({ pen: p.pen, points: [x, y] })
            continue
        }
        const pairs: [number, number][] = []
        for (let i = 0; i + 1 < p.points.length; i += 2) pairs.push([p.points[i], p.points[i + 1]])
        for (const piece of clipPolyline(pairs, [xmin, ymin, xmax, ymax])) {
            const poly: Polyline = { pen: p.pen, points: piece.flatMap(([x, y]) => [x, y]) }
            if (polylineLength(poly.points) === 0) continue
            out.push(poly)
        }
    }
    const length = (geometry: Geometry) => geometry.reduce((n, l) => n + polylineLength(l.points), 0)
    return { geometry: out, clippedLength: Math.max(0, length(g) - length(out)) }
}

/** A small deterministic PRNG (mulberry32), so a failure can be replayed. */
function random(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

describe('clipToRect against the reference', () => {
    it('gives the same result for random polylines inside, outside and across the rectangle', () => {
        const rand = random(42)
        // Coordinates snap to a coarse grid now and then, so points land on the edges and repeat.
        const coord = (min: number, max: number) => {
            const v = min + rand() * (max - min)
            return rand() < 0.3 ? Math.round(v / 5) * 5 : v
        }
        for (let round = 0; round < 300; round++) {
            const g: Geometry = []
            for (let n = 0; n < 20; n++) {
                // Inside only, around the rectangle, or far outside.
                const [lo, hi] = [
                    [0, 20],
                    [-10, 30],
                    [40, 60],
                ][Math.floor(rand() * 3)]
                const count = rand() < 0.2 ? 1 : 1 + Math.floor(rand() * 8)
                const points: number[] = []
                for (let i = 0; i < count; i++) {
                    if (i > 0 && rand() < 0.2) points.push(points[points.length - 2], points[points.length - 1])
                    else points.push(coord(lo, hi), coord(lo, hi * 0.5))
                }
                // A few odd-length lists: the trailing value is ignored.
                if (rand() < 0.05) points.push(coord(lo, hi))
                g.push({ pen: 1 + Math.floor(rand() * 3), points })
            }
            expect(clipToRect(g, RECT)).toEqual(clipToRectReference(g, RECT))
        }
    })

    it('returns new point arrays for polylines kept whole', () => {
        const g = [{ pen: 1, points: [1, 1, 5, 5] }]
        expect(clipToRect(g, RECT).geometry[0].points).not.toBe(g[0].points)
    })
})

import { describe, expect, it } from 'vitest'
import { flattenEllipse, geometryBounds, isDot, polylineLength } from '../src/geometry'

describe('geometry', () => {
    it('dot_detection', () => {
        expect(isDot({ pen: 1, points: [1, 2] })).toBe(true)
        expect(isDot({ pen: 1, points: [1, 2, 3, 4] })).toBe(false)
    })

    it('length_of_l_shape', () => {
        expect(polylineLength([0, 0, 3, 0, 3, 4])).toBe(7)
    })

    it('bounds_of_geometry', () => {
        expect(
            geometryBounds([
                { pen: 1, points: [1, 2, 5, 3] },
                { pen: 1, points: [-2, 7, 0, 0] },
            ])
        ).toEqual({ x: -2, y: 0, w: 7, h: 7 })
        expect(geometryBounds([])).toBeNull()
    })

    it('flatten_circle_within_tolerance', () => {
        const p = flattenEllipse(0, 0, 50, 50, 0, 0.05)
        const n = p.length / 2
        expect(n).toBeGreaterThanOrEqual(8)
        expect(p[0]).toBeCloseTo(p[p.length - 2], 9)
        expect(p[1]).toBeCloseTo(p[p.length - 1], 9)
        for (let i = 0; i < n - 1; i++) {
            const mx = (p[2 * i] + p[2 * i + 2]) / 2
            const my = (p[2 * i + 1] + p[2 * i + 3]) / 2
            expect(Math.hypot(mx, my)).toBeGreaterThanOrEqual(50 - 0.05)
        }
    })

    it('flatten_rotated_ellipse', () => {
        const ring = flattenEllipse(0, 0, 10, 5, 90, 0.01)
        const b = geometryBounds([{ pen: 1, points: ring }])!
        const within = (actual: number, expected: number) => Math.abs(actual - expected) <= 0.01
        expect(within(b.x, -5)).toBe(true)
        expect(within(b.y, -10)).toBe(true)
        expect(within(b.w, 10)).toBe(true)
        expect(within(b.h, 20)).toBe(true)
        // direction: (rx, 0) maps to (0, rx) under y-down rotate(90), as in the SVG target
        expect(ring[0]).toBeCloseTo(0, 9)
        expect(ring[1]).toBeCloseTo(10, 9)
    })

    it('flatten_rotated_ellipse_off_centre_45deg', () => {
        const ring = flattenEllipse(100, 50, 10, 5, 45, 0.01)
        const k = Math.SQRT1_2
        expect(ring[0]).toBeCloseTo(100 + 10 * k, 9)
        expect(ring[1]).toBeCloseTo(50 + 10 * k, 9)
    })

    it('flatten_ellipse_rejects_bad_args', () => {
        expect(() => flattenEllipse(0, 0, 10, 5, 0, 0)).toThrow(RangeError)
        expect(() => flattenEllipse(0, 0, 10, 5, 0, -1)).toThrow(RangeError)
        expect(() => flattenEllipse(0, 0, 10, 5, 0, NaN)).toThrow(RangeError)
        expect(() => flattenEllipse(0, 0, -1, 5, 0, 0.1)).toThrow(RangeError)
        expect(() => flattenEllipse(0, 0, 10, -1, 0, 0.1)).toThrow(RangeError)
        expect(() => flattenEllipse(NaN, 0, 10, 5, 0, 0.1)).toThrow(RangeError)
        expect(() => flattenEllipse(0, 0, 10, 5, Infinity, 0.1)).toThrow(RangeError)
    })

    it('flatten_ellipse_caps_segments', () => {
        const ring = flattenEllipse(0, 0, 50, 50, 0, 1e-12)
        expect(ring.length / 2).toBeLessThanOrEqual(4097)
        expect(ring[0]).toBe(ring[ring.length - 2])
        expect(ring[1]).toBe(ring[ring.length - 1])
    })
})

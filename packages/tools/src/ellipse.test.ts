import { describe, expect, it } from 'vitest'
import { ELLIPSE_MAX_SEGMENT_MM, ELLIPSE_TOLERANCE_MM, ellipseOutline } from './ellipse'

describe('ellipseOutline', () => {
    it('returns null for degenerate or non-finite input', () => {
        expect(ellipseOutline(0, 0, 0, 5, 0)).toBeNull()
        expect(ellipseOutline(0, 0, 5, -1, 0)).toBeNull()
        expect(ellipseOutline(0, 0, NaN, 5, 0)).toBeNull()
        expect(ellipseOutline(Infinity, 0, 5, 5, 0)).toBeNull()
    })

    it('returns a closed ring otherwise', () => {
        const ring = ellipseOutline(0, 0, 10, 5, 0)!
        expect(ELLIPSE_TOLERANCE_MM).toBe(0.05)
        expect(ring.length).toBeGreaterThan(16)
        expect(ring.slice(0, 2)).toEqual(ring.slice(-2))
    })

    it('keeps every chord of a large ring under the max segment length', () => {
        const ring = ellipseOutline(100, 100, 200, 90, 30)!
        for (let i = 2; i < ring.length; i += 2) {
            const d = Math.hypot(ring[i] - ring[i - 2], ring[i + 1] - ring[i - 1])
            expect(d).toBeLessThanOrEqual(ELLIPSE_MAX_SEGMENT_MM)
        }
    })
})

import { describe, expect, it } from 'vitest'
import { computeStats, penUpDistance } from '../src/stats'

describe('computeStats', () => {
    it('stats_of_two_segments', () => {
        const g = [
            { pen: 1, points: [0, 0, 10, 0] },
            { pen: 1, points: [10, 5, 20, 5] },
        ]
        const s = computeStats(g, { speedMmPerS: 10, penLiftSeconds: 0.1 })
        expect(s.penDownMm).toBeCloseTo(20)
        expect(s.penUpMm).toBeCloseTo(5)
        expect(s.segments).toBe(2)
        expect(s.estimatedSeconds).toBeCloseTo(2.7)
    })

    it('pen_up_starts_from_start', () => {
        expect(penUpDistance([{ pen: 1, points: [3, 4, 5, 4] }])).toBeCloseTo(5)
        expect(penUpDistance([{ pen: 1, points: [3, 4, 5, 4] }], [3, 4])).toBeCloseTo(0)
        expect(penUpDistance([])).toBe(0)
    })
})

import { describe, expect, it } from 'vitest'
import { computeStats, moveSeconds, penUpDistance } from '../src/stats'

describe('moveSeconds', () => {
    it('follows_a_trapezoid_profile', () => {
        // Below v^2/a = 100 mm the move never reaches cruise speed.
        expect(moveSeconds(4, 400, 1600)).toBeCloseTo(0.1)
        expect(moveSeconds(100, 400, 1600)).toBeCloseTo(0.5)
        expect(moveSeconds(200, 400, 1600)).toBeCloseTo(0.75)
        expect(moveSeconds(0, 400, 1600)).toBe(0)
    })

    it('without_acceleration_runs_at_constant_speed', () => {
        expect(moveSeconds(200, 400, Infinity)).toBeCloseTo(0.5)
    })
})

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

    it('short_moves_cost_more_than_their_length', () => {
        // 100 moves of 1 mm never reach cruise speed: 100 x 2*sqrt(1/1600) = 5 s. One 100 mm move: 0.5 s.
        const timing = { speedMmPerS: 400, accelerationMmPerS2: 1600, penLiftSeconds: 0 }
        const steps: number[] = []
        for (let i = 0; i <= 100; i++) steps.push(i, 0)
        expect(computeStats([{ pen: 1, points: steps }], timing).estimatedSeconds).toBeCloseTo(5)
        expect(computeStats([{ pen: 1, points: [0, 0, 100, 0] }], timing).estimatedSeconds).toBeCloseTo(0.5)
    })

    it('pen_up_moves_and_lifts_are_timed', () => {
        const g = [
            { pen: 1, points: [0, 0, 100, 0] },
            { pen: 1, points: [100, 4, 0, 4] },
        ]
        const s = computeStats(g, { speedMmPerS: 400, accelerationMmPerS2: 1600, penLiftSeconds: 0.1 })
        // Two 100 mm pen-down moves (0.5 s each), one 4 mm pen-up move (0.1 s), two lifts.
        expect(s.estimatedSeconds).toBeCloseTo(0.5 + 0.5 + 0.1 + 0.2)
    })

    it('pen_selects_include_the_final_return', () => {
        const g = [
            { pen: 1, points: [0, 0, 10, 0] },
            { pen: 1, points: [10, 0, 20, 0] },
            { pen: 2, points: [20, 0, 30, 0] },
        ]
        const base = { speedMmPerS: 10, penLiftSeconds: 0 }
        const without = computeStats(g, base).estimatedSeconds
        // SP1, SP2 and the closing SP0.
        expect(computeStats(g, { ...base, penSelectSeconds: 1 }).estimatedSeconds).toBeCloseTo(without + 3)
    })

    it('pen_up_starts_from_start', () => {
        expect(penUpDistance([{ pen: 1, points: [3, 4, 5, 4] }])).toBeCloseTo(5)
        expect(penUpDistance([{ pen: 1, points: [3, 4, 5, 4] }], [3, 4])).toBeCloseTo(0)
        expect(penUpDistance([])).toBe(0)
    })
})

describe('computeStats pen-up speed', () => {
    it('times_pen_up_moves_at_their_own_speed', () => {
        const g = [{ pen: 1, points: [100, 0, 200, 0] }]
        const s = computeStats(g, { speedMmPerS: 100, penUpSpeedMmPerS: 400, penLiftSeconds: 0 })
        // 100 mm pen-up at 400 mm/s, 100 mm pen-down at 100 mm/s.
        expect(s.estimatedSeconds).toBeCloseTo(0.25 + 1)
    })
})

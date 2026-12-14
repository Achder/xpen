import { describe, expect, it } from 'vitest'
import { simplex3 } from './noise'

describe('simplex3', () => {
    // values captured from the homepage implementation
    it.each([
        [0.3, 0.7, 0.9, -0.08832941096515037],
        [12.5, -3.25, 0.8924, -0.7598948212392137],
        [0, 0, 0, -0.4121987641959113],
    ])('matches the homepage at (%d, %d, %d)', (x, y, z, expected) => {
        expect(simplex3(x, y, z)).toBeCloseTo(expected, 12)
    })
})

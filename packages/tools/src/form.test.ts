import { describe, expect, it } from 'vitest'
import { seesaw, stump } from './form'

describe('form', () => {
    it('seesaw', () => {
        expect(seesaw(0.2, 0)).toBe(1)
        expect(seesaw(0.2, 1)).toBeCloseTo(0.8, 10)
        expect(seesaw(-0.5, 0)).toBe(0.5)
        expect(seesaw(-0.5, 1)).toBe(1)
    })
    it('stump', () => {
        expect(stump(0)).toBe(0)
        expect(stump(1)).toBe(0)
        expect(stump(0.5)).toBe(1)
        expect(stump(0.25)).toBeCloseTo(1, 10)
    })
})

import { describe, expect, it } from 'vitest'
import { COLOR_SPACES, colorParams, colorRamp, linearGradient, mixN } from './mix'

const three = ['#ff0000', '#ff9500', '#007bff']

describe('mixN', () => {
    it('mixes in the given space', () => {
        expect(mixN(three, 0.25, 'lch')).toBe('#ff6500')
        expect(mixN(three, 0.25, 'hwb')).toBe('#ff4a00')
        expect(mixN(three, 0.5, 'lch')).toBe('#ff9500')
        expect(mixN(['#240042', '#380000'], 0.5, 'hwb')).toBe('#3d002c')
    })
    it('throws for no colours', () => {
        expect(() => mixN([], 0, 'lch')).toThrow('mixN requires at least one colour')
    })
})

describe('colorRamp', () => {
    it('samples a LUT and clamps', () => {
        const ramp = colorRamp(three, 'lch')
        expect(ramp(0)).toBe('#ff0000')
        expect(ramp(1)).toBe('#007bff')
        expect(ramp(-1)).toBe('#ff0000')
        expect(ramp(0.3)).toBe(mixN(three, Math.round(0.3 * 511) / 511, 'lch'))
    })
})

describe('linearGradient', () => {
    it('builds stops along the gradient line', () => {
        const g = linearGradient({ w: 100, h: 100 }, 0, ['#000000', '#ffffff'], 10)
        expect(g.stops).toHaveLength(10)
        expect(g.stops[0]).toEqual({ offset: 0, color: '#000000' })
        expect(g.x1).toBeCloseTo(0, 10)
        expect(g.x2).toBeCloseTo(100, 10)
    })
})

describe('colour params', () => {
    it('lists 16 spaces', () => {
        expect(COLOR_SPACES).toHaveLength(16)
        expect(COLOR_SPACES[0]).toEqual({ value: 'lch', label: 'LCH' })
        expect(COLOR_SPACES[7]).toEqual({ value: 'ictcp', label: 'ICtCp' })
    })
    it('colorParams', () => {
        const p = colorParams('oklch')
        expect(p.colorSpace.default).toBe('oklch')
    })
})

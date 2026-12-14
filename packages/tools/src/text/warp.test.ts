import { describe, expect, it } from 'vitest'
import { makeWarp, resample, warpLines, type WarpOptions } from './warp'

const none: WarpOptions = {
    width: 1,
    skew: 0,
    taper: 0,
    waveAmplitude: 0,
    waveLength: 50,
    bend: 0,
    rotation: 0,
    halfWidth: 50,
}

describe('makeWarp', () => {
    it('is the identity with no transforms, and straight', () => {
        const w = makeWarp(none)
        expect(w.straight).toBe(true)
        expect(w.warp(12, -3)).toEqual([12, -3])
    })

    it('skews the tops right for a positive angle', () => {
        const [x] = makeWarp({ ...none, skew: 45 }).warp(0, -10)
        expect(x).toBeCloseTo(10)
    })

    it('rotates clockwise (y down)', () => {
        const [x, y] = makeWarp({ ...none, rotation: 90 }).warp(10, 0)
        expect(x).toBeCloseTo(0)
        expect(y).toBeCloseTo(10)
    })

    it('bends the ends down for an arch and up for a smile, keeping the center', () => {
        const arch = makeWarp({ ...none, bend: 0.5 })
        expect(arch.straight).toBe(false)
        expect(arch.warp(0, 0)[1]).toBeCloseTo(0)
        expect(arch.warp(50, 0)[1]).toBeGreaterThan(5)
        expect(makeWarp({ ...none, bend: -0.5 }).warp(50, 0)[1]).toBeLessThan(-5)
    })

    it('keeps the arc length of the baseline when bending', () => {
        const w = makeWarp({ ...none, bend: 1 })
        // the full 180° arch: the ends lie on the diameter, 2r = 2 * 100 / pi apart
        const [x] = w.warp(50, 0)
        expect(x).toBeCloseTo(100 / Math.PI)
    })

    it('tapers: taller on the right for a positive taper', () => {
        const w = makeWarp({ ...none, taper: 0.5 })
        expect(Math.abs(w.warp(50, -10)[1])).toBeGreaterThan(Math.abs(w.warp(-50, -10)[1]))
    })
})

describe('resample', () => {
    it('splits long segments and keeps the ends', () => {
        const out = resample([0, 0, 2, 0], 0.5)
        expect(out).toEqual([0, 0, 0.5, 0, 1, 0, 1.5, 0, 2, 0])
    })
})

describe('warpLines', () => {
    it('resamples only for curved warps', () => {
        expect(warpLines([[0, 0, 10, 0]], makeWarp(none))[0]).toHaveLength(4)
        expect(warpLines([[0, 0, 10, 0]], makeWarp({ ...none, waveAmplitude: 2 }))[0].length).toBeGreaterThan(20)
    })
})

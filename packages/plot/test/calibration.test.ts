import { describe, expect, it } from 'vitest'
import { calibrationPlot, calibrationTargets, crosshairGeometry, verificationGeometry } from '../src/calibration'
import { PlotRequestError } from '../src/pipeline'
import { A4_LIMITS, SEKONIC_PROFILE } from './fixtures'

describe('calibration', () => {
    it('calibrationTargets on A4 limits', () => {
        expect(calibrationTargets(A4_LIMITS, 40)).toEqual([
            [1000, 1000],
            [10080, 1000],
            [1000, 6720],
        ])
    })

    it('crosshairGeometry draws cross lines then k squares', () => {
        const g = crosshairGeometry(
            [
                [1000, 1000],
                [10080, 1000],
                [1000, 6720],
            ],
            40
        )
        expect(g).toHaveLength(12)
        expect(g[0]).toEqual({ pen: 1, points: [800, 1000, 1200, 1000] })
        expect(g[1]).toEqual({ pen: 1, points: [1000, 800, 1000, 1200] })
        expect(g[2]).toEqual({ pen: 1, points: [1130, 1130, 1190, 1130, 1190, 1190, 1130, 1190, 1130, 1130] })
    })

    it('calibrationPlot encodes HPGL for the profile', () => {
        const p = calibrationPlot(SEKONIC_PROFILE, A4_LIMITS)
        expect(p.language).toBe('hpgl')
        expect(p.payload.startsWith('IN;')).toBe(true)
        expect(p.payload).toContain('PU800,1000;PD1200,1000;')
        expect(p.stats.segments).toBeGreaterThan(0)
    })

    it('calibrationPlot rejects a hard-clip rect too small for the inset', () => {
        expect(() => calibrationPlot(SEKONIC_PROFILE, { xmin: 0, ymin: 0, xmax: 2000, ymax: 2000 })).toThrow(
            PlotRequestError
        )
    })

    it('verificationGeometry lays out outline and two rulers', () => {
        const v = verificationGeometry({ x: 44, y: 25, w: 151, h: 247 })
        expect(v.rulerMm).toEqual({ h: 100, v: 100 })
        expect(v.geometry).toHaveLength(25)
        expect(v.geometry[0].points).toEqual([44, 25, 195, 25, 195, 272, 44, 272, 44, 25])
        expect(v.geometry[1].points).toEqual([54, 45, 154, 45])
        expect(v.geometry[2].points).toEqual([54, 45, 54, 50])
        expect(v.geometry[3].points).toEqual([64, 45, 64, 48])
        expect(v.geometry[13].points).toEqual([64, 55, 64, 155])
    })

    it('verificationGeometry shortens rulers in a small area and rejects a tiny one', () => {
        expect(verificationGeometry({ x: 0, y: 0, w: 75, h: 200 }).rulerMm.h).toBe(50)
        expect(() => verificationGeometry({ x: 0, y: 0, w: 25, h: 200 })).toThrow(RangeError)
    })
})

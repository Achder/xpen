import { describe, expect, it } from 'vitest'
import { validateLimits } from '../src/limits'
import { PlotRequestError, preparePlot } from '../src/pipeline'
import { A4_LIMITS, A4_MATRIX, A4_SHEET, SEKONIC_PROFILE } from './fixtures'

describe('validateLimits', () => {
    it('rejects NaN, infinite and inverted limits', () => {
        expect(() => validateLimits({ xmin: 0, ymin: 0, xmax: NaN, ymax: 1 })).toThrow(PlotRequestError)
        expect(() => validateLimits({ xmin: 10, ymin: 0, xmax: 10, ymax: 1 })).toThrow(PlotRequestError)
        expect(() => validateLimits({ xmin: 0, ymin: 0, xmax: 1, ymax: -Infinity })).toThrow(PlotRequestError)
        expect(() => validateLimits(A4_LIMITS)).not.toThrow()
    })

    it('is enforced by preparePlot', () => {
        expect(() =>
            preparePlot({
                geometry: [{ pen: 1, points: [30, 20, 100, 20] }],
                sheet: A4_SHEET,
                marginMm: 0,
                profile: SEKONIC_PROFILE,
                calibration: A4_MATRIX,
                limits: { ...A4_LIMITS, xmax: NaN },
            })
        ).toThrow(PlotRequestError)
    })
})

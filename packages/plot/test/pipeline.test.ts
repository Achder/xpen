import { describe, expect, it } from 'vitest'
import type { Geometry } from '@xpen/vector/geometry'
import { CalibrationError } from '../src/affine'
import { InvalidGeometryError } from '../src/encoders'
import { NothingToPlotError, PlotRequestError, preparePlot, type PlotRequest } from '../src/pipeline'
import { moveSeconds } from '../src/stats'
import { A4_LIMITS, A4_MATRIX, A4_SHEET, FULL_SHEET, SEKONIC_PROFILE } from './fixtures'

const line = (...points: number[]): Geometry => [{ pen: 1, points }]

const a4 = (geometry: Geometry, extra: Partial<PlotRequest> = {}): PlotRequest => ({
    geometry,
    sheet: A4_SHEET,
    marginMm: 0,
    profile: SEKONIC_PROFILE,
    calibration: A4_MATRIX,
    limits: A4_LIMITS,
    ...extra,
})

describe('preparePlot', () => {
    it('golden_rectangle_on_a4', () => {
        const r = preparePlot(a4(line(30, 20, 100, 20, 100, 60, 30, 60, 30, 20)))
        expect(r.payload).toBe('IN;SP1;PU10680,7680;PD10680,4880,9080,4880,9080,7680,10680,7680;PU;SP0;')
        expect(r.stats.penDownMm).toBeCloseTo(220)
        expect(r.clipped.sheetMm).toBeCloseTo(0)
        expect(r.clipped.deviceMm).toBeCloseTo(0)
        expect(r.language).toBe('hpgl')
    })

    it('device_clip_reports_length', () => {
        const r = preparePlot(a4(line(10, 100, 50, 100)))
        expect(r.clipped.deviceMm).toBeCloseTo(19)
        expect(r.device).toHaveLength(1)
        // The clipped segment spans sheet x=29..50 (device y 7720..6880); the optimizer starts it at the end nearer the origin (x=50).
        const ys = r.device[0].points.filter((_, i) => i % 2 === 1).sort((a, b) => a - b)
        expect(ys[0]).toBeCloseTo(6880)
        expect(ys[1]).toBeCloseTo(7720)
        expect(r.payload).toBe('IN;SP1;PU7480,6880;PD7480,7720;PU;SP0;')
    })

    it('margin_clips_on_sheet', () => {
        const r = preparePlot({
            ...a4(line(1, 100, 100, 100), { marginMm: 5 }),
            calibration: FULL_SHEET.matrix,
            limits: FULL_SHEET.limits,
        })
        expect(r.clipped.sheetMm).toBeCloseTo(4)
        expect(r.clipped.deviceMm).toBeCloseTo(0)
    })

    it('throws_when_everything_is_clipped', () => {
        expect(() => preparePlot(a4(line(0, 100, 20, 100)))).toThrow(NothingToPlotError)
        expect(() => preparePlot(a4([]))).toThrow(NothingToPlotError)
    })

    it('speed_is_clamped', () => {
        const r = preparePlot(a4(line(30, 20, 100, 20), { speed: 99 }))
        expect(r.payload).toContain('VS40;')
    })

    it('omits_speed_when_not_given', () => {
        expect(preparePlot(a4(line(30, 20, 100, 20))).payload).not.toContain('VS')
    })

    it('uses_the_profile_default_speed_when_not_given', () => {
        const profile = { ...SEKONIC_PROFILE, speed: { ...SEKONIC_PROFILE.speed!, default: 10 } }
        expect(preparePlot(a4(line(30, 20, 100, 20), { profile })).payload).toContain('VS10;')
        expect(preparePlot(a4(line(30, 20, 100, 20), { profile, speed: 25 })).payload).toContain('VS25;')
    })

    it('stats_ignore_speed_when_not_settable', () => {
        const profile = { ...SEKONIC_PROFILE, capabilities: { ...SEKONIC_PROFILE.capabilities, speed: false } }
        const g = line(30, 20, 100, 20)
        const slow = preparePlot(a4(g, { profile, speed: 5 }))
        const max = preparePlot(a4(g, { profile }))
        expect(slow.payload).not.toContain('VS')
        expect(slow.stats.estimatedSeconds).toBeCloseTo(max.stats.estimatedSeconds, 9)
        // Max speed 40 cm/s = 400 mm/s.
        const { penDownMm, penUpMm, segments } = max.stats
        expect(max.stats.estimatedSeconds).toBeCloseTo((penDownMm + penUpMm) / 400 + segments * 0.1, 9)
    })

    it('estimate_uses_profile_timing', () => {
        const timing = { accelerationMmPerS2: 1600, penLiftSeconds: 0.1, penSelectSeconds: 1 }
        const r = preparePlot(a4(line(30, 20, 100, 20), { profile: { ...SEKONIC_PROFILE, timing }, speed: 10 }))
        const { penDownMm, penUpMm } = r.stats
        // Pen-up move at the max (400 mm/s), the 70 mm line at VS10 (100 mm/s), one lift, SP1 and SP0.
        const expected = moveSeconds(penUpMm, 400, 1600) + moveSeconds(penDownMm, 100, 1600) + 0.1 + 2
        expect(r.stats.estimatedSeconds).toBeCloseTo(expected, 9)
    })

    it('optimize_false_keeps_order', () => {
        const g: Geometry = [
            { pen: 1, points: [40, 20, 50, 20] },
            { pen: 1, points: [150, 200, 160, 200] },
        ]
        const kept = preparePlot(a4(g, { optimize: false })).device.map((p) => p.points)
        expect(kept).toEqual([
            [11480 - 40 * 20, 8880 - 40 * 40, 11480 - 40 * 20, 8880 - 40 * 50],
            [11480 - 40 * 200, 8880 - 40 * 150, 11480 - 40 * 200, 8880 - 40 * 160],
        ])
        const opt = preparePlot(a4(g)).device.map((p) => p.points)
        expect(opt[0]).toEqual([11480 - 40 * 200, 8880 - 40 * 160, 11480 - 40 * 200, 8880 - 40 * 150])
    })
})

describe('preparePlot input validation', () => {
    const ok = line(30, 20, 100, 20)

    it('rejects_nan_margin', () => {
        expect(() => preparePlot(a4(line(100, 100, 230, 100), { marginMm: NaN }))).toThrow(PlotRequestError)
    })

    it('rejects_negative_margin', () => {
        expect(() => preparePlot(a4(line(100, 100, 230, 100), { marginMm: -20 }))).toThrow(PlotRequestError)
    })

    it('rejects_margin_that_leaves_no_sheet', () => {
        expect(() => preparePlot(a4(ok, { marginMm: 105 }))).toThrow(PlotRequestError)
    })

    it('rejects_bad_sheet', () => {
        expect(() => preparePlot(a4(ok, { sheet: { w: NaN, h: 297 } }))).toThrow(PlotRequestError)
        expect(() => preparePlot(a4(ok, { sheet: { w: 210, h: 0 } }))).toThrow(PlotRequestError)
        expect(() => preparePlot(a4(ok, { sheet: { w: 210, h: Infinity } }))).toThrow(PlotRequestError)
    })

    it('rejects_singular_calibration', () => {
        expect(() => preparePlot(a4(ok, { calibration: [0, 0, 0, 0, 5, 5] }))).toThrow(CalibrationError)
        expect(() => preparePlot(a4(ok, { calibration: [0, 0, 0, 0, 5, 5] }))).toThrow(/singular matrix/)
        // Without optimize nothing inverts the matrix, so only the up-front check catches it.
        expect(() => preparePlot(a4(ok, { calibration: [0, 0, 0, 0, 5, 5], optimize: false }))).toThrow(
            /singular matrix/
        )
    })

    it('rejects_non_finite_calibration', () => {
        expect(() => preparePlot(a4(ok, { calibration: [0, -40, 40, NaN, -400, 8880] }))).toThrow(PlotRequestError)
    })

    it('errors_have_names', () => {
        expect(new PlotRequestError('x').name).toBe('PlotRequestError')
        expect(new PlotRequestError('x')).toBeInstanceOf(RangeError)
        expect(new NothingToPlotError('x').name).toBe('NothingToPlotError')
    })

    it('rejects_nan_coordinate_with_input_index', () => {
        const g: Geometry = [ok[0], { pen: 1, points: [40, 20, NaN, 20] }]
        expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
        expect(() => preparePlot(a4(g))).toThrow(/polyline 1/)
    })

    it('rejects_infinite_coordinate_with_input_index', () => {
        const g: Geometry = [ok[0], { pen: 1, points: [40, 20, Infinity, 20] }]
        expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
        expect(() => preparePlot(a4(g))).toThrow(/polyline 1/)
    })

    it('rejects_nan_dot_with_input_index', () => {
        const g: Geometry = [ok[0], { pen: 1, points: [NaN, 20] }]
        expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
        expect(() => preparePlot(a4(g))).toThrow(/polyline 1/)
    })

    it('rejects_malformed_point_lists', () => {
        for (const points of [[], [40], [40, 20, 50]]) {
            const g: Geometry = [ok[0], { pen: 1, points }]
            expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
            expect(() => preparePlot(a4(g))).toThrow(/polyline 1/)
        }
    })

    it('rejects_nan_speed', () => {
        expect(() => preparePlot(a4(ok, { speed: NaN }))).toThrow(PlotRequestError)
        expect(() => preparePlot(a4(ok, { speed: Infinity }))).toThrow(PlotRequestError)
    })

    it('rejects_pen_beyond_profile', () => {
        expect(SEKONIC_PROFILE.pens).toBe(1)
        const g: Geometry = [ok[0], { pen: 2, points: [40, 20, 50, 20] }]
        expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
        expect(() => preparePlot(a4(g))).toThrow(/polyline 1.*pen 2/)
    })

    it('rejects_pen_zero', () => {
        const g: Geometry = [{ pen: 0, points: [40, 20, 50, 20] }]
        expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
        expect(() => preparePlot(a4(g))).toThrow(/polyline 0.*pen 0/)
    })

    it('rejects_fractional_pen', () => {
        const g: Geometry = [{ pen: 1.5, points: [40, 20, 50, 20] }]
        expect(() => preparePlot(a4(g))).toThrow(InvalidGeometryError)
    })
})

describe('preparePlot zero-length input', () => {
    it('plots_zero_length_input_as_dot', () => {
        const r = preparePlot(a4(line(100, 100, 100, 100)))
        expect(r.payload).toContain('PD;PU;')
        expect(r.payload).toBe('IN;SP1;PU7480,4880;PD;PU;PU;SP0;')
    })

    it('plots_zero_length_input_as_dot_without_optimize', () => {
        expect(preparePlot(a4(line(100, 100, 100, 100), { optimize: false })).payload).toContain('PD;PU;')
    })
})

describe('preparePlot simplification', () => {
    // Dense vertices make the plot serial-bound and slow it below the set speed; see SIMPLIFY_UNITS.
    const arc = (steps: number): number[] => {
        const pts: number[] = []
        for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI
            pts.push(100 + 40 * Math.cos(a), 100 + 40 * Math.sin(a))
        }
        return pts
    }

    it('drops collinear vertices', () => {
        const pts: number[] = []
        for (let i = 0; i <= 500; i++) pts.push(30 + i * 0.1, 50)
        for (const optimize of [undefined, false] as const) {
            const r = preparePlot(a4(line(...pts), { optimize }))
            expect(r.device[0].points).toHaveLength(4)
        }
    })

    it('keeps a dense curve within one device unit', () => {
        const pts = arc(4000)
        const out = preparePlot(a4(line(...pts), { optimize: false })).device[0].points
        expect(out.length).toBeLessThan(pts.length / 10)
        // The arc ends (angles 0 and pi) are kept, so the centre is their midpoint; radius 40 mm = 1600 units.
        const n = out.length
        const [cx, cy] = [(out[0] + out[n - 2]) / 2, (out[1] + out[n - 1]) / 2]
        for (let i = 0; i + 3 < n; i += 2) {
            expect(Math.hypot(out[i] - cx, out[i + 1] - cy)).toBeCloseTo(1600, 6)
            // Largest gap between a chord and the arc (sagitta).
            const half = Math.hypot(out[i + 2] - out[i], out[i + 3] - out[i + 1]) / 2
            expect(1600 - Math.sqrt(1600 ** 2 - half ** 2)).toBeLessThanOrEqual(1)
        }
    })
})

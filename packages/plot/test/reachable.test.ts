import { describe, expect, it } from 'vitest'
import { multiply, type Matrix } from '../src/affine'
import { sheetToDevice } from '../src/frames'
import { reachablePolygon, reachableRect } from '../src/reachable'
import { A4_LIMITS, A4_MATRIX, A4_SHEET } from './fixtures'

describe('reachable', () => {
    it('reference_reachable_rect', () => {
        const r = reachableRect(A4_LIMITS, A4_MATRIX, A4_SHEET, 0)!
        expect(r.x).toBeCloseTo(29, 6)
        expect(r.y).toBeCloseTo(10, 6)
        expect(r.w).toBeCloseTo(181, 6)
        expect(r.h).toBeCloseTo(277, 6)
    })

    it('margin_insets_sheet_side', () => {
        const r = reachableRect(A4_LIMITS, A4_MATRIX, A4_SHEET, 5)!
        expect(r.x).toBeCloseTo(29, 6)
        expect(r.y).toBeCloseTo(10, 6)
        expect(r.w).toBeCloseTo(176, 6)
        expect(r.h).toBeCloseTo(277, 6)
    })

    it('polygon_has_four_corners_in_sheet_mm', () => {
        const p = reachablePolygon(A4_LIMITS, A4_MATRIX, A4_SHEET)
        expect(p).toHaveLength(8)
        const pts: [number, number][] = []
        for (let i = 0; i < 8; i += 2) pts.push([p[i], p[i + 1]])
        expect(pts.some(([x, y]) => Math.abs(x - 222) < 1e-6 && Math.abs(y - 287) < 1e-6)).toBe(true)
    })

    it('slightly_rotated_calibration_stays_inside', () => {
        const a = (0.5 * Math.PI) / 180
        const cx = 105
        const cy = 148.5
        const c = Math.cos(a)
        const s = Math.sin(a)
        // rotate about the sheet centre, in registration mm (centre is (105, 148.5) there too)
        const rot: Matrix = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]
        const m = multiply(A4_MATRIX, rot)
        const r = reachableRect(A4_LIMITS, m, A4_SHEET, 0)!
        expect(r).not.toBeNull()
        const d = sheetToDevice(m, A4_SHEET.h)
        const tol = 1e-6
        for (const [x, y] of [
            [r.x, r.y],
            [r.x + r.w, r.y],
            [r.x, r.y + r.h],
            [r.x + r.w, r.y + r.h],
        ]) {
            const u = d[0] * x + d[2] * y + d[4]
            const v = d[1] * x + d[3] * y + d[5]
            expect(u).toBeGreaterThanOrEqual(A4_LIMITS.xmin - tol)
            expect(u).toBeLessThanOrEqual(A4_LIMITS.xmax + tol)
            expect(v).toBeGreaterThanOrEqual(A4_LIMITS.ymin - tol)
            expect(v).toBeLessThanOrEqual(A4_LIMITS.ymax + tol)
        }
    })

    it('unreachable_sheet_returns_null', () => {
        const far: Matrix = [0, -40, 40, 0, 100000, 100000]
        expect(reachableRect(A4_LIMITS, far, A4_SHEET, 0)).toBeNull()
    })
})

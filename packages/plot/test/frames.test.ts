import { describe, expect, it } from 'vitest'
import { apply } from '../src/affine'
import { sheetToDevice, sheetToRegistration } from '../src/frames'
import { A4_MATRIX, A4_SHEET } from './fixtures'

describe('frames', () => {
    it('sheet_to_registration_flips_y', () => {
        expect(apply(sheetToRegistration(A4_SHEET.h), 29, 287)).toEqual([29, 10])
    })

    it('sheet_to_device_maps_sheet_corner', () => {
        const [x, y] = apply(sheetToDevice(A4_MATRIX, A4_SHEET.h), 29, 287)
        expect(x).toBeCloseTo(0, 9)
        expect(y).toBeCloseTo(7720, 9)
    })
})

import { describe, expect, it } from 'vitest'
import type { Geometry } from '../src/geometry'
import { packGeometry, packedBuffers, unpackGeometry } from '../src/packed'

const sample: Geometry = [
    { pen: 1, points: [0.1, 0.2, 10.123456789012345, 20, -3, 1e-300] },
    { pen: 3, points: [5, 6] },
    { pen: 2, points: [] },
    { pen: 1, points: [1 / 3, 2 / 3, -0, 8] },
]

describe('packed geometry', () => {
    it('round_trip_is_exact', () => {
        expect(unpackGeometry(packGeometry(sample))).toEqual(sample)
    })

    it('round_trip_of_empty_geometry', () => {
        const packed = packGeometry([])
        expect(packed.ends).toHaveLength(0)
        expect(unpackGeometry(packed)).toEqual([])
    })

    it('rejects_a_pen_that_does_not_fit_a_byte', () => {
        for (const pen of [256, -1, 1.5, NaN]) {
            expect(() => packGeometry([{ pen, points: [0, 0, 1, 1] }])).toThrow(/Pen/)
        }
        expect([...packGeometry([{ pen: 255, points: [0, 0] }]).pens]).toEqual([255])
    })

    it('ends_index_just_after_each_polyline', () => {
        const packed = packGeometry(sample)
        expect([...packed.ends]).toEqual([6, 8, 8, 12])
        expect([...packed.pens]).toEqual([1, 3, 2, 1])
        expect(packed.points).toHaveLength(12)
    })

    it('unpack_adds_the_offset_to_x_and_y', () => {
        const packed = packGeometry([
            { pen: 1, points: [1, 2, 3, 4] },
            { pen: 2, points: [5, 6] },
        ])
        expect(unpackGeometry(packed, 10, 20)).toEqual([
            { pen: 1, points: [11, 22, 13, 24] },
            { pen: 2, points: [15, 26] },
        ])
    })

    it('buffers_are_the_three_arrays', () => {
        const packed = packGeometry(sample)
        expect(packedBuffers(packed)).toEqual([packed.points.buffer, packed.ends.buffer, packed.pens.buffer])
    })
})

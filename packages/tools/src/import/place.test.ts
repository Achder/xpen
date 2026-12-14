import { geometryBounds, type Geometry } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { placeDrawing, type Placement } from './place'

const rect: Geometry = [{ pen: 2, points: [5, 5, 25, 5, 25, 15, 5, 15, 5, 5] }]
const frame = { w: 100, h: 100 }
const base: Placement = { fit: 'fit', scalePct: 100, rotation: 0, align: 'center' }

function bounds(g: Geometry) {
    const b = geometryBounds(g)
    if (!b) throw new Error('no geometry')
    return b
}

describe('placeDrawing', () => {
    it('fits to the frame and centres', () => {
        const b = bounds(placeDrawing(rect, base, frame))
        expect(b.x).toBeCloseTo(0, 9)
        expect(b.y).toBeCloseTo(25, 9)
        expect(b.w).toBeCloseTo(100, 9)
        expect(b.h).toBeCloseTo(50, 9)
    })

    it('keeps actual size at top-left', () => {
        const b = bounds(placeDrawing(rect, { ...base, fit: 'actual', align: 'top-left' }, frame))
        expect(b).toEqual({ x: 0, y: 0, w: 20, h: 10 })
    })

    it('scales by percent and aligns bottom-right', () => {
        const b = bounds(placeDrawing(rect, { ...base, fit: 'scale', scalePct: 50, align: 'bottom-right' }, frame))
        expect(b.x).toBeCloseTo(90, 9)
        expect(b.y).toBeCloseTo(95, 9)
        expect(b.w).toBeCloseTo(10, 9)
        expect(b.h).toBeCloseTo(5, 9)
    })

    it('rotates 90 degrees, swapping width and height', () => {
        const b = bounds(placeDrawing(rect, { ...base, fit: 'actual', rotation: 90 }, frame))
        expect(b.w).toBeCloseTo(10, 9)
        expect(b.h).toBeCloseTo(20, 9)
    })

    it('rotates clockwise on screen', () => {
        const g: Geometry = [{ pen: 1, points: [0, 0, 10, 0] }]
        const out = placeDrawing(g, { ...base, fit: 'actual', rotation: 90, align: 'top-left' }, frame)
        // the +x end now points down
        expect(out[0].points[0]).toBeCloseTo(0, 9)
        expect(out[0].points[1]).toBeCloseTo(0, 9)
        expect(out[0].points[2]).toBeCloseTo(0, 9)
        expect(out[0].points[3]).toBeCloseTo(10, 9)
    })

    it('preserves pens', () => {
        expect(placeDrawing(rect, base, frame)[0].pen).toBe(2)
    })

    it('returns [] for empty geometry', () => {
        expect(placeDrawing([], base, frame)).toEqual([])
    })

    it('puts a single dot at the frame centre under fit', () => {
        const out = placeDrawing([{ pen: 1, points: [7, 3] }], base, frame)
        expect(out[0].points[0]).toBeCloseTo(50, 9)
        expect(out[0].points[1]).toBeCloseTo(50, 9)
    })
})

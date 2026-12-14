import { describe, expect, it } from 'vitest'
import { DATA_ZOOM, MAX_TILES, lonLatToWorld, makeView, tilesFor, viewToWorld, worldToView } from './geo'

const MARIENPLATZ = { lon: 11.5755, lat: 48.1374 }
const FRAME = { w: 100, h: 150 }

describe('city geo', () => {
    it('maps lon/lat to normalized web mercator', () => {
        expect(lonLatToWorld(0, 0)).toEqual({ x: 0.5, y: 0.5 })
        const p = lonLatToWorld(MARIENPLATZ.lon, MARIENPLATZ.lat)
        const n = 2 ** DATA_ZOOM
        expect(Math.floor(p.x * n)).toBe(8718)
        expect(Math.floor(p.y * n)).toBe(5685)
    })

    it('round-trips view coordinates', () => {
        for (const rot of [0, 37]) {
            const v = makeView(MARIENPLATZ, 16, 0, 0, rot, FRAME)
            const w = viewToWorld(v, 0.3, 0.7)
            const r = worldToView(v, w.x, w.y)
            expect(r.u).toBeCloseTo(0.3, 6)
            expect(r.t).toBeCloseTo(0.7, 6)
        }
    })

    it('sizes the view from zoom and frame', () => {
        const v = makeView(MARIENPLATZ, 16, 0, 0, 0, FRAME)
        expect(v.w).toBeCloseTo(2 / 65536, 12)
        expect(v.h).toBeCloseTo(1.5 * v.w, 12)
    })

    it('pans along the rotated page axes', () => {
        const base = makeView(MARIENPLATZ, 16, 0, 0, 90, FRAME)
        const moved = makeView(MARIENPLATZ, 16, 100, 0, 90, FRAME)
        expect(moved.cy).toBeGreaterThan(base.cy)
        expect(moved.cx).toBeCloseTo(base.cx, 9)
        const up = makeView(MARIENPLATZ, 16, 0, 100, 0, FRAME)
        expect(up.cy).toBeLessThan(base.cy)
    })

    it('lists covering tiles', () => {
        const p = lonLatToWorld(MARIENPLATZ.lon, MARIENPLATZ.lat)
        const close = tilesFor(makeView(MARIENPLATZ, 16, 0, 0, 37, FRAME))
        expect(close.length).toBeLessThanOrEqual(4)
        expect(close.some((t) => t.x === 8718 && t.y === 5685)).toBe(true)
        expect(p.x).toBeGreaterThan(0)
        const wide = tilesFor(makeView(MARIENPLATZ, 14, 0, 0, 37, FRAME))
        expect(wide.length).toBeLessThanOrEqual(MAX_TILES)
    })
})

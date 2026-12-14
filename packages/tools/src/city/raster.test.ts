import { describe, expect, it } from 'vitest'
import { heightAt, rasterize, type Shape } from './raster'

const sq = (a: number, b: number) => [a, a, b, a, b, b, a, b]
const count = (cells: Float32Array, v: number) => cells.reduce((n, c) => n + (c === v ? 1 : 0), 0)

describe('rasterize', () => {
    it('fills exactly the inner cells of a square', () => {
        const g = rasterize([{ rings: [sq(0.25, 0.75)], height: 20 }], 8, 8)
        expect(count(g.cells, 20)).toBe(16)
        expect(count(g.cells, 0)).toBe(48)
        expect(g.cells[2 * 8 + 2]).toBe(20)
        expect(g.cells[5 * 8 + 5]).toBe(20)
        expect(g.cells[1 * 8 + 2]).toBe(0)
    })

    it('treats inner rings as holes', () => {
        const g = rasterize([{ rings: [sq(0.25, 0.75), sq(0.375, 0.625)], height: 20 }], 8, 8)
        expect(count(g.cells, 20)).toBe(12)
        for (const [x, y] of [
            [3, 3],
            [4, 3],
            [3, 4],
            [4, 4],
        ])
            expect(g.cells[y * 8 + x]).toBe(0)
    })

    it('takes the max over overlapping shapes', () => {
        const shapes: Shape[] = [
            { rings: [sq(0.25, 0.75)], height: 10 },
            { rings: [sq(0.5, 1)], height: 30 },
        ]
        const g = rasterize(shapes, 8, 8)
        expect(g.cells[5 * 8 + 5]).toBe(30)
        expect(g.cells[2 * 8 + 2]).toBe(10)
        const twice = rasterize([shapes[0], shapes[0]], 8, 8)
        expect(count(twice.cells, 10)).toBe(16)
        expect(count(twice.cells, 20)).toBe(0)
    })

    it('handles shapes partly outside 0..1', () => {
        const g = rasterize([{ rings: [sq(-0.5, 0.5)], height: 5 }], 8, 8)
        expect(count(g.cells, 5)).toBe(16)
        expect(() => rasterize([{ rings: [sq(-5, 5)], height: 5 }], 4, 4)).not.toThrow()
    })
})

describe('heightAt', () => {
    it('samples the nearest cell and is 0 outside', () => {
        const g = rasterize([{ rings: [sq(0.25, 0.75)], height: 20 }], 8, 8)
        expect(heightAt(g, 0.5, 0.5)).toBe(20)
        expect(heightAt(g, 0.1, 0.1)).toBe(0)
        expect(heightAt(g, -0.1, 0.5)).toBe(0)
        expect(heightAt(g, 0.5, 1.2)).toBe(0)
        expect(heightAt(g, 1, 1)).toBe(0)
    })
})

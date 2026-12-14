import { expect, test } from 'vitest'
import { fitViewBox, studioViewBox } from './viewport'

test('fits a tall viewBox into a square box, centred horizontally', () => {
    expect(fitViewBox([0, 0, 100, 200], 400, 400)).toEqual({ scale: 2, offsetX: 100, offsetY: 0 })
})

test('a viewBox with a negative origin shifts the offset', () => {
    // mm −10 lands where mm 0 did before; mm 0 is 20 px further right.
    expect(fitViewBox([-10, 0, 100, 200], 400, 400)).toEqual({ scale: 2, offsetX: 120, offsetY: 0 })
})

test('a wide viewBox is centred vertically', () => {
    expect(fitViewBox([0, -5, 200, 100], 400, 400)).toEqual({ scale: 2, offsetX: 0, offsetY: 110 })
})

test('an empty box gives a zero scale, not NaN', () => {
    expect(fitViewBox([0, 0, 100, 100], 0, 0).scale).toBe(0)
})

test('studio viewBox is the paper padded 10 mm without a reachable polygon', () => {
    expect(studioViewBox({ w: 210, h: 297 }, null)).toEqual([-10, -10, 230, 317])
})

test('studio viewBox spans paper and reachable polygon', () => {
    expect(studioViewBox({ w: 210, h: 297 }, [-5, 0, 220, 0, 220, 280, -5, 280])).toEqual([-15, -10, 245, 317])
})

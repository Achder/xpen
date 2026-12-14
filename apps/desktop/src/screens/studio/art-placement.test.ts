import { expect, test } from 'vitest'
import { artPlacement } from './art-placement'

const frame = { x: 10, y: 20, w: 100, h: 50 }

test('line art translates to the frame origin without a clip', () => {
    expect(artPlacement('lineArt', frame, 2, { x: 5, y: 7 })).toEqual({ clip: null, transform: [2, 0, 0, 2, 25, 47] })
})

test('color clips to the frame and translates to its origin', () => {
    expect(artPlacement('color', frame, 2, { x: 5, y: 7 })).toEqual({
        clip: { x: 25, y: 47, w: 200, h: 100 },
        transform: [2, 0, 0, 2, 25, 47],
    })
})

test('color clips to a frame-local rect when given one', () => {
    expect(artPlacement('color', frame, 2, { x: 5, y: 7 }, { x: 5, y: 5, w: 90, h: 40 }).clip).toEqual({
        x: 35,
        y: 57,
        w: 180,
        h: 80,
    })
})

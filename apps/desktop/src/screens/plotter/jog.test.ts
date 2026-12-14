import { expect, test } from 'vitest'
import type { Matrix } from '@xpen/plot'
import { jogDelta } from './jog'

const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]

test('jogDelta device frame', () => {
    expect(jogDelta('right', 1, 40, null)).toEqual({ dx: 40, dy: 0 })
    expect(jogDelta('left', 1, 40, null)).toEqual({ dx: -40, dy: 0 })
    expect(jogDelta('up', 10, 40, null)).toEqual({ dx: 0, dy: 400 })
    expect(jogDelta('down', 0.1, 40, null)).toEqual({ dx: 0, dy: -4 })
})

test('jogDelta paper axes on the A4 calibration', () => {
    const f = { calibration: A4_MATRIX, sheetH: 297 }
    expect(jogDelta('right', 1, 40, f)).toEqual({ dx: 0, dy: -40 })
    expect(jogDelta('left', 1, 40, f)).toEqual({ dx: 0, dy: 40 })
    expect(jogDelta('up', 1, 40, f)).toEqual({ dx: 40, dy: 0 })
    expect(jogDelta('down', 1, 40, f)).toEqual({ dx: -40, dy: 0 })
})

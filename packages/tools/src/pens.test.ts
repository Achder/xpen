import { describe, expect, it } from 'vitest'
import { PEN_SLOTS, isPenSlot, spreadPen } from './pens'

const spread = (list: number[], n: number) => Array.from({ length: n }, (_, i) => spreadPen(list, i, n))

describe('spreadPen', () => {
    it('repeats each pen when there are more items than pens', () => {
        expect(spread([1, 2, 3, 4], 8)).toEqual([1, 1, 2, 2, 3, 3, 4, 4])
    })
    it('skips pens when there are more pens than items', () => {
        expect(spread([1, 2, 3, 4, 5], 3)).toEqual([1, 2, 4])
    })
    it('uses the only pen everywhere and the first pen for one item', () => {
        expect(spread([6], 10)).toEqual(Array(10).fill(6))
        expect(spreadPen([3, 4, 5], 0, 1)).toBe(3)
    })
})

describe('isPenSlot', () => {
    it('accepts integers 1..8 only', () => {
        expect(PEN_SLOTS).toBe(8)
        expect([1, 8].every(isPenSlot)).toBe(true)
        expect([0, 9, 2.5, '3', null].some(isPenSlot)).toBe(false)
    })
})

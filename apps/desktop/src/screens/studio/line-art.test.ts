import { describe, expect, it } from 'vitest'
import { lineArtGeometry, sameLineArt, type LineArtInputs } from './line-art'
import type { AnyTool } from './prepare-runner'

const tool = {
    params: { size: { kind: 'number', label: 'Size', min: 0, max: 10, step: 1, default: 1 } },
} as unknown as AnyTool
const data = {}
const inputs = (size: number): LineArtInputs => ({ tool, data, params: { size }, w: 100, h: 100 })

describe('sameLineArt', () => {
    // Otherwise the hook that keeps the earlier inputs would set state on every render.
    it('counts a NaN param as unchanged', () => {
        expect(sameLineArt(inputs(NaN), inputs(NaN))).toBe(true)
        expect(sameLineArt(inputs(NaN), inputs(1))).toBe(false)
    })
})

describe('lineArtGeometry', () => {
    it("clips to the tool's clipRect in place of the frame", () => {
        const wide = {
            params: {},
            lineArt: () => [{ pen: 1, points: [0, 50, 100, 50] }],
            clipRect: () => ({ x: 10, y: 10, w: 80, h: 80 }),
        } as unknown as AnyTool
        const g = lineArtGeometry(wide, {}, { w: 100, h: 100 }, undefined)
        expect(Array.from(g.points)).toEqual([10, 50, 90, 50])
    })
})

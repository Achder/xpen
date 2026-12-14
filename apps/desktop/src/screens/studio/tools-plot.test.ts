import { preparePlot, type Matrix } from '@xpen/plot'
import { defaultParams, tools } from '@xpen/tools'
import { unpackGeometry } from '@xpen/vector/packed'
import { expect, test } from 'vitest'
import { fakeProfile } from '../../test/fake-client'
import { lineArtGeometry } from './line-art'

const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]
const SHEET = { w: 210, h: 297 }
const MARGIN = 15
const FRAME = { x: MARGIN, y: MARGIN, w: SHEET.w - 2 * MARGIN, h: SHEET.h - 2 * MARGIN }
const LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }

test('the A4 frame is 180 x 267 mm at (15, 15)', () => {
    expect(FRAME).toEqual({ x: 15, y: 15, w: 180, h: 267 })
})

// Import and City draw nothing until the user opens a file or types an address.
const NEEDS_INPUT = new Set(['import', 'city'])

test.each(tools.filter((t) => !NEEDS_INPUT.has(t.id)).map((t) => [t.name, t] as const))(
    '%s plots with its default params',
    async (_name, tool) => {
        const params = defaultParams(tool.params)
        const ctx = { frame: { w: FRAME.w, h: FRAME.h } }
        const data = await tool.prepare?.(params, ctx)
        // Like the app: the worker's line-art step, then Plot adds the frame origin.
        const geometry = unpackGeometry(lineArtGeometry(tool, params, ctx.frame, data), FRAME.x, FRAME.y)
        // Part of the frame lies in the unreachable strip, so a device clip is expected; the sheet clip must not be.
        const result = preparePlot({
            geometry,
            sheet: SHEET,
            marginMm: MARGIN,
            profile: fakeProfile(),
            calibration: A4_MATRIX,
            limits: LIMITS,
        })
        expect(result.stats.penDownMm).toBeGreaterThan(0)
        expect(result.clipped.sheetMm).toBeLessThan(0.05)
    },
    60_000
)

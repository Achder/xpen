import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it, vi } from 'vitest'
import { draftPrepare } from '../draft'
import { computeDisplacement } from './field'
import { gridTool } from './grid'
import { visibleParams } from '../params'
import { tools } from '../registry'

// counts the noise computations; the real function still runs
vi.mock('./field', async (importOriginal) => {
    const field = await importOriginal<typeof import('./field')>()
    return { ...field, computeDisplacement: vi.fn(field.computeDisplacement) }
})

type Params = Parameters<typeof gridTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(gridTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 150 }

describe('grid noise cache', () => {
    it('keeps a draft field and a full field, so a drag on a param that is not noise computes no noise', () => {
        // a seed no other test uses, so nothing is cached yet
        const p = defaults({ seed: 0.1234 })
        const ctx = { frame }
        vi.mocked(computeDisplacement).mockClear()
        for (const xOffset of [0, 0.01, 0.02]) {
            const q = { ...p, xOffset }
            draftPrepare(() => gridTool.prepare!(q, ctx))
            gridTool.prepare!(q, ctx)
        }
        const octaves = vi.mocked(computeDisplacement).mock.calls.map((c) => c[3])
        // the draft leaves out fine octaves, so the two fields differ, and each is computed once
        expect(octaves).toHaveLength(2)
        expect(octaves[0]).toBeLessThan(octaves[1]!)
    })
})

describe('computeDisplacement', () => {
    it('keeps the recorded field', () => {
        const noise = {
            xShapes: 4,
            yShapes: 3,
            noiseFreq: 0.78821,
            lacunarity: 2.231,
            gain: 0.357,
            time: 0.8924,
            seed: 0.4242,
            octaves: 13,
        }
        // recorded from the seam-free simplex3 (radius² 0.5); the homepage field used the 0.6 kernels, which have seams
        const expected = [
            -0.512693763, -0.00357261836, -0.200795487, -0.0368480347, 0.0882081464, -0.0402275659, 0.306060165,
            -0.00998868514, -0.03994615, 0.294341624, -0.111407652, 0.385956585, 0.199688926, 0.112840511, 0.352917135,
            0.065397948, 0.050836917, 0.220821768, 0.00778382691, 0.41601634, -0.0731379613, 0.255815476, -0.0733236149,
            -0.00430717692,
        ]
        const out = computeDisplacement(noise, 0, 3)
        expect(out).toHaveLength(expected.length)
        expected.forEach((v, i) => expect(out[i]).toBeCloseTo(v, 6))
    })
})

describe('gridTool', () => {
    it('is registered first', () => {
        expect(tools[0].id).toBe('grid')
        expect(gridTool.id).toBe('grid')
        expect(gridTool.name).toBe('Grid')
        expect(gridTool.worker).toBe(true)
    })

    describe('line art', () => {
        // the plain grid; Fill has its own tests
        const run = (p: Params, fill = false) => {
            const q = { ...p, fill }
            return gridTool.lineArt(q, { frame }, gridTool.prepare!(q, { frame }) as any)
        }
        const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)

        it('Fill (default on) hides what folded rows in front cover', () => {
            expect(defaults().fill).toBe(true)
            const p = defaults({ xShapes: 40, yShapes: 60, yStrokeWidth: 0.1 })
            const filled = run(p, true)
            expect(length(filled)).toBeGreaterThan(0)
            expect(length(filled)).toBeLessThan(length(run(p)) - 1)
            expect(filled.every(({ points }) => points.every(Number.isFinite))).toBe(true)
        })

        it('Fill keeps a grid without folds whole and joins its column pieces', () => {
            const p = defaults({ xShapes: 10, yShapes: 12, yStrokeWidth: 0.1, xAmp: 0, yAmp: 0 })
            const filled = run(p, true)
            const plain = run(p)
            // only gaps of a mask pixel at most, where a column piece meets the front band at a T-joint
            expect(Math.abs(length(filled) - length(plain))).toBeLessThan(length(plain) * 0.001)
            // 12 rows + 10 columns, some joined end to start: never one piece per cell
            expect(filled.length).toBeLessThanOrEqual(plain.length)
        })

        it('draws only rows while the column stroke width is 0', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3 }))
            expect(g).toHaveLength(3)
            for (const line of g) {
                expect(line.pen).toBe(1)
                expect(Array.isArray(line.points)).toBe(true)
                expect(line.points).toHaveLength(8)
            }
        })

        it('adds columns when yStrokeWidth > 0', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3, yStrokeWidth: 0.1 }))
            expect(g).toHaveLength(7)
            expect(g.slice(3).every((l) => l.points.length === 6)).toBe(true)
        })

        it('never emits single-point lines when a direction has one shape', () => {
            // One column: every row is a single point; one row: every column is.
            const oneColumn = run(defaults({ xShapes: 1, yShapes: 3, yStrokeWidth: 0.1 }))
            expect(oneColumn).toHaveLength(1)
            expect(oneColumn[0].points).toHaveLength(6)
            const oneRow = run(defaults({ xShapes: 4, yShapes: 1, yStrokeWidth: 0.1 }))
            expect(oneRow).toHaveLength(1)
            expect(oneRow[0].points).toHaveLength(8)
        })

        it('omits rows when xStrokeWidth is 0', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3, xStrokeWidth: 0, yStrokeWidth: 0.1 }))
            expect(g).toHaveLength(4)
        })

        it('places an undisplaced grid on the frame', () => {
            const g = run(defaults({ xShapes: 4, yShapes: 3, scale: 1, xAmp: 0, yAmp: 0, xOffset: 0, yOffset: 0 }))
            expect(g[1].points[0]).toBeCloseTo(0)
            expect(g[1].points[1]).toBeCloseTo(50)
        })
    })

    describe('color', () => {
        it('draws a gradient background, then rows and columns', () => {
            const calls: { kind: string; args: unknown[] }[] = []
            const target = {
                rect: (...args: unknown[]) => calls.push({ kind: 'rect', args }),
                path: (...args: unknown[]) => calls.push({ kind: 'path', args }),
                ellipse: () => {},
                text: () => {},
            } as unknown as VectorTarget
            const p = defaults({ xShapes: 4, yShapes: 3 })
            gridTool.color!(target, p, { frame }, gridTool.prepare!(p, { frame }) as any)

            expect(calls.map((c) => c.kind)).toEqual(['rect', 'path', 'path'])
            const [x, y, w, h, style] = calls[0].args as [number, number, number, number, Style]
            expect([x, y, w, h]).toEqual([0, 0, 100, 150])
            expect(style.fill).toMatchObject({
                stops: [
                    { offset: 0, color: '#3d0000' },
                    { offset: 1, color: '#1b0029' },
                ],
            })
            expect((calls[1].args[2] as Style).strokeWidth).toBeCloseTo(0.159)
            expect((calls[1].args[0] as unknown[]).length).toBe(3)
            expect((calls[2].args[0] as unknown[]).length).toBe(4)
        })
    })

    describe('messages', () => {
        it('warns when both stroke widths are 0', () => {
            const p = defaults({ xStrokeWidth: 0, yStrokeWidth: 0 })
            expect(gridTool.messages!(p, undefined as any)).toEqual(['Both stroke widths are 0 — nothing to draw.'])
        })
        it('is quiet otherwise', () => {
            expect(gridTool.messages!(defaults(), undefined as any)).toEqual([])
        })
    })
})

describe('gridTool pen visibility', () => {
    const shown = (over: Record<string, unknown>) =>
        visibleParams(gridTool.params, defaults({ penMode: 'multi', ...over } as never), 'lineArt')
    it('shows a direction pen only when that direction draws lines', () => {
        expect(shown({ xStrokeWidth: 0.2, yStrokeWidth: 0 })).toContain('rowPen')
        expect(shown({ xStrokeWidth: 0.2, yStrokeWidth: 0 })).not.toContain('columnPen')
        expect(shown({ xStrokeWidth: 0, yStrokeWidth: 0.2 })).toContain('columnPen')
        expect(shown({ xStrokeWidth: 0, yStrokeWidth: 0.2 })).not.toContain('rowPen')
    })
})

describe('gridTool pens', () => {
    const run = (over: Record<string, unknown>) => {
        const p = defaults({ xShapes: 12, yShapes: 12, penMode: 'multi', rowPen: 2, columnPen: 3, ...over } as never)
        const { prepare } = gridTool
        const data = prepare!(p, { frame })
        return gridTool.lineArt(p, { frame }, data as never)
    }
    const pens = (g: { pen: number }[]) => new Set(g.map((l) => l.pen))

    it('draws rows and columns on their own pens, filled or not', () => {
        for (const fill of [false, true]) {
            expect(pens(run({ fill, xStrokeWidth: 0.2, yStrokeWidth: 0.2 }))).toEqual(new Set([2, 3]))
            expect(pens(run({ fill, xStrokeWidth: 0.2, yStrokeWidth: 0 }))).toEqual(new Set([2]))
            expect(pens(run({ fill, xStrokeWidth: 0, yStrokeWidth: 0.2 }))).toEqual(new Set([3]))
        }
    })

    it('in single mode rows and columns share a pen', () => {
        expect(pens(run({ penMode: 'single', fill: true, xStrokeWidth: 0.2, yStrokeWidth: 0.2 }))).toEqual(new Set([1]))
    })
})

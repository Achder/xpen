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
        const p = defaults({ seed: 0.1234, octaves: 13 })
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
    it.each(['waves', 'rings'])('%s ignores hidden noise settings and stays finite at the center', (pattern) => {
        const p = defaults({ pattern, xShapes: 10, yShapes: 10 })
        const field = computeDisplacement(p, 0, p.yShapes)
        expect(computeDisplacement({ ...p, seed: 0.9, octaves: 16, gain: 1, lacunarity: 5 }, 0, p.yShapes)).toEqual(
            field
        )
        expect(computeDisplacement({ ...p, time: p.time + 0.1 }, 0, p.yShapes)).not.toEqual(field)
        for (const patternStretch of [0.25, 4]) {
            expect(Array.from(computeDisplacement({ ...p, patternStretch }, 0, p.yShapes)).every(Number.isFinite)).toBe(
                true
            )
        }
        if (pattern === 'rings') expect(Array.from(field.slice(110, 112))).toEqual([0, 0])
    })

    it('wave variation is reproducible and responds to amount, scale, and seed', () => {
        const p = defaults({ pattern: 'waves', waveVariation: 60, variationScale: 1.5, xShapes: 24, yShapes: 20 })
        const field = computeDisplacement(p, 0, p.yShapes)
        expect(computeDisplacement(p, 0, p.yShapes)).toEqual(field)
        for (const over of [{ waveVariation: 0 }, { variationScale: 3 }, { seed: 0.8 }]) {
            expect(computeDisplacement({ ...p, ...over }, 0, p.yShapes)).not.toEqual(field)
        }
        expect(Array.from(field).every((v) => Number.isFinite(v) && Math.abs(v) <= 0.5)).toBe(true)
        expect(computeDisplacement(p, 7, 12)).toEqual(field.slice(7 * p.xShapes * 2, 12 * p.xShapes * 2))
    })

    it('zero wave variation preserves the regular wave formula', () => {
        const p = defaults({ pattern: 'waves', waveVariation: 0, patternStretch: 1, xShapes: 10, yShapes: 8 })
        const field = computeDisplacement(p, 0, p.yShapes)
        for (let y = 0; y < p.yShapes; y++) {
            for (let x = 0; x < p.xShapes; x++) {
                const k = (y * p.xShapes + x) * 2
                expect(field[k]).toBe(
                    Math.fround(0.5 * Math.sin(2 * Math.PI * ((y / p.yShapes) * p.noiseFreq + p.time)))
                )
                expect(field[k + 1]).toBe(
                    Math.fround(0.5 * Math.sin(2 * Math.PI * ((x / p.xShapes) * p.noiseFreq + p.time)))
                )
            }
        }
        expect(computeDisplacement({ ...p, seed: 0.8, variationScale: 4 }, 0, p.yShapes)).toEqual(field)
    })

    it('small wave variation changes remain continuous', () => {
        const p = defaults({ pattern: 'waves', waveVariation: 50, variationScale: 1.5, xShapes: 20, yShapes: 20 })
        const before = computeDisplacement(p, 0, p.yShapes)
        for (const over of [{ waveVariation: 50.01 }, { variationScale: 1.5001 }, { time: p.time + 0.0001 }]) {
            const after = computeDisplacement({ ...p, ...over }, 0, p.yShapes)
            expect(Math.max(...after.map((v, i) => Math.abs(v - before[i])))).toBeLessThan(0.005)
        }
    })

    it('wave detail adds to the existing pattern with a linear strength control', () => {
        const p = defaults({ pattern: 'waves', waveVariation: 21, xShapes: 80, yShapes: 80 })
        const base = computeDisplacement(p, 0, p.yShapes)
        const half = computeDisplacement({ ...p, waveDetail: 50 }, 0, p.yShapes)
        const full = computeDisplacement({ ...p, waveDetail: 100 }, 0, p.yShapes)
        expect(full).not.toEqual(base)
        half.forEach((v, i) => expect(v).toBeCloseTo((base[i] + full[i]) / 2, 6))
        expect(
            computeDisplacement(
                { ...p, waveDetail: 0, waveDetailLayers: 6, waveDetailFrequency: 4, waveDetailPersistence: 0.8 },
                0,
                p.yShapes
            )
        ).toEqual(base)
    })

    it('wave detail layers are seeded, additive, and independent of wave variation', () => {
        const p = defaults({ pattern: 'waves', waveVariation: 0, waveDetail: 60, xShapes: 80, yShapes: 80 })
        const field = computeDisplacement(p, 0, p.yShapes)
        expect(computeDisplacement(p, 0, p.yShapes)).toEqual(field)
        expect(computeDisplacement(p, 3, 10)).toEqual(field.slice(3 * p.xShapes * 2, 10 * p.xShapes * 2))
        for (const over of [
            { waveDetailLayers: 1 },
            { waveDetailFrequency: 3 },
            { waveDetailPersistence: 0.7 },
            { seed: 0.8 },
        ]) {
            expect(computeDisplacement({ ...p, ...over }, 0, p.yShapes)).not.toEqual(field)
        }
        expect(computeDisplacement({ ...p, waveDetailLayers: 6, waveDetailPersistence: 0 }, 0, p.yShapes)).toEqual(
            computeDisplacement({ ...p, waveDetailLayers: 1, waveDetailPersistence: 0 }, 0, p.yShapes)
        )
        for (const pattern of ['noise', 'rings']) {
            expect(computeDisplacement({ ...p, pattern }, 0, p.yShapes)).toEqual(
                computeDisplacement({ ...p, pattern, waveDetail: 0 }, 0, p.yShapes)
            )
        }
    })

    it('wave detail fades smoothly at the grid sampling limit and is identical across draft octave budgets', () => {
        const p = defaults({
            pattern: 'waves',
            waveDetail: 100,
            waveDetailLayers: 6,
            noiseFreq: 2,
            waveDetailFrequency: 4,
            xShapes: 16,
            yShapes: 16,
        })
        const base = computeDisplacement({ ...p, waveDetail: 0 }, 0, p.yShapes)
        expect(computeDisplacement(p, 0, p.yShapes)).toEqual(base)
        const nearLimit = computeDisplacement({ ...p, waveDetailFrequency: 3.9999 }, 0, p.yShapes)
        expect(Math.max(...nearLimit.map((v, i) => Math.abs(v - base[i])))).toBeLessThan(0.0001)
        const fine = { ...p, xShapes: 80, yShapes: 80, waveDetailFrequency: 2 }
        expect(computeDisplacement(fine, 0, fine.yShapes, 1)).toEqual(computeDisplacement(fine, 0, fine.yShapes, 16))
    })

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

        it('each pattern and stretch setting changes the geometry', () => {
            const p = defaults({ xShapes: 15, yShapes: 13 })
            const noise = run(p)
            const waves = run({ ...p, pattern: 'waves' })
            const rings = run({ ...p, pattern: 'rings' })
            expect(waves).not.toEqual(noise)
            expect(rings).not.toEqual(noise)
            expect(waves).not.toEqual(rings)
            for (const pattern of ['noise', 'waves', 'rings']) {
                expect(run({ ...p, pattern, patternStretch: 2 })).not.toEqual(run({ ...p, pattern }))
                const flat = run({ ...p, pattern, distortion: 0 })
                expect(flat).toEqual(run({ ...p, xAmp: 0, yAmp: 0 }))
            }
        })

        it('bend direction rotates the displacement in millimeters, not the grid', () => {
            const p = defaults({ xShapes: 9, yShapes: 7 })
            const base = run({ ...p, distortion: 0 })
            const original = run(p)
            const rotated = run({ ...p, bendAngle: 90 })
            original.forEach((line, i) => {
                for (let j = 0; j < line.points.length; j += 2) {
                    const dx = line.points[j] - base[i].points[j]
                    const dy = line.points[j + 1] - base[i].points[j + 1]
                    expect(rotated[i].points[j] - base[i].points[j]).toBeCloseTo(-dy, 4)
                    expect(rotated[i].points[j + 1] - base[i].points[j + 1]).toBeCloseTo(dx, 4)
                }
            })
        })

        it('edge falloff concentrates bends while preserving held boundaries', () => {
            const p = defaults({ xShapes: 9, yShapes: 9 })
            const base = run({ ...p, distortion: 0 })
            const broad = run({ ...p, edgeFalloff: 0.25 })
            const focused = run({ ...p, edgeFalloff: 4 })
            const distance = (g: ReturnType<typeof run>, row: number, x: number) =>
                Math.hypot(
                    g[row].points[x * 2] - base[row].points[x * 2],
                    g[row].points[x * 2 + 1] - base[row].points[x * 2 + 1]
                )
            expect(distance(focused, 2, 2)).toBeLessThan(distance(broad, 2, 2))
            expect(distance(focused, 4, 4)).toBeCloseTo(distance(broad, 4, 4), 4)
            expect(focused[0]).toEqual(base[0])
            expect(focused[8]).toEqual(base[8])
            expect(run({ ...p, pinEdges: false, edgeFalloff: 4 })).toEqual(
                run({ ...p, pinEdges: false, edgeFalloff: 0.25 })
            )
        })

        it('zero distortion produces a straight grid regardless of the noise settings', () => {
            const p = defaults({ xShapes: 9, yShapes: 7, distortion: 0 })
            expect(run(p)).toEqual(run({ ...p, xAmp: 0, yAmp: 0 }))
            expect(run({ ...p, time: 1.8, seed: 0.9, gain: 1 })).toEqual(run(p))
        })

        it('changes distortion linearly without changing the pattern', () => {
            const p = defaults({ xShapes: 9, yShapes: 7 })
            const straight = run({ ...p, distortion: 0 })
            const half = run({ ...p, distortion: 50 })
            const full = run({ ...p, distortion: 100 })
            half.forEach((line, i) =>
                line.points.forEach((v, j) => {
                    expect(v).toBeCloseTo((straight[i].points[j] + full[i].points[j]) / 2, 4)
                })
            )
        })

        it('holds every outer sample in place across changes to the noise', () => {
            const p = defaults({ xShapes: 9, yShapes: 7, distortion: 100, pinEdges: true })
            const straight = run({ ...p, distortion: 0 })
            for (const noise of [{}, { time: 1.5, seed: 0.9, noiseFreq: 3 }]) {
                const bent = run({ ...p, ...noise })
                bent.forEach((line, y) =>
                    line.points.forEach((v, j) => {
                        const x = Math.floor(j / 2)
                        if (y === 0 || y === p.yShapes - 1 || x === 0 || x === p.xShapes - 1) {
                            expect(v).toBe(straight[y].points[j])
                        }
                    })
                )
                expect(bent[3].points[8]).not.toBe(straight[3].points[8])
            }
        })

        it('full distortion with free edges retains the original warp', () => {
            const p = defaults({ xShapes: 4, yShapes: 3, distortion: 100, pinEdges: false })
            const field = computeDisplacement(p, 0, p.yShapes)
            const result = run(p)
            result.forEach((line, y) => {
                for (let x = 0; x < p.xShapes; x++) {
                    const k = (y * p.xShapes + x) * 2
                    expect(line.points[x * 2]).toBeCloseTo(
                        ((x / p.xShapes) * frame.w + field[k] * p.xAmp * frame.w - frame.w / 2) * p.scale + frame.w / 2,
                        4
                    )
                    expect(line.points[x * 2 + 1]).toBeCloseTo(
                        ((y / p.yShapes) * frame.h + field[k + 1] * p.yAmp * frame.h - frame.h / 2) * p.scale +
                            frame.h / 2,
                        4
                    )
                }
            })
        })

        it('Fill (default on) hides what folded rows in front cover', () => {
            expect(defaults().fill).toBe(true)
            const p = defaults({ xShapes: 40, yShapes: 60, yStrokeWidth: 0.1, distortion: 100, pinEdges: false })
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

        it.each([false, true])('Fill preserves dense vertical strokes (draft=%s)', (draft) => {
            // Every band is shorter than the 0.5 mm minimum, but each complete column is long.
            const p = defaults({
                xShapes: 8,
                yShapes: 371,
                xStrokeWidth: 0,
                yStrokeWidth: 0.1,
                distortion: 0,
                fill: true,
            })
            const data = draft
                ? draftPrepare(() => gridTool.prepare!(p, { frame })).value
                : gridTool.prepare!(p, { frame })
            const filled = gridTool.lineArt(p, { frame }, data as any)
            const plain = run(p)
            expect(filled).toHaveLength(p.xShapes)
            expect(Math.abs(length(filled) - length(plain))).toBeLessThan(length(plain) * 0.01)
            for (const line of filled) {
                expect(polylineLength(line.points)).toBeGreaterThan(frame.h * p.scale * 0.98)
                const xs = line.points.filter((_, i) => i % 2 === 0)
                expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.001)
            }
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

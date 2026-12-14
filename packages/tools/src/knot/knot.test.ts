import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { knotCurves, knotData, knotTool } from './knot'

type Params = Parameters<typeof knotTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(knotTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 140 }
const a4 = { w: 210, h: 297 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const art = (p: Params) => knotTool.lineArt(p, { frame }, knotData(p, frame))

describe('knotTool', () => {
    it('same params give the same line art', () => {
        const p = defaults({ rings: 80, sides: 8 })
        expect(art(p)).toEqual(art(p))
    })

    it('culls about half of the quads', () => {
        const p = defaults({ rings: 120, sides: 12 })
        const faces = knotData(p, frame).depth.length
        const quads = 120 * 12
        expect(faces).toBeGreaterThan(quads * 0.4)
        expect(faces).toBeLessThan(quads * 0.6)
    })

    it('a link has one curve per shared factor of p and q', () => {
        expect(knotCurves(defaults({ p: 2, q: 4 }))).toHaveLength(2)
        expect(knotCurves(defaults({ p: 3, q: 0 }))).toHaveLength(3)
        expect(knotCurves(defaults({ p: 2, q: 3 }))).toHaveLength(1)
    })

    it('Fill hides the strands behind a crossing', () => {
        const p = defaults({ p: 2, q: 3, pitch: 0, rings: 160, sides: 10 })
        const filled = length(art(p))
        const plain = length(art({ ...p, fill: false }))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(plain * 0.97)
    })

    it('Fill keeps the edges between neighbouring faces when nothing overlaps', () => {
        // a plain torus seen from above: no face hides another, so only edge flicker could lose length
        for (const lines of ['rings', 'lengthwise', 'both'] as const) {
            const p = defaults({ p: 1, q: 0, pitch: 0, perspective: 0, rings: 120, sides: 12, lines })
            const filled = length(art(p))
            const plain = length(art({ ...p, fill: false }))
            expect(filled).toBeGreaterThan(plain * 0.97)
        }
    })

    it('extremes give finite line art', () => {
        const cases: Partial<Params>[] = [
            { rings: 12, sides: 3, tubeRadius: 0.01 },
            { rings: 400, sides: 48, tubeRadius: 0.4, fill: false },
            { p: 12, q: 12, minor: 1 },
            { p: 1, q: 0, minor: 0.05 },
            { curve: 'lissajous', freqA: 12, freqB: 1, freqC: 12, phase: 360 },
            { curve: 'lissajous', freqA: 1, freqB: 1, freqC: 1, phase: 0 },
            { twist: -12, bulge: 0.9, bulgeWaves: 40, lines: 'grid', gridStep: 16 },
            { pitch: 90, perspective: 1, scale: 2, yaw: 360, roll: 360 },
            { pitch: -90, perspective: 0, scale: 0.1, lines: 'both' },
        ]
        for (const over of cases) {
            const p = defaults({ rings: 120, sides: 8, ...over })
            const g = art(p)
            for (const { points } of g) expect(points.every(Number.isFinite)).toBe(true)
        }
    })

    it('color: background, then shaded faces with strokes, no NaN', () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        const p = defaults({ rings: 60, sides: 8 })
        knotTool.color!(target, p, { frame }, knotData(p, frame))
        expect(calls[0].kind).toBe('rect')
        const paths = calls.slice(1)
        expect(paths.length).toBeGreaterThan(100)
        expect(paths.every((c) => c.kind === 'path')).toBe(true)
        for (const c of paths) {
            for (const line of c.args[0] as ArrayLike<number>[])
                expect(Array.from(line).every(Number.isFinite)).toBe(true)
            const color = (c.style.fill ?? c.style.stroke) as string
            expect(color).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    it('hidden lines do not leak through cracks between faces as short dashes', () => {
        // dense rings, tube passing over itself: lines behind once showed through gaps between the face fills
        const p = defaults({ rings: 600, scale: 1.4, pitch: 40 })
        const visible = knotTool.lineArt(p, { frame: a4 }, knotData(p, a4))
        const short = visible.filter((l) => polylineLength(l.points) < 2).length
        expect(visible.length).toBeGreaterThan(0)
        expect(short).toBeLessThan(40)
    })
})

describe('knotTool pens', () => {
    const pens = (over: Record<string, unknown>) => {
        const p = defaults({ rings: 60, sides: 8, penMode: 'multi', ringPen: 2, lengthPen: 3, ...over } as never)
        return new Set(art(p).map((l) => l.pen))
    }

    it('draws ring and lengthwise edges on their own pens, filled or not', () => {
        for (const fill of [false, true]) {
            expect(pens({ fill, lines: 'grid', gridStep: 1 })).toEqual(new Set([2, 3]))
            expect(pens({ fill, lines: 'rings' })).toEqual(new Set([2]))
            expect(pens({ fill, lines: 'lengthwise' })).toEqual(new Set([3]))
        }
    })

    it('in single mode both share a pen', () => {
        expect(pens({ penMode: 'single', lines: 'grid' })).toEqual(new Set([1]))
    })
})

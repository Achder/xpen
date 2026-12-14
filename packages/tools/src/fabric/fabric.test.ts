import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { fabricData, fabricTool } from './fabric'

type Params = Parameters<typeof fabricTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(fabricTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 140 }
const portrait = { w: 210, h: 297 }
const landscape = { w: 297, h: 210 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const art = (p: Params, f = frame) => fabricTool.lineArt(p, { frame: f }, fabricData(p, f))

function record() {
    const calls: { kind: string; args: unknown[]; style: Style }[] = []
    const target = new Proxy({} as VectorTarget, {
        get:
            (_, kind: string) =>
            (...args: unknown[]) => {
                calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
            },
    })
    return { calls, target }
}

describe('fabricTool', () => {
    it('same params give the same line art; another seed gives other art', () => {
        const p = defaults({ rows: 60 })
        expect(art(p)).toEqual(art(p))
        expect(art({ ...p, seed: 3.21 })).not.toEqual(art(p))
    })

    it('Fill hides the lines behind the folds', () => {
        const p = defaults({ rows: 80 })
        const filled = length(art(p))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(length(art({ ...p, fill: false })) * 0.9)
    })

    it('with no tilt nothing overlaps; the default tilt hides a clear amount', () => {
        const flat = defaults({ rows: 80, tilt: 0 })
        expect(length(art(flat)) / length(art({ ...flat, fill: false }))).toBeGreaterThan(0.98)
        const tilted = defaults({ rows: 80 })
        expect(length(art(tilted)) / length(art({ ...tilted, fill: false }))).toBeLessThan(0.9)
        // looking from below hides as well
        const below = defaults({ rows: 80, tilt: -60 })
        expect(length(art(below)) / length(art({ ...below, fill: false }))).toBeLessThan(0.9)
    })

    it('the line art reaches all four frame edges, portrait and landscape', () => {
        for (const f of [portrait, landscape]) {
            const pts = art(defaults(), f).flatMap((l) => l.points)
            const xs = pts.filter((_, i) => i % 2 === 0)
            const ys = pts.filter((_, i) => i % 2 === 1)
            const inside = (v: number, max: number) => v >= 0 && v <= max
            expect(xs.some((x, i) => x <= 2 && inside(ys[i], f.h))).toBe(true)
            expect(xs.some((x, i) => x >= f.w - 2 && inside(ys[i], f.h))).toBe(true)
            expect(ys.some((y, i) => y <= 2 && inside(xs[i], f.w))).toBe(true)
            expect(ys.some((y, i) => y >= f.h - 2 && inside(xs[i], f.w))).toBe(true)
        }
    })

    it('few stray short pieces in a dense, deep case', () => {
        const p = defaults({ rows: 300, foldDepth: 0.5, sharpness: 5, lines: 'both' })
        const pieces = art(p, portrait).filter((l) => l.points.every((v, i) => v >= 0 && v <= (i % 2 ? 297 : 210)))
        const short = pieces.filter((l) => polylineLength(l.points) < 2).length
        expect(pieces.length).toBeGreaterThan(0)
        expect(short / pieces.length).toBeLessThan(0.1)
    })

    it('extremes give finite line art', () => {
        const cases: Partial<Params>[] = [
            { folds: 1, foldScale: 0.1, foldDepth: 0, sharpness: 1, rows: 10, detail: 20 },
            { folds: 6, foldScale: 1.5, foldDepth: 0.6, sharpness: 6, slide: 1, lines: 'both' },
            { warp: 1, warpScale: 0.1, noise: 1, seed: 999 },
            { warp: 1, warpScale: 2, flowAngle: 180, tilt: 80, lines: 'columns' },
            { tilt: -80, foldDepth: 0.6, foldScale: 1.5 },
            { rows: 400, detail: 20, flowAngle: 0, tilt: 0 },
        ]
        for (const over of cases) {
            const lines = art(defaults(over))
            expect(lines.length).toBeGreaterThan(0)
            for (const { points } of lines) expect(points.every(Number.isFinite)).toBe(true)
        }
    })

    it('color: background, then filled strips that cover the frame, no NaN', () => {
        for (const f of [portrait, landscape]) {
            const { calls, target } = record()
            const p = defaults({ rows: 60 })
            fabricTool.color!(target, p, { frame: f }, fabricData(p, f))
            expect(calls[0].kind).toBe('rect')
            const fills = calls.filter((c) => c.kind === 'path' && c.args[1] === true)
            const strokes = calls.filter((c) => c.kind === 'path' && c.args[1] === false)
            expect(fills.length).toBeGreaterThan(60)
            expect(strokes.length).toBeGreaterThan(0)
            let minX = Infinity
            let maxX = -Infinity
            let minY = Infinity
            let maxY = -Infinity
            for (const c of calls.slice(1)) {
                for (const ring of c.args[0] as number[][]) {
                    expect(ring.every(Number.isFinite)).toBe(true)
                    for (let i = 0; i < ring.length; i += 2) {
                        minX = Math.min(minX, ring[i])
                        maxX = Math.max(maxX, ring[i])
                        minY = Math.min(minY, ring[i + 1])
                        maxY = Math.max(maxY, ring[i + 1])
                    }
                }
            }
            for (const c of fills) expect(c.style.fill).toMatch(/^#[0-9a-f]{6}$/)
            expect(minX).toBeLessThanOrEqual(0)
            expect(minY).toBeLessThanOrEqual(0)
            expect(maxX).toBeGreaterThanOrEqual(f.w)
            expect(maxY).toBeGreaterThanOrEqual(f.h)
        }
    })
})

describe('fabricTool pens', () => {
    const pens = (over: Record<string, unknown>) => {
        const p = defaults({ penMode: 'multi', rowPen: 2, columnPen: 3, ...over } as never)
        return new Set(art(p).map((l) => l.pen))
    }

    it('draws rows and columns on their own pens, filled or not', () => {
        for (const fill of [false, true]) {
            expect(pens({ fill, lines: 'both' })).toEqual(new Set([2, 3]))
            expect(pens({ fill, lines: 'rows' })).toEqual(new Set([2]))
            expect(pens({ fill, lines: 'columns' })).toEqual(new Set([3]))
        }
    })

    it('in single mode rows and columns share a pen', () => {
        expect(pens({ penMode: 'single', lines: 'both' })).toEqual(new Set([1]))
    })
})

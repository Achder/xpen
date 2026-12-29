import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { draftPrepare } from '../draft'
import { workBudget, ZERO_FIELD, type Field, type Places, type Spend } from '../graph/field'
import { orbChain, subGraphs } from '../graph/splits'
import { noRun } from '../graph/test-nodes'
import type { ShapeLines } from '../graph/types'
import { bumpsNode } from '../nodes/bumps'
import { bendNode, foldsNode } from '../nodes/folds'
import { hillsNode } from '../nodes/hills'
import { combineNode, frequencyNode, noiseNode, waveNode } from '../nodes/patterns'
import { unpackLines, type PackedLines, type PackedParts } from '../occlude'
import { orbTool } from '../registry'
import { sharedSpecMismatches } from '../test-variants'
import { ballSlicesNode, deformPoint, orbColoursNode, orbSheet, orbSlices } from './orb'

type Params = Parameters<typeof orbTool.lineArt>[0]
type SliceParams = Parameters<typeof orbSlices>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(orbTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 140 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const art = async (p: Params) => orbTool.lineArt(p, { frame }, await orbTool.prepare!(p, { frame }))
/** The params of the slices for the flat values of the tool. */
const slices = (p: Params) => p as SliceParams
/** The prepared data of a node of the Orb template. */
const dataOf = (data: unknown, id: string) => (data as Record<string, unknown>)[id]
type Core = { outlines: PackedLines; index: Uint16Array }

const ctx = { frame }
/** The pattern of the Orb template for the flat values of the tool. */
const bumpsOf = (p: Params) =>
    frequencyNode.lineArt(
        { frequency: p.grain as number },
        ctx,
        { field: bumpsNode.lineArt({ seed: p.seed as number }, ctx, {}, undefined) },
        undefined
    )
/** A pattern with the same value everywhere. */
const flat = (value: number): Field => ({ cost: () => 1, sample: (_at, _ctx, out) => void out.fill(value) })

const plain = { dents: 0 }
const xs = (l: number[]) => l.filter((_, k) => k % 2 === 0)
const ys = (l: number[]) => l.filter((_, k) => k % 2 === 1)
const span = (v: number[]) => Math.max(...v) - Math.min(...v)
const all = (s: number[][]) => s.flat()

describe('orbTool', () => {
    it('same params give the same line art; another seed gives other dents', async () => {
        const p = defaults()
        expect(await art(p)).toEqual(await art(p))
        expect(await art({ ...p, seed: 0.81 })).not.toEqual(await art(p))
    })

    it('with no dents and no deform, the rings are the ellipses of a sphere seen at the tilt', () => {
        const p = slices(defaults({ ...plain, slices: 10, tilt: 30 }))
        const rings = orbSlices(p, ZERO_FIELD)
        expect(rings).toHaveLength(10)
        const c = Math.cos(Math.PI / 6)
        const s = Math.sin(Math.PI / 6)
        // nearest first: the −x end of the axis faces the viewer
        rings.forEach((l, i) => {
            const x = -1 + (2 * (i + 0.5)) / 10
            const r = Math.sqrt(1 - x * x)
            for (let k = 0; k < l.length; k += 2) {
                // on the ellipse ((px − x·cos t) / (r·sin t))² + (py / r)² = 1
                expect(((l[k] - x * c) / (r * s)) ** 2 + (l[k + 1] / r) ** 2).toBeCloseTo(1, 9)
            }
        })
    })

    it('Dents move each point in or out by the pattern', () => {
        const smooth = all(orbSlices(slices(defaults(plain)), ZERO_FIELD))
        const p = defaults({ dents: 0.06 })
        for (const value of [1, -0.5]) {
            const moved = all(orbSlices(slices(p), flat(value)))
            moved.forEach((v, i) => expect(v).toBeCloseTo(smooth[i] * (1 + 0.06 * value), 12))
        }
        expect(all(orbSlices(slices(p), bumpsOf(p)))).not.toEqual(smooth)
    })

    it('each deform does one predictable thing', () => {
        const at = (over: Partial<Params>, x: number, y: number, z: number) => {
            const q = [0, 0, 0]
            deformPoint(slices(defaults({ ...plain, ...over })), x, y, z, q)
            return q
        }
        // Stretch lengthens the axis, Flatten squashes y, Taper grows the +x end and shrinks the −x end
        expect(at({ stretch: 1 }, 1, 0, 0)[0]).toBeCloseTo(2, 12)
        expect(at({ flatten: 0.5 }, 0, 1, 0)[1]).toBeCloseTo(0.5, 12)
        expect(at({ taper: 0.5 }, 0.5, 1, 0)[1]).toBeCloseTo(1.25, 12)
        expect(at({ taper: 0.5 }, -0.5, 1, 0)[1]).toBeCloseTo(0.75, 12)
        // Twist turns the poles by half the angle each way, the equator stays
        const tw = at({ twist: 180 }, 1, 1, 0)
        expect(tw[1]).toBeCloseTo(0, 12)
        expect(tw[2]).toBeCloseTo(1, 12)
        expect(at({ twist: 180 }, 0, 1, 0)).toEqual([0, 1, 0])
        // Lobes: ribs around the axis, out on y and in between
        expect(at({ lobeDepth: 0.2, lobes: 4 }, 0, 1, 0)[1]).toBeCloseTo(1.2, 12)
        expect(at({ lobeDepth: 0.2, lobes: 4 }, 0, Math.SQRT1_2, Math.SQRT1_2)[1]).toBeCloseTo(0.8 * Math.SQRT1_2, 12)
        // Bend 180: both poles turn toward +y, the axis keeps its length on the arc
        const r = 2 / Math.PI
        const pole = at({ bend: 180 }, 1, 0, 0)
        expect(pole[0]).toBeCloseTo(r, 12)
        expect(pole[1]).toBeCloseTo(r, 12)
        expect(at({ bend: 180 }, -1, 0, 0)[1]).toBeCloseTo(r, 12)
        expect(at({ bend: 180 }, 0, 0.3, 0)).toEqual([0, 0.3, 0])
    })

    it('Stretch and Bend show in the drawn rings', () => {
        const base = all(orbSlices(slices(defaults({ ...plain, tilt: 20 })), ZERO_FIELD))
        const long = all(orbSlices(slices(defaults({ ...plain, tilt: 20, stretch: 1 })), ZERO_FIELD))
        expect(span(xs(long))).toBeGreaterThan(1.5 * span(xs(base)))
        // bent up: the end rings sit higher than the middle ring
        const bent = orbSlices(slices(defaults({ ...plain, tilt: 20, bend: 120, slices: 11 })), ZERO_FIELD)
        const mid = (l: number[]) => (Math.max(...ys(l)) + Math.min(...ys(l))) / 2
        expect(mid(bent[0])).toBeGreaterThan(mid(bent[5]) + 0.3)
        expect(mid(bent[10])).toBeGreaterThan(mid(bent[5]) + 0.3)
    })

    it('Fill hides what the slices in front cover', async () => {
        const p = defaults()
        const plain = length(await art(p))
        const filled = length(await art({ ...p, fill: true }))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(plain * 0.9)
    })

    it('extremes give finite line art inside the frame', async () => {
        const cases: Partial<Params>[] = [
            { slices: 3, tilt: 1 },
            { slices: 160, tilt: 89, fill: true },
            { rotation: -180, scale: 0.1, fill: true },
            { rotation: 90, scale: 1 },
            { dents: 0.06, grain: 12, stretch: -0.7, flatten: 0.9, taper: -0.9, bend: -180, twist: -360 },
            { dents: 0.06, grain: 0.5, stretch: 2, taper: 0.9, bend: 180, twist: 360, lobeDepth: 0.5, lobes: 16 },
        ]
        for (const over of cases) {
            const g = await art(defaults(over))
            expect(g.length).toBeGreaterThan(0)
            for (const { points } of g) {
                expect(points.every(Number.isFinite)).toBe(true)
                for (let k = 0; k < points.length; k += 2) {
                    expect(points[k]).toBeGreaterThanOrEqual(-1e-6)
                    expect(points[k]).toBeLessThanOrEqual(frame.w + 1e-6)
                }
            }
        }
    })

    it('color: background, then one filled slice per slice, no NaN', async () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        const p = defaults({ slices: 12 })
        orbTool.color!(target, p, { frame }, await orbTool.prepare!(p, { frame }))
        expect(calls[0].kind).toBe('rect')
        const paths = calls.slice(1)
        expect(paths).toHaveLength(12)
        for (const c of paths) {
            expect(c.kind).toBe('path')
            for (const line of c.args[0] as ArrayLike<number>[])
                expect(Array.from(line).every(Number.isFinite)).toBe(true)
            expect(c.style.fill as string).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    it('multi pens: the slices count across the orb, whatever their depth order', async () => {
        const p = defaults({
            ...plain,
            slices: 6,
            tilt: 30,
            fill: false,
            ...({ penMode: 'multi', pens: [2, 5] } as any),
        })
        const out = await art(p)
        expect(out.filter((l) => l.pen === 2)).toHaveLength(3)
        expect(out.filter((l) => l.pen === 5)).toHaveLength(3)
        // slice 0 is the one cut furthest along -x; its pen is 2 wherever the depth sort put it
        const first = await orbTool.prepare!(defaults({ ...plain, slices: 6, tilt: 30, fill: false }), { frame })
        expect((dataOf(first, 'core') as Core).outlines.ends).toHaveLength(6)
        expect(out).toHaveLength(6)
        const filled = await art(
            defaults({ ...plain, slices: 6, tilt: 30, fill: true, ...({ penMode: 'multi', pens: [2, 5] } as any) })
        )
        expect(new Set(filled.map((l) => l.pen))).toEqual(new Set([2, 5]))
    })
})

describe('the Orb chain', () => {
    const sliceKeys = Object.keys(orbSheet).slice(0, 15)
    const colourKeys = ['back', 'front', 'fillAlpha', 'strokeColor', 'strokeAlpha', 'strokeWidth', 'colorSpace']
    /** Depth order is not slice order: noisy rings seen almost edge on. */
    const mixed = { slices: 160, tilt: 1, dents: 0.06, grain: 12 }

    it('the three slice nodes have the 15 slice keys of the sheet and Orb Colours the 7 colour keys, same specs', () => {
        expect(sliceKeys).toHaveLength(15)
        expect(sliceKeys).toContain('fill')
        expect(sliceKeys.at(-1)).toBe('lobes')
        expect(Object.keys(subGraphs.get('orb-slices')!.keys)).toEqual(sliceKeys)
        expect(Object.keys(ballSlicesNode.params)).toEqual(sliceKeys.filter((key) => key !== 'grain' && key !== 'seed'))
        expect(Object.keys(orbColoursNode.params)).toEqual(colourKeys)
        const sheet = orbSheet as Record<string, unknown>
        for (const [key, spec] of Object.entries(ballSlicesNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(orbColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset and hint', () => {
        expect(sharedSpecMismatches(orbSheet, orbChain)).toEqual({ checked: 11, mismatches: [] })
    })

    it('the compiled tool runs in the worker', () => {
        expect(orbTool.worker).toBe(true)
        expect(ballSlicesNode.worker).toBe(true)
    })

    it('prepares the outlines in Ball Slices; with Fill off Hidden Lines keeps no second copy', async () => {
        const p = defaults({ ...plain, fill: false, slices: 5 })
        const data = await orbTool.prepare!(p, { frame })
        expect(Object.keys(data as object)).toEqual(['core', 'core-hidden'])
        const core = dataOf(data, 'core') as Core
        expect(core.outlines.ends).toHaveLength(5)
        expect(core.index).toBeInstanceOf(Uint16Array)
        expect(Array.from(core.index)).toEqual([0, 1, 2, 3, 4])
        expect(dataOf(data, 'core-hidden')).toBeNull()
        expect(dataOf(await orbTool.prepare!(defaults({ fill: true }), { frame }), 'core-hidden')).toMatchObject({
            cut: true,
        })
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        for (const fill of [true, false]) {
            const p = defaults({ fill })
            expect(() => orbTool.lineArt(p, { frame }, undefined)).toThrow()
            expect(() => orbTool.color!(target, p, { frame }, undefined)).toThrow()
        }
    })

    it('numbers the outlines back to front as shapes, and their parts by the slice index', async () => {
        const p = defaults(mixed)
        const inputs = { pattern: bumpsOf(p) }
        const data = await ballSlicesNode.prepare!(slices(p), ctx, inputs, noRun)
        const v: ShapeLines = ballSlicesNode.lineArt(slices(p), ctx, inputs, data)
        expect(v.count).toBe(160)
        expect(v.shapeCount).toBe(160)
        expect(v.hides).toBe(false)
        expect(v.lines).toHaveLength(160)
        const index = Array.from(data.index)
        // the depth order is not the slice order here
        expect(index).not.toEqual([...index].sort((a, b) => a - b))
        v.lines.forEach((l, k) => {
            expect(Number.isInteger(l.shape)).toBe(true)
            expect(l.shape).toBeGreaterThanOrEqual(0)
            expect(l.shape).toBeLessThan(v.shapeCount!)
            // nearest first: the last shape is in front
            expect(l.shape).toBe(159 - k)
            expect(l.part).toBe(index[k])
        })
        expect(new Set(v.lines.map((l) => l.shape)).size).toBe(160)
        expect(new Set(v.lines.map((l) => l.part)).size).toBe(160)
    })

    it('Review Focus 1: the pen of each line follows the slice index, with Fill on and off', async () => {
        const pen = (slice: number) => (slice < 80 ? 2 : 5)
        for (const fill of [false, true]) {
            const p = defaults({ ...mixed, fill, ...({ penMode: 'multi', pens: [2, 5] } as any) })
            const data = await orbTool.prepare!(p, { frame })
            const index = Array.from((dataOf(data, 'core') as Core).index)
            expect(index).not.toEqual([...index].sort((a, b) => a - b))
            const out = orbTool.lineArt(p, { frame }, data)
            if (!fill) {
                expect(out.map((l) => l.pen)).toEqual(index.map(pen))
                continue
            }
            // the visible pieces, nearest slice first, each with the index of its slice
            const parts = Array.from((dataOf(data, 'core-hidden') as { lines: PackedParts }).lines.parts)
            const rank = new Map(index.map((slice, k) => [slice, k]))
            for (let i = 1; i < parts.length; i++) {
                expect(rank.get(parts[i])!).toBeGreaterThanOrEqual(rank.get(parts[i - 1])!)
            }
            expect(out.map((l) => l.pen)).toEqual(parts.map(pen))
            expect(new Set(out.map((l) => l.pen))).toEqual(new Set([2, 5]))
        }
    })
})

describe('the pattern of a ball', () => {
    const run = (p: Params, pattern: Field, f = frame, spend: Spend = noRun.spend) =>
        ballSlicesNode.prepare!(slices(p), { frame: f }, { pattern }, { ...noRun, spend }) as Core
    const linesOf = (data: Core) => unpackLines(data.outlines).map(({ points }) => Array.from(points))
    function expectInFrame(lines: number[][]) {
        for (const line of lines) {
            expect(line.every(Number.isFinite)).toBe(true)
            for (const [v, max] of [
                [xs(line), frame.w],
                [ys(line), frame.h],
            ] as const) {
                expect(Math.min(...v)).toBeGreaterThanOrEqual(-1e-6)
                expect(Math.max(...v)).toBeLessThanOrEqual(max + 1e-6)
            }
        }
    }
    const bumps = bumpsNode.lineArt({ seed: 0.37 }, ctx, {}, undefined)
    const wave = waveNode.lineArt({ shape: 'square', angle: 30, phase: 0.1 }, ctx, {}, undefined)
    const folds = foldsNode.lineArt(
        { folds: 3, foldScale: 0.5, sharpness: 1.6, flowAngle: 20, slide: 0.5, seed: 0.4 },
        ctx,
        {},
        undefined
    )
    const patterns: [string, Field][] = [
        ['Noise', noiseNode.lineArt({ seed: 0.3, time: 0 }, ctx, {}, undefined)],
        ['a square Wave', wave],
        ['Hills', hillsNode.lineArt({ style: 'smooth', octaves: 3, seed: 7 }, ctx, {}, undefined)],
        ['Folds and Bend', bendNode.lineArt({ warp: 0.5, warpScale: 0.6 }, ctx, { field: folds }, undefined)],
        ['Bumps and Wave', combineNode.lineArt({ operation: 'add' }, ctx, { a: bumps, b: wave }, undefined)],
    ]

    it.each(patterns)('Review Focus 1: another pattern shapes the ball: %s', (_name, pattern) => {
        for (const tilt of [1, 89]) {
            const lines = linesOf(run(defaults({ dents: 0.06, tilt }), pattern))
            expect(lines).toHaveLength(22)
            expectInFrame(lines)
            for (const line of lines) expect(line.slice(-2)).toEqual(line.slice(0, 2))
            expect(lines).not.toEqual(linesOf(run(defaults({ dents: 0, tilt }), pattern)))
        }
    })

    it('Review Focus 3: no pattern gives a smooth ball', () => {
        const unread: Field = {
            cost: () => {
                throw new Error('cost read')
            },
            sample: () => {
                throw new Error('pattern read')
            },
        }
        const smooth = orbSlices(slices(defaults({ dents: 0, slices: 10 })), ZERO_FIELD)
        for (const [dents, pattern] of [
            [0.06, ZERO_FIELD],
            [0, unread],
        ] as const) {
            expect(orbSlices(slices(defaults({ dents, slices: 10 })), pattern)).toEqual(smooth)
            const spend = () => {
                throw new Error('spent')
            }
            expect(() => run(defaults({ dents }), pattern, frame, spend)).not.toThrow()
        }
    })

    it('values that are not finite count as 0, large ones are cut', () => {
        const repeat = (values: number[]): Field => ({
            cost: () => 1,
            sample(at, _ctx, out) {
                for (let i = 0; i < at.x.length; i++) out[i] = values[i % values.length]
            },
        })
        const p = defaults({ dents: 0.06 })
        const lines = linesOf(run(p, repeat([NaN, Infinity, -Infinity, 1e300, -1e300])))
        expectInFrame(lines)
        expect(lines).toEqual(linesOf(run(p, repeat([0, 0, 0, 8, -8]))))
    })

    it('a pattern that costs too much is refused, in a draft too', () => {
        // with 2,000 the full result is over the limit, and the points of a draft alone are not
        for (const cost of [2_000, 10_000]) {
            for (const mode of [draftPrepare, (fn: () => unknown) => fn()]) {
                const pattern = { ...flat(1), cost: () => cost }
                expect(() => mode(() => run(defaults({ slices: 160 }), pattern, frame, workBudget()))).toThrow(
                    'too much calculation'
                )
            }
        }
    })

    it.each([
        { w: 180, h: 267 },
        { w: 267, h: 180 },
    ])('a pattern is read on the ball, in the square of the short side: $w × $h', (f) => {
        let rings = 0
        const look = (at: Places) => {
            rings++
            expect(at).toMatchObject({ rows: 22, sizeX: 1, sizeY: 1, frame: { w: 180, h: 180 } })
            const ball = at.ball!
            for (let i = 0; i < at.x.length; i++) {
                expect(Math.hypot(ball.x[i], ball.y[i], ball.z[i])).toBeCloseTo(1, 12)
                expect(at.x[i]).toBeCloseTo((ball.x[i] + 1) / 2, 12)
                expect(at.y[i]).toBeCloseTo((ball.y[i] + 1) / 2, 12)
                expect(at.z[i]).toBeCloseTo(ball.z[i] / 2, 12)
            }
        }
        run(defaults(), { cost: () => 1, sample: (at, _ctx, out) => (look(at), void out.fill(0)) }, f)
        expect(rings).toBe(22)
    })
})

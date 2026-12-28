import type { Size } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { makeFolds, profile } from '../fabric/fabric'
import { PASS_COST, sheetSize, ZERO_FIELD, type Field, type Places } from '../graph/field'
import { simplex3 } from '../noise'
import { bendNode, foldsNode, ripplesNode } from './folds'
import { hillsNode } from './hills'
import { shiftNode, waveNode } from './patterns'

const ctx = {} as ToolContext
const cloth = { folds: 3, foldScale: 0.5, sharpness: 2.5, flowAngle: 35, slide: 0.5, seed: 0.4242 }
const folds = (p: Partial<typeof cloth> = {}) => foldsNode.lineArt({ ...cloth, ...p }, ctx, {}, undefined)
const ripples = (field: Field, noise: number) => ripplesNode.lineArt({ noise }, ctx, { field }, undefined)
const bend = (field: Field, warp: number, warpScale = 0.6) =>
    bendNode.lineArt({ warp, warpScale }, ctx, { field }, undefined)
const wave = waveNode.lineArt({ shape: 'sine', angle: 30, phase: 0 }, ctx, {}, undefined)
const hills = hillsNode.lineArt({ style: 'smooth', octaves: 3, seed: 7 }, ctx, {}, undefined)

const sheet = { w: 180, h: 267 }

/** Places given as parts of the sheet. */
function placesOf(places: [number, number][], frame: Size = sheet): Places {
    return {
        x: Float64Array.from(places, (p) => p[0]),
        y: Float64Array.from(places, (p) => p[1]),
        z: new Float64Array(places.length),
        rows: 60,
        ...sheetSize(frame),
        frame,
    }
}
/** The values and the sideways moves of a pattern. */
function read(field: Field, at: Places, variant: 0 | 1 = 0) {
    const n = at.x.length
    // old values in `out`: `sample` has to overwrite them
    const out = new Float64Array(n).fill(7)
    const side = { x: new Float64Array(n), y: new Float64Array(n) }
    field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance: 1e-4 }, out, side)
    return { values: Array.from(out), sideX: Array.from(side.x), sideY: Array.from(side.y) }
}
/** `n` places spread over the sheet. */
const spread = (n: number) =>
    Array.from({ length: n }, (_, i): [number, number] => [(i * 0.618034) % 1, (i * 0.754878) % 1])
const equalCount = (a: number[], b: number[]) => a.filter((v, i) => Object.is(v, b[i])).length

type Sheet = typeof cloth & { warp: number; warpScale: number; noise: number }

/** The value and the sideways move of Fabric Sheet at a place in mm: a copy of its `sheetPoint`. */
function sheetPoint(p: Sheet, size: number, x: number, y: number) {
    const made = makeFolds(p, size)
    const z0 = p.seed * 17.3
    let qx = x
    let qy = y
    if (p.warp > 0) {
        const ws = Math.max(1, p.warpScale * size)
        const amount = p.warp * p.foldScale * size * 0.5
        qx += amount * simplex3(x / ws, y / ws, z0)
        qy += amount * simplex3(x / ws + 31.7, y / ws - 17.1, z0)
    }
    let z = 0
    let sx = 0
    let sy = 0
    for (const f of made) {
        const s = (qx * f.dx + qy * f.dy) * f.k + f.phase
        z += f.weight * profile(s, p.sharpness)
        const g = f.gather * Math.cos(s)
        sx += g * f.dx
        sy += g * f.dy
    }
    if (p.noise > 0) {
        const ns = (made[0].k / (Math.PI * 2)) * 2.7
        z += p.noise * 0.35 * simplex3(qx * ns, qy * ns, z0 + 5.3)
    }
    return [z, sx, sy]
}

describe('folds, ripples and bend give the cloth of Fabric bit for bit', () => {
    const frames = [sheet, { w: 267, h: 180 }, { w: 97.3, h: 401.7 }]
    const settings = [0, 0.25].flatMap((warp) =>
        [0, 0.15].flatMap((noise) =>
            [1, 3, 6].map((count) => ({ ...cloth, warp, warpScale: 0.6, noise, folds: count }))
        )
    )
    it.each(frames)('$w × $h', (frame) => {
        const mm = spread(200).map(([x, y]) => [x * (frame.w + 40) - 20, y * (frame.h + 40) - 20])
        const at: Places = {
            ...placesOf(
                mm.map(([x, y]) => [x / frame.w, y / frame.h]),
                frame
            ),
            mmX: Float64Array.from(mm, (p) => p[0]),
            mmY: Float64Array.from(mm, (p) => p[1]),
        }
        for (const p of settings) {
            const got = read(bend(ripples(folds(p), p.noise), p.warp, p.warpScale), at)
            const want = mm.map(([x, y]) => sheetPoint(p, (frame.w + frame.h) / 2, x, y))
            expect(
                [got.values, got.sideX, got.sideY].map((v, k) =>
                    equalCount(
                        v,
                        want.map((w) => w[k])
                    )
                )
            ).toEqual([200, 200, 200])
        }
    })
})

it('Review Focus 3: nodes with nothing to do', () => {
    expect(bend(ZERO_FIELD, 1)).toBe(ZERO_FIELD)
    expect(ripples(ZERO_FIELD, 0)).toBe(ZERO_FIELD)
    const input = folds()
    expect(ripples(input, 0)).toBe(input)
    expect(bend(input, 0)).toBe(input)

    const alone = ripples(ZERO_FIELD, 1)
    const highest = Math.max(...read(alone, placesOf(spread(2000))).values.map(Math.abs))
    expect(highest).toBeGreaterThan(0.15)
    expect(highest).toBeLessThanOrEqual(0.36)
    expect(alone.peak).toBe(0.35)
})

it('bend and ripples follow the seed and the fold size of the input', () => {
    const across = (more: Partial<Field>): Field => ({
        cost: () => 0,
        sample: ({ x, y }, _ctx, out) => x.forEach((v, i) => void (out[i] = v + y[i])),
        ...more,
    })
    const at = placesOf(spread(100))
    for (const node of [(f: Field) => ripples(f, 1), (f: Field) => bend(f, 1)]) {
        const values = (more: Partial<Field>) => read(node(across(more)), at).values
        expect(equalCount(values({ seed: 0.1 }), values({ seed: 0.2 }))).toBeLessThan(5)
        expect(equalCount(values({ foldSize: 0.2 }), values({ foldSize: 0.8 }))).toBeLessThan(5)
        expect(values({})).toEqual(values({ seed: 0, foldSize: 0.5 }))
    }
})

it('the second variant is another pattern', () => {
    const at = placesOf(spread(100))
    for (const field of [folds(), ripples(ZERO_FIELD, 1), bend(wave, 1)]) {
        const first = read(field, at).values
        expect(equalCount(first, read(field, at, 1).values)).toBeLessThan(5)
        // the folds of the first variant are not lost
        expect(read(field, at).values).toEqual(first)
    }
})

it('folds follow the size of the sheet', () => {
    const field = folds()
    const small = read(field, placesOf(spread(20), { w: 90, h: 133.5 }))
    const large = read(field, placesOf(spread(20)))
    small.values.forEach((v, i) => expect(v).toBeCloseTo(large.values[i], 9))
    small.sideX.forEach((v, i) => expect(v * 2).toBeCloseTo(large.sideX[i], 9))
})

it('shift moves folds, ripples and bends by a part of the sheet', () => {
    const field = bend(ripples(folds(), 1), 1)
    const got = read(shiftNode.lineArt({ x: 0.1, y: 0.2 }, ctx, { field }, undefined), placesOf([[0.6, 0.5]]))
    const want = read(field, placesOf([[0.5, 0.3]]))
    expect(got.values[0]).toBeCloseTo(want.values[0], 9)
    expect(got.sideX[0]).toBeCloseTo(want.sideX[0], 9)
})

it.each([
    ['wave', wave],
    ['hills', hills],
])('fold patterns have no jumps: %s', (_name, input) => {
    const field = shiftNode.lineArt({ x: 0.1, y: 0.2 }, ctx, { field: bend(input, 1, 0.1) }, undefined)
    const lines: ((v: number) => [number, number])[] = [(v) => [v, 0.3], (v) => [0.3, v]]
    for (const line of lines) {
        const { values } = read(field, placesOf(Array.from({ length: 100_000 }, (_, k) => line(k * 1e-5))))
        expect(values.every(Number.isFinite)).toBe(true)
        const largest = values.reduce((most, v, k) => (k ? Math.max(most, Math.abs(v - values[k - 1])) : 0), 0)
        expect(largest).toBeLessThan(0.02)
    }
})

it('what the nodes tell the nodes after them', () => {
    const source = folds({ foldScale: 0.8, seed: 0.3, folds: 6, slide: 1 })
    const field = bend(ripples(source, 1), 1)
    expect(field).toMatchObject({ seed: 0.3, foldSize: 0.8 })
    expect(field.peak).toBeCloseTo(1.35, 12)
    expect(field.cost(1e-4)).toBeCloseTo(6 + 1 + 2 + 2 * PASS_COST, 9)

    const { values, sideX, sideY } = read(field, placesOf(spread(2000)))
    expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1.36)
    const moves = sideX.map((x, i) => Math.hypot(x, sideY[i]))
    const most = field.sideMax!(sheet)
    expect(Math.max(...moves)).toBeLessThanOrEqual(most)
    expect(Math.max(...moves)).toBeGreaterThan(most / 3)
    expect(bend(ripples(wave, 1), 1).sideMax).toBeUndefined()
})

it('a long chain, a huge seed or a damaged fold size does not throw', () => {
    const at = placesOf(spread(20))
    let chain = folds()
    for (let i = 0; i < 100; i++) chain = bend(ripples(chain, 1), 1)
    expect(read(chain, at).values.every(Number.isFinite)).toBe(true)
    expect(chain.cost(1e-4)).toBeCloseTo(3 + 100 * (3 + 2 * PASS_COST), 6)

    for (const more of [{ seed: 1e300 }, { seed: NaN }, { foldSize: 0 }, { foldSize: 1e300 }, { foldSize: NaN }]) {
        expect(() => read(bend(ripples({ ...wave, ...more }, 1), 1), at, 1)).not.toThrow()
    }
    expect(() => read(folds({ seed: 1e300 }), at)).not.toThrow()
})

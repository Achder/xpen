import type { Size } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { displacedRowsNode, field as displaceNoise } from '../displace/displace'
import { PASS_COST, sheetSize, ZERO_FIELD, type Field, type Places } from '../graph/field'
import { defaultParams } from '../params'
import { hillsNode, warpNode } from './hills'
import { frequencyNode, gradientNode, rowNoiseNode, shiftNode, waveNode } from './patterns'

const ctx = {} as ToolContext
const hills = (p: { style?: string; octaves?: number; seed?: number } = {}) =>
    hillsNode.lineArt({ style: 'ridged', octaves: 5, seed: 7, ...p }, ctx, {}, undefined)
const warp = (field: Field, amount: number) => warpNode.lineArt({ warp: amount }, ctx, { field }, undefined)
const frequency = (field: Field, f: number) => frequencyNode.lineArt({ frequency: f }, ctx, { field }, undefined)
const shift = (field: Field, x: number, y: number) => shiftNode.lineArt({ x, y }, ctx, { field }, undefined)

/** Places given as parts of the sheet. */
function placesOf(places: [number, number][], frame: Size, rows = 60): Places {
    return {
        x: Float64Array.from(places, (p) => p[0]),
        y: Float64Array.from(places, (p) => p[1]),
        z: new Float64Array(places.length),
        rows,
        ...sheetSize(frame),
    }
}
function valuesAt(field: Field, at: Places, variant: 0 | 1 = 0) {
    // old values in `out`: `sample` has to overwrite them
    const out = new Float64Array(at.x.length).fill(7)
    field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance: 1e-4 }, out)
    return Array.from(out)
}
const square = { w: 100, h: 100 }
const tall = { w: 100, h: 200 }
/** `n` places spread over the sheet. */
const spread = (n: number) =>
    Array.from({ length: n }, (_, i): [number, number] => [(i * 0.618034) % 1, (i * 0.754878) % 1])

// `field` of displace.ts is the noise before the split; the pins of Displace cover this when it is gone
it('hills, warp and frequency give the noise of Displace bit for bit', () => {
    const frame = { w: 180, h: 267 }
    const mm = spread(200).map(([x, y]) => [x * frame.w, y * frame.h])
    const at: Places = {
        ...placesOf(
            mm.map(([x, y]) => [x / frame.w, y / frame.h]),
            frame
        ),
        shortX: Float64Array.from(mm, ([x]) => x / 180),
        shortY: Float64Array.from(mm, ([, y]) => y / 180),
    }
    const base = defaultParams(displacedRowsNode.params) as Parameters<typeof displaceNoise>[0]
    for (const style of ['smooth', 'ridged', 'billow', 'stepped']) {
        for (const amount of [0, 0.6]) {
            for (const octaves of [1, 8]) {
                for (const seed of [7, 0.123]) {
                    const old = displaceNoise({ ...base, style, warp: amount, octaves, seed, scale: 3.37 })
                    const got = valuesAt(frequency(warp(hills({ style, octaves, seed }), amount), 3.37), at)
                    const wrong = got.filter((v, i) => !Object.is(v, old(at.shortX![i], at.shortY![i])[0]))
                    expect(wrong, `${style}, warp ${amount}, ${octaves} octaves, seed ${seed}`).toEqual([])
                }
            }
        }
    }
})

it('hills are round', () => {
    const field = frequency(hills({ style: 'smooth' }), 8)
    /** The crossings of the middle value along 100 mm, over 40 lines. */
    const crossings = (place: (along: number, line: number) => [number, number]) => {
        let count = 0
        for (let line = 0; line < 40; line++) {
            const places = Array.from({ length: 400 }, (_, k) => place(k / 400, line / 40))
            const values = valuesAt(field, placesOf(places, tall))
            count += values.filter((v, k) => k > 0 && v > 0.5 !== values[k - 1] > 0.5).length
        }
        return count
    }
    const right = crossings((along, line) => [along, line])
    // 100 mm are half of the height
    const down = crossings((along, line) => [line, along / 2])
    expect(right).toBeGreaterThan(100)
    expect(right / down).toBeGreaterThan(0.8)
    expect(right / down).toBeLessThan(1.25)
})

it('shift moves hills and their warp by a part of the sheet', () => {
    const field = frequency(warp(hills(), 0.6), 3)
    const got = valuesAt(shift(field, 0.1, 0.2), placesOf([[0.6, 0.5]], tall))
    expect(got[0]).toBeCloseTo(valuesAt(field, placesOf([[0.5, 0.3]], tall))[0], 9)
})

describe('warp of other patterns', () => {
    it.each<[string, Field]>([
        ['wave', waveNode.lineArt({ shape: 'sine', angle: 30, phase: 0 }, ctx, {}, undefined)],
        ['gradient', gradientNode.lineArt({ shape: 'linear', angle: 30 }, ctx, {}, undefined)],
        ['row noise', rowNoiseNode.lineArt({ noiseScale: 3, noiseMorph: 0.08, seed: 0.4 }, ctx, {}, undefined)],
    ])('%s: smooth behind other nodes, unchanged with 0', (_name, input) => {
        const behind = shift(frequency(warp(input, 1.5), 2), 0.1, 0.2)
        const lines: ((v: number) => [number, number])[] = [(v) => [v, 0.3], (v) => [0.3, v]]
        for (const line of lines) {
            const at = placesOf(
                Array.from({ length: 5000 }, (_, k) => line(k * 1e-4)),
                square
            )
            const values = valuesAt(behind, at)
            expect(values.every(Number.isFinite)).toBe(true)
            const steps = values.slice(1).map((v, k) => Math.abs(v - values[k]))
            expect(Math.max(...steps)).toBeLessThan(0.02)
        }
        const at = placesOf(spread(200), tall)
        const plain = valuesAt(input, at)
        expect(valuesAt(warp(input, 0), at).filter((v, i) => !Object.is(v, plain[i]))).toEqual([])
        expect(valuesAt(warp(input, 1.5), at)).not.toEqual(plain)
    })
})

it('the seed of the input moves the warp', () => {
    const across = (seed?: number): Field => ({
        seed,
        cost: () => 0,
        sample: ({ x }, _ctx, out) => void out.set(x),
    })
    const at = placesOf(spread(20), square)
    const values = (seed?: number, variant?: 0 | 1) => valuesAt(warp(across(seed), 0.6), at, variant)
    const first = values(0.1)
    expect(first.filter((v, i) => v === values(0.2)[i])).toEqual([])
    expect(first.filter((v, i) => v === values(0.1, 1)[i])).toEqual([])
    expect(values()).toEqual(values(0))
    // for a node after it
    expect(warp(hills({ seed: 0.3 }), 0.6).seed).toBe(0.3)
})

it('the two variants of hills are different', () => {
    const at = placesOf(spread(20), square)
    const field = hills({ style: 'smooth' })
    const second = valuesAt(field, at, 1)
    expect(valuesAt(field, at).filter((v, i) => v === second[i])).toEqual([])
})

it('hills and warp cost the noise that they calculate', () => {
    expect(hills({ octaves: 8 }).cost(1e-4)).toBe(8)
    expect(warp(hills({ octaves: 8 }), 0.6).cost(1e-4)).toBeCloseTo(10 + PASS_COST, 9)
    expect(warp(hills({ octaves: 8 }), 0).cost(1e-4)).toBe(8)
    expect(warp(ZERO_FIELD, 0.6).cost(1e-4)).toBe(0)
})

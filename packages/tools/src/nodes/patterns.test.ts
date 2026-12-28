import { describe, expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { PASS_COST, workBudget, ZERO_FIELD, type Field, type FieldContext, type Places } from '../graph/field'
import { gridSheet } from '../grid/grid'
import { sanitizeParams } from '../params'
import { frequencyNode, noiseNode, octavesNode, usefulOctaves } from './patterns'

const ctx = {} as ToolContext

type GridNoise = Record<
    'xShapes' | 'yShapes' | 'noiseFreq' | 'lacunarity' | 'gain' | 'time' | 'seed' | 'octaves',
    number
>
const defaults: GridNoise = {
    xShapes: gridSheet.xShapes.default,
    yShapes: gridSheet.yShapes.default,
    noiseFreq: gridSheet.noiseFreq.default,
    lacunarity: gridSheet.lacunarity.default,
    gain: gridSheet.gain.default,
    time: gridSheet.time.default,
    seed: gridSheet.seed.default,
    octaves: gridSheet.octaves.default,
}

const noise = (seed: number, time: number) => noiseNode.lineArt({ seed, time }, ctx, {}, undefined)
const octaves = (field: Field, count: number, lacunarity: number, gain: number) =>
    octavesNode.lineArt({ octaves: count, lacunarity, gain }, ctx, { field }, undefined)
const frequency = (field: Field, f: number) => frequencyNode.lineArt({ frequency: f }, ctx, { field }, undefined)
/** The pattern of the Grid tool as a chain of nodes. */
const chain = (n: GridNoise) => frequency(octaves(noise(n.seed, n.time), n.octaves, n.lacunarity, n.gain), n.noiseFreq)

/** The places of the Grid points, row by row. */
function gridPlaces({ xShapes, yShapes }: GridNoise): Places {
    const at = {
        x: new Float64Array(xShapes * yShapes),
        y: new Float64Array(xShapes * yShapes),
        z: new Float64Array(xShapes * yShapes),
    }
    for (let y = 0; y < yShapes; y++) {
        for (let x = 0; x < xShapes; x++) {
            at.x[y * xShapes + x] = x / xShapes
            at.y[y * xShapes + x] = y / yShapes
        }
    }
    return at
}

/** (dx, dy) of each place. */
function displacement(field: Field, at: Places, tolerance: number): Float32Array {
    const out = new Float32Array(at.x.length * 2)
    const values = new Float64Array(at.x.length)
    for (const variant of [0, 1] as const) {
        // old values in `out`: `sample` has to overwrite them
        values.fill(7)
        field.sample(at, { scale: 1, shift: 0, variant, tolerance }, values)
        for (let i = 0; i < values.length; i++) out[i * 2 + variant] = Math.fround(values[i])
    }
    return out
}

/** The index of the first value that differs; -1: all equal bit for bit. */
function firstDifference(a: Float32Array, b: Float32Array) {
    expect(a.length).toBe(b.length)
    return a.findIndex((v, i) => !Object.is(v, b[i]))
}

describe('pattern nodes', () => {
    it('a larger tolerance leaves out octaves', () => {
        const count = usefulOctaves(defaults, 0.01)
        expect(count).toBeLessThan(usefulOctaves(defaults))
        const at = gridPlaces(defaults)
        const fewer = displacement(chain({ ...defaults, octaves: count }), at, 1e-4)
        expect(firstDifference(displacement(chain(defaults), at, 0.01), fewer)).toBe(-1)
    })

    it('gives 0 when no octave counts and for an input with no wire', () => {
        const at = gridPlaces({ ...defaults, xShapes: 3, yShapes: 2 })
        const c: FieldContext = { scale: 1, shift: 0, variant: 0, tolerance: 10 }
        for (const field of [
            octaves(noise(0.4, 0.9), 16, 2, 0.5),
            octaves(ZERO_FIELD, 16, 2, 1),
            frequency(ZERO_FIELD, 3),
        ]) {
            const out = new Float64Array(6).fill(7)
            field.sample(at, c, out)
            expect(Array.from(out)).toEqual([0, 0, 0, 0, 0, 0])
        }
    })

    it('Octaves and Frequency multiply the shift as well as the scale', () => {
        const seen: FieldContext[] = []
        const input: Field = { cost: () => 1, sample: (_at, c, out) => (seen.push(c), void out.fill(0)) }
        const at = gridPlaces({ ...defaults, xShapes: 2, yShapes: 1 })
        const c: FieldContext = { scale: 3, shift: 5, variant: 0, tolerance: 0 }
        octaves(input, 3, 2, 0.5).sample(at, c, new Float64Array(2))
        expect(seen.map((s) => [s.scale, s.shift])).toEqual([
            [3, 5],
            [6, 10],
            [12, 20],
        ])
        seen.length = 0
        frequency(input, 4).sample(at, c, new Float64Array(2))
        expect(seen.map((s) => [s.scale, s.shift])).toEqual([[12, 20]])
    })

    // Each octave reads all places again, also of an input with no pattern. A stored graph can hold such a chain.
    it.each<[string, boolean, (i: number) => number]>([
        ['a field of cost 0', true, () => 1],
        ['no wire into the first one', false, () => 1],
        ['180 different gains', true, (i) => 1 - i * 0.001],
    ])('a chain of 180 Octaves of 16 octaves with no pattern is refused: %s', (_name, wired, gain) => {
        let calls = 0
        let field: Field = wired ? { ...ZERO_FIELD, cost: () => (calls++, 0) } : ZERO_FIELD
        for (let i = 0; i < 180; i++) field = octaves(field, 16, 2, gain(i))
        expect(() => workBudget()(field.cost(1e-4), 1)).toThrow('too much calculation')
        expect(calls).toBeLessThan(200_000)
    })

    it('Review Focus 2: three Octaves of 16 in a row are refused for 50,000 places', () => {
        let field = noise(0.4, 0.9)
        for (let i = 0; i < 3; i++) field = octaves(field, 16, 2, 1)
        const refused = 'This pattern needs too much calculation. Use fewer octaves or fewer points.'
        expect(() => workBudget()(field.cost(1e-4), 50_000)).toThrow(refused)
        const largest = chain({ ...defaults, octaves: 16, gain: 1 })
        expect(() => workBudget()(largest.cost(1e-4), 500 * 500 * 2)).not.toThrow()
        expect(() => workBudget()(Infinity, 0)).toThrow(refused)
    })

    it('the cost is the calculations and the passes that sample makes', () => {
        const at = gridPlaces({ ...defaults, xShapes: 1, yShapes: 1 })
        let calls = 0
        let passes = 0
        const input: Field = { cost: () => 1, sample: (_at, _c, out) => (calls++, void out.fill(1)) }
        /** Counts each time that the next node reads the field. */
        const read = (f: Field): Field => ({ ...f, sample: (...args) => (passes++, f.sample(...args)) })
        const field = frequency(read(octaves(read(octaves(read(input), 16, 2, 0.5)), 7, 2, 0.4)), 3)
        const costs = [1e-4, 0.01, 0.1, 0.9, 5].map((tolerance) => {
            calls = passes = 0
            field.sample(at, { scale: 1, shift: 0, variant: 0, tolerance }, new Float64Array(1))
            expect(field.cost(tolerance)).toBeCloseTo(calls + PASS_COST * passes, 9)
            return field.cost(tolerance)
        })
        expect(costs).toEqual([...costs].sort((a, b) => b - a))
        expect(costs[0]).toBeGreaterThan(costs[1])
        // Frequency reads its input also when no octave counts
        expect(costs.at(-1)).toBe(PASS_COST)
    })

    it('an octave with no pattern left does not take the values of the octave before it', () => {
        // the inner node counts one octave at the tolerance of the first outer octave, none at the second
        const one: Field = { cost: () => 1, sample: (_at, _c, out) => void out.fill(1) }
        const field = octaves(octaves(one, 1, 2, 0), 2, 2, 0.5)
        const out = new Float64Array(1)
        const at = gridPlaces({ ...defaults, xShapes: 1, yShapes: 1 })
        field.sample(at, { scale: 1, shift: 0, variant: 0, tolerance: 0.2 }, out)
        expect(out[0]).toBe(0.25)
    })

    // a stored graph can hold such chains: 16^n steps without a bound, also where every octave is too small to count
    it.each<[string, (i: number) => number]>([
        ['gain 1', () => 1],
        ['a gain just under 1', () => 0.99],
        ['another gain for each node', (i) => 0.9 + i * 0.0004],
        // 0.005 doubles with each of the 12 nodes, and then no octave counts
        ['gain 1 under 12 nodes of other gains', (i) => (i < 188 ? 1 : 0.9 + (i - 188) * 0.008)],
        ['a small gain under gain 1', (i) => (i < 100 ? 0.5 : 1)],
    ])('200 Octaves of 16 are refused in bounded time: %s', (_name, gain) => {
        let field = noise(0.4, 0.9)
        for (let i = 0; i < 200; i++) field = octaves(field, 16, 2, gain(i))
        for (const tolerance of [1e-4, 0.005]) {
            expect(() => workBudget()(field.cost(tolerance), 1)).toThrow('too much calculation')
        }
    })

    it('Frequency keeps every stored Noise Freq value', () => {
        const changed: number[] = []
        // 2,000 values over the whole slider, 0.1 to 3
        for (let k = 0; k < 290_000; k += 145) {
            const v = Number((0.1 + k * 0.00001).toFixed(5))
            if (sanitizeParams(frequencyNode.params, { frequency: v }).frequency !== v) changed.push(v)
        }
        expect(changed).toEqual([])
    })
})

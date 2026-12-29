import { describe, expect, it } from 'vitest'
import type { ParamValue, ToolContext } from '../define'
import { compileGraph } from '../graph/compile'
import { PASS_COST, workBudget, ZERO_FIELD, type Field, type FieldContext, type Places } from '../graph/field'
import { gridSheet } from '../grid/grid'
import { simplex3 } from '../noise'
import { defaultParams, sanitizeParams } from '../params'
import { warpNode } from './hills'
import {
    combineNode,
    frequencyNode,
    gradientNode,
    noiseNode,
    octavesNode,
    remapNode,
    rowNoiseNode,
    shiftNode,
    usefulOctaves,
    waveNode,
} from './patterns'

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
        rows: yShapes,
        sizeX: 1,
        sizeY: 1,
        frame: { w: 100, h: 100 },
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
        field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance }, values)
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
        const c: FieldContext = { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance: 10 }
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

    it('Octaves, Frequency and Shift with no pattern are no pattern', () => {
        // also a long chain, which costs nothing
        let chained = ZERO_FIELD
        for (let i = 0; i < 180; i++) chained = octaves(chained, 16, 2, 1)
        expect(chained).toBe(ZERO_FIELD)
        expect(frequency(ZERO_FIELD, 3)).toBe(ZERO_FIELD)
        expect(shiftNode.lineArt({ x: 0.5, y: 0 }, ctx, { field: ZERO_FIELD }, undefined)).toBe(ZERO_FIELD)
    })

    it('Octaves and Frequency multiply the shift as well as the scale', () => {
        const seen: FieldContext[] = []
        const input: Field = { cost: () => 1, sample: (_at, c, out) => (seen.push(c), void out.fill(0)) }
        const at = gridPlaces({ ...defaults, xShapes: 2, yShapes: 1 })
        const c: FieldContext = { scale: 3, shiftX: 5, shiftY: 7, variant: 0, tolerance: 0 }
        octaves(input, 3, 2, 0.5).sample(at, c, new Float64Array(2))
        expect(seen.map((s) => [s.scale, s.shiftX, s.shiftY])).toEqual([
            [3, 5, 7],
            [6, 10, 14],
            [12, 20, 28],
        ])
        seen.length = 0
        frequency(input, 4).sample(at, c, new Float64Array(2))
        expect(seen.map((s) => [s.scale, s.shiftX, s.shiftY])).toEqual([[12, 20, 28]])
    })

    // Each octave reads all places again, also of an input that costs nothing. A stored graph can hold such a chain.
    it.each<[string, (i: number) => number]>([
        ['equal gains', () => 1],
        ['180 different gains', (i) => 1 - i * 0.001],
    ])('a chain of 180 Octaves of 16 octaves on a field of cost 0 is refused: %s', (_name, gain) => {
        let calls = 0
        let field: Field = { ...ZERO_FIELD, cost: () => (calls++, 0) }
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
            field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance }, new Float64Array(1))
            expect(field.cost(tolerance)).toBeCloseTo(calls + PASS_COST * passes, 9)
            return field.cost(tolerance)
        })
        expect(costs).toEqual([...costs].sort((a, b) => b - a))
        expect(costs[0]).toBeGreaterThan(costs[1])
        // Frequency reads its input also when no octave counts
        expect(costs.at(-1)).toBe(PASS_COST)
    })

    it('Shift, Combine and Remap cost the calculations and the passes that sample makes', () => {
        const at = gridPlaces({ ...defaults, xShapes: 1, yShapes: 1 })
        let calls = 0
        const input: Field = { cost: () => 1, sample: (_at, _c, out) => (calls++, void out.fill(1)) }
        const [a, b] = [octaves(input, 16, 2, 0.5), octaves(input, 16, 2, 0.6)]
        const field = remap(combine(shift(a, 0.1, 0), b), 0, 0.5)
        const costs = [1e-4, 0.01, 0.1].map((tolerance) => {
            calls = 0
            field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance }, new Float64Array(1))
            // one pass for each octave, one each for Shift and Remap, two for Combine
            expect(field.cost(tolerance)).toBeCloseTo(calls + PASS_COST * (calls + 4), 9)
            return calls
        })
        expect(costs[0]).toBeGreaterThan(costs[1])
        expect(costs[1]).toBeGreaterThan(costs[2])
    })

    it('an octave with no pattern left does not take the values of the octave before it', () => {
        // the inner node counts one octave at the tolerance of the first outer octave, none at the second
        const one: Field = { cost: () => 1, sample: (_at, _c, out) => void out.fill(1) }
        const field = octaves(octaves(one, 1, 2, 0), 2, 2, 0.5)
        const out = new Float64Array(1)
        const at = gridPlaces({ ...defaults, xShapes: 1, yShapes: 1 })
        field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance: 0.2 }, out)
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

const wave = (p: { shape?: string; angle?: number; phase?: number }) =>
    waveNode.lineArt({ shape: 'sine', angle: 0, phase: 0, ...p }, ctx, {}, undefined)
const gradient = (p: { shape?: string; angle?: number }) =>
    gradientNode.lineArt({ shape: 'linear', angle: 0, ...p }, ctx, {}, undefined)
const shift = (field: Field, x: number, y: number) => shiftNode.lineArt({ x, y }, ctx, { field }, undefined)
const combine = (a: Field, b: Field, operation = 'add') => combineNode.lineArt({ operation }, ctx, { a, b }, undefined)
const remap = (field: Field, min: number, max: number, clamp = false) =>
    remapNode.lineArt({ min, max, clamp }, ctx, { field }, undefined)
const constant = (v: number): Field => ({ cost: () => 1, sample: (_at, _c, out) => void out.fill(v) })

/** The values of a field at these places of a source with `rows` rows. */
function valuesAt(field: Field, places: [number, number][], rows = 1, variant: 0 | 1 = 0) {
    const at = {
        x: Float64Array.from(places, (p) => p[0]),
        y: Float64Array.from(places, (p) => p[1]),
        z: new Float64Array(places.length),
        rows,
        sizeX: 1,
        sizeY: 1,
        frame: { w: 100, h: 100 },
    }
    // old values in `out`: `sample` has to overwrite them
    const out = new Float64Array(places.length).fill(7)
    field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance: 1e-4 }, out)
    return Array.from(out)
}
function expectClose(got: number[], want: number[]) {
    expect(got).toHaveLength(want.length)
    got.forEach((v, i) => expect(v, `value ${i}`).toBeCloseTo(want[i], 12))
}

describe('wave', () => {
    const along: [number, number][] = [0, 0.125, 0.25, 0.5, 0.75].map((t) => [t, 0.3])

    it.each([
        ['sine', [0, Math.SQRT1_2, 1, 0, -1]],
        ['triangle', [0, 0.5, 1, 0, -1]],
        ['saw', [0, 0.25, 0.5, -1, -0.5]],
        ['square', [1, 1, 1, -1, -1]],
    ] as const)('draws one period of a %s', (shape, want) => {
        expectClose(valuesAt(wave({ shape }), along), [...want])
        // angle 90 reads y
        const down = along.map(([x, y]): [number, number] => [y, x])
        expectClose(valuesAt(wave({ shape, angle: 90 }), down), [...want])
    })

    it('phase 0.25 moves the sine to its top', () => {
        expectClose(valuesAt(wave({ phase: 0.25 }), [[0, 0]]), [1])
    })

    // sin(360°) is not 0 in 64 bits: a value just under a jump would give the other side of it
    it.each([0, 90, 180, 270, 360])('has no stray value on a jump: angle %d', (angle) => {
        const across: [number, number][] = [0, 0.1, 0.3, 0.7, 0.9].map((v) => (angle % 180 === 0 ? [0, v] : [v, 0]))
        expect(valuesAt(wave({ shape: 'square', angle }), across)).toEqual([1, 1, 1, 1, 1])
    })
})

it('gradient', () => {
    const corners: [number, number][] = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
    ]
    expectClose(valuesAt(gradient({}), corners), [-1, 1, -1, 1])
    expectClose(valuesAt(gradient({ angle: 90 }), corners), [-1, -1, 1, 1])
    const places: [number, number][] = [
        [0.5, 0.5],
        [0.5, 0.25],
        [0, 0.5],
        [1, 1],
    ]
    expectClose(valuesAt(gradient({ shape: 'radial' }), places), [1, 0, -1, -1])
})

it('shift moves the pattern to the right and down by a part of the sheet', () => {
    const field = noise(0.4, 0.9)
    expectClose(valuesAt(shift(field, 0.1, 0.2), [[0.6, 0.5]]), valuesAt(field, [[0.5, 0.3]]))
    const tight = frequency(field, 3)
    expectClose(valuesAt(shift(tight, 0.1, 0.2), [[0.6, 0.5]]), valuesAt(tight, [[0.5, 0.3]]))
})

describe('row noise', () => {
    const field = rowNoiseNode.lineArt({ noiseScale: 3, noiseMorph: 0.08, seed: 0.4242 }, ctx, {}, undefined)

    it('row noise gives the noise of Waves bit for bit', () => {
        const z = 0.4242 * 1000
        for (const rows of [1, 49, 60, 400]) {
            const places: [number, number, number][] = []
            for (let i = 0; i < rows; i++) for (const x of [0, 1 / 3, 1]) places.push([x, i / rows, i])
            const got = valuesAt(
                field,
                places.map(([x, y]) => [x, y]),
                rows
            )
            const wrong = places.filter(([x, , i], k) => !Object.is(got[k], simplex3(x * 3 + z, i * 0.08, z * 0.37)))
            expect(wrong, `${rows} rows`).toEqual([])
        }
    })

    it('Review Focus 5: row noise changes smoothly behind other nodes', () => {
        const behind = shift(frequency(octaves(field, 3, 2, 0.5), 1.37), 0.013, 0.021)
        const down = Array.from({ length: 2000 }, (_, k): [number, number] => [0.3, k * 1e-4])
        const values = valuesAt(behind, down, 60)
        const steps = values.slice(1).map((v, k) => Math.abs(v - values[k]))
        expect(Math.max(...steps)).toBeLessThan(0.01)
        expect(Math.max(...steps)).toBeGreaterThan(0)
    })

    it('the two variants of row noise are different', () => {
        const places = [0.1, 0.4, 0.7].map((v): [number, number] => [v, v])
        const [a, b] = ([0, 1] as const).map((variant) => valuesAt(field, places, 60, variant))
        expect(a.filter((v, i) => v === b[i])).toEqual([])
    })
})

describe('combine', () => {
    const [a, b] = [gradient({}), gradient({ angle: 90 })]
    // a: -0.5 and 0.5, b: 0.8 and -0.4
    const places: [number, number][] = [
        [0.25, 0.9],
        [0.75, 0.3],
    ]

    it.each<[string, number[]]>([
        ['add', [0.3, 0.1]],
        ['multiply', [-0.4, -0.2]],
        ['min', [-0.5, -0.4]],
        ['max', [0.8, 0.5]],
    ])('%s; one wire passes the values on', (operation, want) => {
        expectClose(valuesAt(combine(a, b, operation), places), want)
        expect(valuesAt(combine(a, ZERO_FIELD, operation), places)).toEqual(valuesAt(a, places))
        expect(valuesAt(combine(ZERO_FIELD, b, operation), places)).toEqual(valuesAt(b, places))
    })

    it('samples the same field in both inputs one time', () => {
        let calls = 0
        const input: Field = { cost: () => 1, sample: (_at, _c, out) => (calls++, void out.fill(0.5)) }
        expect(valuesAt(combine(input, input), [[0, 0]])).toEqual([1])
        expect(calls).toBe(1)
    })
})

it('the seed goes through the nodes that change a pattern', () => {
    const seeded = noise(0.3, 0.9)
    expect(rowNoiseNode.lineArt({ noiseScale: 3, noiseMorph: 0.08, seed: 0.3 }, ctx, {}, undefined).seed).toBe(0.3)
    expect(remap(shift(frequency(octaves(seeded, 3, 2, 0.5), 2), 0.1, 0.2), 0, 1).seed).toBe(0.3)
    expect(remap(seeded, 0.5, 0.5).seed).toBe(0.3)
    expect(combine(wave({}), seeded).seed).toBe(0.3)
    expect(combine(noise(0, 0.9), seeded).seed).toBe(0)
    expect(wave({}).seed).toBeUndefined()
})

const warp = (field: Field, amount: number) => warpNode.lineArt({ warp: amount }, ctx, { field }, undefined)

it('the fold size goes with the seed', () => {
    const folded: Field = { ...constant(1), foldSize: 0.3 }
    const all: Field[] = [
        shift(folded, 0.1, 0.2),
        frequency(folded, 2),
        warp(folded, 0.6),
        octaves(folded, 3, 2, 0.5),
        remap(folded, 0, 1),
        remap(folded, 0.5, 0.5),
        combine(folded, wave({})),
        combine(wave({}), folded),
        combine(folded, { ...folded, foldSize: 0.7 }),
    ]
    expect(all.map((f) => f.foldSize)).toEqual(all.map(() => 0.3))
    expect(shift(wave({}), 0.1, 0.2).foldSize).toBeUndefined()
})

describe('the peak of a pattern', () => {
    const high: Field = { ...constant(1), peak: 1.35 }
    const plain = noise(0.3, 0.9)

    it.each<[string, Field, number]>([
        ['Shift', shift(high, 0.1, 0.2), 1.35],
        ['Frequency', frequency(high, 2), 1.35],
        ['Warp', warp(high, 0.6), 1.35],
        ['Octaves', octaves(high, 3, 2, 0.5), 1.35 * 0.875],
        ['Octaves with Gain 1', octaves(high, 4, 2, 1), 1.35 * 2],
        ['Octaves of a pattern with no peak', octaves(plain, 4, 2, 1), 2],
        ['Remap 0 to 1', remap(high, 0, 1), 1.175],
        ['Remap 1 to 0', remap(high, 1, 0), 1.175],
        ['Remap -1 to 0', remap(high, -1, 0), 1.175],
        ['Remap with Clamp', remap(high, -1, 1, true), 1],
        ['Remap 0 to 0.5 with Clamp', remap(high, 0, 0.5, true), 0.5],
        ['Remap of a pattern with no peak', remap(plain, 0, 0.5), 0.5],
        ['Remap to one value', remap(high, -0.4, -0.4), 0.4],
        ['Combine add', combine(high, plain), 2.35],
        ['Combine multiply', combine(high, high, 'multiply'), 1.35 * 1.35],
        ['Combine min', combine(plain, high, 'min'), 1.35],
        ['Combine max', combine(high, plain, 'max'), 1.35],
    ])('%s', (_name, field, want) => {
        expect(field.peak).toBeCloseTo(want, 12)
    })

    it('a chain with no finite peak still gives its values', () => {
        let field = high
        for (let i = 0; i < 15; i++) field = combine(field, field, 'multiply')
        expect(field.peak).toBe(Infinity)
        const flat = remap(plain, 0, 0)
        const nodes = [remap(field, -1, 1), remap(field, 0, 1, true), combine(field, flat, 'multiply')]
        for (const node of nodes) expect(valuesAt(node, [[0, 0]]).every(Number.isFinite)).toBe(true)
        expect(remap(field, 0.2, 0.2).peak).toBe(0.2)
    })
})

it('Shift keeps the side, Frequency does not', () => {
    const cloth: Field = {
        cost: () => 1,
        sideMax: (frame) => frame.w / 10,
        sample(_at, _c, out, side) {
            out.fill(1)
            side?.x.fill(2)
        },
    }
    const at = gridPlaces({ ...defaults, xShapes: 2, yShapes: 1 })
    const sideOf = (field: Field) => {
        const side = { x: new Float64Array(2), y: new Float64Array(2) }
        const c: FieldContext = { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance: 1e-4 }
        field.sample(at, c, new Float64Array(2), side)
        return [...side.x, ...side.y]
    }
    const shifted = shift(cloth, 0.1, 0.2)
    expect(sideOf(shifted)).toEqual([2, 2, 0, 0])
    expect(shifted.sideMax!({ w: 180, h: 267 })).toBe(18)
    expect(shift(wave({}), 0.1, 0.2).sideMax).toBeUndefined()
    const without = [
        frequency(cloth, 1),
        warp(cloth, 0.6),
        octaves(cloth, 3, 2, 0.5),
        remap(cloth, 0, 1),
        combine(cloth, cloth),
    ]
    for (const field of without) {
        expect(sideOf(field)).toEqual([0, 0, 0, 0])
        expect(field.sideMax).toBeUndefined()
    }
})

it('remap', () => {
    const over = (v: number, clamp?: boolean) => valuesAt(remap(constant(v), 0, 1, clamp), [[0, 0]])[0]
    expect([-1, 0, 1].map((v) => over(v))).toEqual([0, 0.5, 1])
    const sum = combine(constant(1), constant(1))
    expect(valuesAt(remap(sum, 0, 1), [[0, 0]])).toEqual([1.5])
    expect(valuesAt(remap(sum, 0, 1, true), [[0, 0]])).toEqual([1])
    // equal ends: a constant, the input is not read
    const unread: Field = {
        cost: () => Infinity,
        sample: () => {
            throw new Error('sampled')
        },
    }
    const flat = remap(unread, 0.3, 0.3)
    expect(valuesAt(flat, [[0, 0]])).toEqual([0.3])
    expect(flat.cost(1e-4)).toBe(0)
})

describe('Review Focus 3: 100 Combine nodes with one node in both inputs', () => {
    it.each<[string, (field: Field) => Field]>([
        ['direct', (f) => f],
        ['through a Remap on one side', (f) => remap(f, -1, 1)],
        ['through a Remap to half the range', (f) => remap(f, 0, 1)],
    ])('are refused: %s', (_name, side) => {
        let calls = 0
        let field: Field = { ...noise(0.4, 0.9), cost: () => (calls++, 1) }
        for (let i = 0; i < 100; i++) field = combine(field, side(field))
        expect(() => workBudget()(field.cost(1e-4), 1)).toThrow('too much calculation')
        expect(calls).toBeLessThan(1000)
    })

    // Each level asks at another tolerance, so no kept cost answers, and each asks a branch just under `MAX_COST`.
    it.each<[string, (tree: Field, chain: Field) => Field]>([
        ['before the chain', (tree, chain) => combine(tree, chain)],
        ['after the chain', (tree, chain) => combine(chain, tree)],
        ['before the chain, below other nodes', (tree, chain) => combine(frequency(shift(tree, 0, 0), 1), chain)],
        ['before the chain, below an Octaves', (tree, chain) => combine(octaves(tree, 1, 2, 0.5), chain)],
    ])('a heavy branch at each level is refused in bounded time: %s', (_name, level) => {
        let calls = 0
        let tree: Field = { ...ZERO_FIELD, cost: () => (calls++, 0) }
        for (let i = 0; i < 15; i++) tree = combine(tree, remap(tree, 0, 0.301 + i * 0.007))
        let field = tree
        for (let i = 0; i < 150; i++) field = level(tree, field)
        expect(() => workBudget()(field.cost(1e-4), 1)).toThrow('too much calculation')
        expect(calls).toBeLessThan(200_000)
    })
})

describe('the new patterns draw through Displace Points', () => {
    /** Grid Points → Displace Points → Grid Lines, with these nodes and wires for the pattern. */
    const draw = (nodes: [string, string][], wires: [string, string, string][], over: Record<string, ParamValue>) => {
        const all: [string, string][] = [
            ['points', 'grid-points'],
            ['displace', 'displace-points'],
            ['lines', 'grid-lines'],
            ['pens', 'fabric-pens'],
            ['colours', 'grid-colours'],
            ['plot', 'plot'],
        ]
        const chain: [string, string, string][] = [
            ['points', 'displace', 'points'],
            ['displace', 'lines', 'points'],
            ['lines', 'pens', 'shapes'],
            ['pens', 'colours', 'shapes'],
            ['colours', 'plot', 'art'],
        ]
        const tool = compileGraph({
            nodes: [...all, ...nodes].map(([id, type]) => ({ id, type })),
            wires: [...chain, ...wires].map(([from, to, input]) => ({ from, to, input })),
        })
        const values: Record<string, ParamValue> = {
            ...defaultParams(tool.params),
            columns: 6,
            rows: 5,
            xAmount: 0.3,
            yAmount: 0.3,
        }
        for (const [flat, { node, key }] of Object.entries(tool.owners)) {
            if (node === 'new' && Object.hasOwn(over, key)) values[flat] = over[key]
        }
        const frame = { w: 100, h: 150 }
        return tool.lineArt(values, { frame }, tool.prepare!(values, { frame })).flatMap((l) => [...l.points])
    }
    const straight = draw([], [], {})

    it.each<[string, string[], Record<string, ParamValue>]>([
        ['row-noise', [], {}],
        ['hills', [], {}],
        ['warp', ['field'], {}],
        ['wave', [], {}],
        ['gradient', [], {}],
        ['shift', ['field'], { x: 0.2 }],
        ['combine', ['a', 'b'], {}],
        ['remap', ['field'], { min: 0 }],
    ])('%s', (type, inputs, over) => {
        const points = draw(
            [['new', type], ...inputs.map((key): [string, string] => [`noise-${key}`, 'noise'])],
            [['new', 'displace', 'x'], ...inputs.map((key): [string, string, string] => [`noise-${key}`, 'new', key])],
            over
        )
        expect(points).toHaveLength(straight.length)
        expect(points.every(Number.isFinite)).toBe(true)
        expect(points).not.toEqual(straight)
    })
})

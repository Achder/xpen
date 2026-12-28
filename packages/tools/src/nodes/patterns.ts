import { defineNode } from '../graph/types'
import { MAX_COST, PASS_COST, ZERO_FIELD, type Field } from '../graph/field'
import { gridSheet } from '../grid/grid'
import { simplex3 } from '../noise'
import { wavesSheet } from '../waves/waves'

const field = { key: 'field', label: 'Field', type: 'field' } as const

/** Simplex noise; `seed` moves it across the plane, `time` through the third direction. */
export const noiseNode = defineNode({
    type: 'noise',
    name: 'Noise',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: { seed: gridSheet.seed, time: gridSheet.time },
    lineArt: ({ seed, time }) => ({
        seed,
        cost: () => 1,
        sample(at, ctx, out) {
            const { x, y, z } = at
            const { scale, shiftX, shiftY } = ctx
            // variant 1 reads far away, so it is independent of variant 0
            const v = ctx.variant * 1000
            for (let i = 0, n = x.length; i < n; i++) {
                out[i] = simplex3(
                    x[i] * scale + shiftX + v + seed,
                    y[i] * scale + shiftY + v + seed,
                    z[i] * scale + time
                )
            }
        },
    }),
})

/** `row / rows * rows` can miss the row in its last digit: a value next to a whole number becomes that number. */
function whole(r: number) {
    const nearest = Math.round(r)
    return Math.abs(r - nearest) < 1e-9 ? nearest : r
}

/** Noise along each row that changes from one row to the next, as the Waves tool has it. */
export const rowNoiseNode = defineNode({
    type: 'row-noise',
    name: 'Row Noise',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: { noiseScale: wavesSheet.noiseScale, noiseMorph: wavesSheet.noiseMorph, seed: wavesSheet.seed },
    lineArt: ({ noiseScale, noiseMorph, seed }) => ({
        seed,
        cost: () => 1,
        // the order of the operations decides the last bits
        sample({ x, y, rows }, { scale, shiftX, shiftY, variant }, out) {
            const z = seed * 1000
            const v = variant * 1000
            for (let i = 0, n = x.length; i < n; i++) {
                const row = whole((y[i] * scale + shiftY) * rows)
                out[i] = simplex3((x[i] * scale + shiftX) * noiseScale + v + z, row * noiseMorph, z * 0.37)
            }
        },
    }),
})

/** The direction of an angle. The rounding errors at 90°, 180°, … become 0: they would put places across a jump. */
function direction(degrees: number) {
    const exact = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v)
    const angle = (degrees * Math.PI) / 180
    return { cos: exact(Math.cos(angle)), sin: exact(Math.sin(angle)) }
}

/** One period for each 1 of `t`, from -1 to 1. All but the square start at 0 and rise. */
function waveOf(shape: string): (t: number) => number {
    switch (shape) {
        case 'triangle':
            return (t) => 1 - 4 * Math.abs(t + 0.25 - Math.floor(t + 0.25) - 0.5)
        case 'saw':
            return (t) => 2 * (t - Math.floor(t + 0.5))
        case 'square':
            return (t) => (t - Math.floor(t) < 0.5 ? 1 : -1)
        default:
            return (t) => Math.sin(2 * Math.PI * t)
    }
}

/** Straight waves over the sheet. */
export const waveNode = defineNode({
    type: 'wave',
    name: 'Wave',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: {
        shape: {
            kind: 'select',
            label: 'Shape',
            section: 'Wave',
            options: [
                { value: 'sine', label: 'Sine', glyph: 'sine' },
                { value: 'triangle', label: 'Triangle', glyph: 'triangle' },
                { value: 'saw', label: 'Saw', glyph: 'saw' },
                { value: 'square', label: 'Square', glyph: 'square' },
            ],
            default: 'sine',
            hint: 'The form of each wave.',
        },
        angle: {
            kind: 'number',
            label: 'Angle',
            section: 'Wave',
            min: 0,
            max: 360,
            default: 0,
            step: 1,
            hint: 'The direction in which the waves follow each other.',
            control: 'dial',
            unit: '°',
        },
        phase: {
            kind: 'number',
            label: 'Phase',
            section: 'Wave',
            min: 0,
            max: 1,
            default: 0,
            step: 0.001,
            hint: 'Slides the waves along: 1 is one whole wave.',
            visual: 'phase',
        },
    },
    lineArt({ shape, angle, phase }) {
        const { cos, sin } = direction(angle)
        const value = waveOf(shape)
        return {
            cost: () => 1,
            sample({ x, y }, { scale, shiftX, shiftY }, out) {
                for (let i = 0, n = x.length; i < n; i++) {
                    out[i] = value((x[i] * scale + shiftX) * cos + (y[i] * scale + shiftY) * sin + phase)
                }
            },
        }
    },
})

/** A value limited to -1 to 1. */
const inUnits = (v: number) => Math.max(-1, Math.min(1, v))

/** One slope over the sheet, or a hill in its middle; outside its ends it keeps the end value. */
export const gradientNode = defineNode({
    type: 'gradient',
    name: 'Gradient',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: {
        shape: {
            kind: 'select',
            label: 'Shape',
            section: 'Gradient',
            options: [
                { value: 'linear', label: 'Linear' },
                { value: 'radial', label: 'Radial' },
            ],
            default: 'linear',
            hint: 'Linear rises from one side to the other, radial from the edges to the center.',
        },
        angle: {
            kind: 'number',
            label: 'Angle',
            section: 'Gradient',
            min: 0,
            max: 360,
            default: 0,
            step: 1,
            visibleWhen: (p) => p.shape === 'linear',
            hint: 'The direction in which the values rise.',
            control: 'dial',
            unit: '°',
        },
    },
    lineArt({ shape, angle }) {
        const { cos, sin } = direction(angle)
        const value =
            shape === 'radial'
                ? (x: number, y: number) => 1 - 4 * Math.hypot(x, y)
                : (x: number, y: number) => 2 * (x * cos + y * sin)
        return {
            cost: () => 1,
            sample({ x, y }, { scale, shiftX, shiftY }, out) {
                for (let i = 0, n = x.length; i < n; i++) {
                    out[i] = inUnits(value(x[i] * scale + shiftX - 0.5, y[i] * scale + shiftY - 0.5))
                }
            },
        }
    },
})

// octaves whose summed amplitude is below this move points by less than 0.1 px
const minAmplitude = 1e-4

/** The octaves that count: the ones left out move a point by less than `minAmp` together (in field units). */
export function usefulOctaves({ octaves, gain }: { octaves: number; gain: number }, minAmp = minAmplitude) {
    let count = 0
    let amp = 0.5
    while (count < octaves && (gain >= 1 || amp / (1 - gain) >= minAmp)) {
        count++
        amp *= gain
    }
    return count
}

/**
 * The cost of the octaves that count at a tolerance. Bounded for a chain of these nodes: each octave costs at least one
 * pass, and it stops above the limit.
 */
function octavesCost(octaves: number, gain: number, input: Field): Field['cost'] {
    const known = new Map<number, number>()
    return (tolerance, limit = MAX_COST) => {
        const done = known.get(tolerance)
        if (done !== undefined) return done
        const count = usefulOctaves({ octaves, gain }, tolerance)
        let sum = 0
        let amp = 0.5
        for (let o = 0; o < count && sum <= limit; o++) {
            sum += input.cost(tolerance / amp, limit - sum) + PASS_COST
            amp *= gain
        }
        // a cost above the limit is not kept: another caller can have a larger limit
        if (sum > limit) return Infinity
        known.set(tolerance, sum)
        return sum
    }
}

/** The largest value of all octaves together, for an input from -1 to 1. */
function amplitudeSum(octaves: number, gain: number) {
    let sum = 0
    let amp = 0.5
    for (let o = 0; o < octaves; o++) {
        sum += amp
        amp *= gain
    }
    return sum
}

/** Adds finer copies of the input on top of each other (fbm). */
export const octavesNode = defineNode({
    type: 'octaves',
    name: 'Octaves',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: { octaves: gridSheet.octaves, lacunarity: gridSheet.lacunarity, gain: gridSheet.gain },
    lineArt({ octaves, lacunarity, gain }, _ctx, { field: input }) {
        if (input === ZERO_FIELD) return input
        return {
            seed: input.seed,
            foldSize: input.foldSize,
            peak: (input.peak ?? 1) * amplitudeSum(octaves, gain),
            cost: octavesCost(octaves, gain, input),
            sample(at, ctx, out) {
                const n = at.x.length
                const count = usefulOctaves({ octaves, gain }, ctx.tolerance)
                const one = new Float64Array(n)
                const { variant, tolerance } = ctx
                let { scale, shiftX, shiftY } = ctx
                let amp = 0.5
                out.fill(0, 0, n)
                for (let o = 0; o < count; o++) {
                    input.sample(at, { scale, shiftX, shiftY, variant, tolerance: tolerance / amp }, one)
                    for (let i = 0; i < n; i++) out[i] += amp * one[i]
                    scale *= lacunarity
                    shiftX *= lacunarity
                    shiftY *= lacunarity
                    amp *= gain
                }
            },
        }
    },
})

/** Makes the pattern of the input tighter or wider. */
export const frequencyNode = defineNode({
    type: 'frequency',
    name: 'Frequency',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: {
        // The slider has the range of the Grid sheet. The reset of that sheet (0.001) would make the pattern almost flat
        // here, where the minimum is 0.
        frequency: {
            ...gridSheet.noiseFreq,
            label: 'Frequency',
            min: 0,
            max: 50,
            reset: 1,
            slider: { min: 0.1, max: 3 },
        },
    },
    lineArt({ frequency }, _ctx, { field: input }) {
        if (input === ZERO_FIELD) return input
        return {
            seed: input.seed,
            foldSize: input.foldSize,
            peak: input.peak,
            cost: (tolerance, limit) => input.cost(tolerance, limit) + PASS_COST,
            sample(at, ctx, out) {
                const { scale, shiftX, shiftY } = ctx
                input.sample(
                    at,
                    { ...ctx, scale: scale * frequency, shiftX: shiftX * frequency, shiftY: shiftY * frequency },
                    out
                )
            },
        }
    },
})

/** Moves the pattern of the input over the sheet. */
export const shiftNode = defineNode({
    type: 'shift',
    name: 'Shift',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: {
        x: {
            kind: 'number',
            label: 'x',
            section: 'Shift',
            min: -1,
            max: 1,
            default: 0,
            step: 0.001,
            hint: 'Moves the pattern to the right, or to the left below 0.',
            visual: 'offset',
        },
        y: {
            kind: 'number',
            label: 'y',
            section: 'Shift',
            min: -1,
            max: 1,
            default: 0,
            step: 0.001,
            hint: 'Moves the pattern down, or up below 0.',
            visual: 'offset',
        },
    },
    lineArt({ x, y }, _ctx, { field: input }) {
        if (input === ZERO_FIELD) return input
        return {
            seed: input.seed,
            foldSize: input.foldSize,
            peak: input.peak,
            sideMax: input.sideMax,
            cost: (tolerance, limit) => input.cost(tolerance, limit) + PASS_COST,
            sample(at, ctx, out, side) {
                input.sample(at, { ...ctx, shiftX: ctx.shiftX - x, shiftY: ctx.shiftY - y }, out, side)
            },
        }
    },
})

function operationOf(operation: string): (a: number, b: number) => number {
    switch (operation) {
        case 'multiply':
            return (a, b) => a * b
        case 'min':
            return (a, b) => Math.min(a, b)
        case 'max':
            return (a, b) => Math.max(a, b)
        default:
            return (a, b) => a + b
    }
}

/**
 * The cost of two inputs. Kept by tolerance: a chain with one node in both inputs would ask 2^n times. It stops above
 * the limit. The same field in both inputs counts two times, although it is sampled one time.
 */
function combineCost(a: Field, b: Field): Field['cost'] {
    const known = new Map<number, number>()
    return (tolerance, limit = MAX_COST) => {
        const done = known.get(tolerance)
        if (done !== undefined) return done
        let sum = a.cost(tolerance / 2, limit) + PASS_COST
        if (sum <= limit) sum += b.cost(tolerance / 2, limit - sum) + PASS_COST
        if (sum > limit) return Infinity
        known.set(tolerance, sum)
        return sum
    }
}

/** Makes one pattern of two. With one wire it gives that input: a 0 for the other would make "multiply" flat. */
export const combineNode = defineNode({
    type: 'combine',
    name: 'Combine',
    category: 'pattern',
    inputs: [
        { key: 'a', label: 'a', type: 'field' },
        { key: 'b', label: 'b', type: 'field' },
    ],
    output: 'field',
    params: {
        operation: {
            kind: 'select',
            label: 'Operation',
            section: 'Combine',
            options: [
                { value: 'add', label: 'Add' },
                { value: 'multiply', label: 'Multiply' },
                { value: 'min', label: 'Minimum' },
                { value: 'max', label: 'Maximum' },
            ],
            default: 'add',
            hint: 'How the two patterns become one. With one wire, that pattern passes through.',
        },
    },
    lineArt({ operation }, _ctx, { a, b }) {
        if (a === ZERO_FIELD) return b
        if (b === ZERO_FIELD) return a
        const value = operationOf(operation)
        // the smaller of two values can be the one further below 0
        const peak = operationOf(operation === 'min' ? 'max' : operation)
        return {
            seed: a.seed ?? b.seed,
            foldSize: a.foldSize ?? b.foldSize,
            peak: peak(a.peak ?? 1, b.peak ?? 1),
            cost: combineCost(a, b),
            sample(at, ctx, out) {
                const half = { ...ctx, tolerance: ctx.tolerance / 2 }
                const second = a === b ? out : new Float64Array(at.x.length)
                a.sample(at, half, out)
                if (a !== b) b.sample(at, half, second)
                for (let i = 0, n = at.x.length; i < n; i++) out[i] = value(out[i], second[i])
            },
        }
    },
})

/** Moves the values of the input, -1 to 1, into another range. */
export const remapNode = defineNode({
    type: 'remap',
    name: 'Remap',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: {
        min: {
            kind: 'number',
            label: 'Min',
            section: 'Remap',
            min: -1,
            max: 1,
            default: -1,
            step: 0.001,
            hint: 'The new value where the pattern is -1.',
        },
        max: {
            kind: 'number',
            label: 'Max',
            section: 'Remap',
            min: -1,
            max: 1,
            default: 1,
            step: 0.001,
            hint: 'The new value where the pattern is 1.',
        },
        clamp: {
            kind: 'toggle',
            label: 'Clamp',
            section: 'Remap',
            default: false,
            hint: 'Keeps the values between Min and Max, also where the pattern is stronger.',
        },
    },
    lineArt({ min, max, clamp }, _ctx, { field: input }) {
        const range = max - min
        const { seed, foldSize } = input
        if (range === 0) {
            return {
                seed,
                foldSize,
                peak: Math.abs(min),
                cost: () => 0,
                sample: (at, _ctx, out) => void out.fill(min, 0, at.x.length),
            }
        }
        const remapped = (v: number) => min + ((v + 1) / 2) * range
        const inputPeak = clamp ? 1 : (input.peak ?? 1)
        /** The input may be less exact where the range gets smaller. */
        const inputTolerance = (tolerance: number) => (tolerance * 2) / Math.abs(range)
        return {
            seed,
            foldSize,
            peak: Math.max(Math.abs(remapped(-inputPeak)), Math.abs(remapped(inputPeak))),
            cost: (tolerance, limit) => input.cost(inputTolerance(tolerance), limit) + PASS_COST,
            sample(at, ctx, out) {
                input.sample(at, { ...ctx, tolerance: inputTolerance(ctx.tolerance) }, out)
                for (let i = 0, n = at.x.length; i < n; i++) {
                    out[i] = remapped(clamp ? inUnits(out[i]) : out[i])
                }
            },
        }
    },
})

import { defineNode } from '../graph/types'
import { MAX_COST, type Field } from '../graph/field'
import { gridSheet } from '../grid/grid'
import { simplex3 } from '../noise'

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
        cost: () => 1,
        sample(at, ctx, out) {
            const { x, y, z } = at
            const scale = ctx.scale
            const s = ctx.shift
            // variant 1 reads far away, so it is independent of variant 0
            const v = ctx.variant * 1000
            for (let i = 0, n = x.length; i < n; i++) {
                out[i] = simplex3(x[i] * scale + s + v + seed, y[i] * scale + s + v + seed, z[i] * scale + time)
            }
        },
    }),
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
 * The cost of the octaves that count at a tolerance. Bounded for a chain of these nodes: it stops above `MAX_COST` and
 * at the first octave with no pattern left (the later ones have none either), and `sample` asks again for free.
 */
function octavesCost(octaves: number, gain: number, input: Field): Field['cost'] {
    const known = new Map<number, number>()
    return (tolerance) => {
        const done = known.get(tolerance)
        if (done !== undefined) return done
        const count = usefulOctaves({ octaves, gain }, tolerance)
        let sum = 0
        let amp = 0.5
        for (let o = 0; o < count && sum <= MAX_COST; o++) {
            const cost = input.cost(tolerance / amp)
            if (cost === 0) break
            sum += cost
            amp *= gain
        }
        const cost = sum <= MAX_COST ? sum : Infinity
        known.set(tolerance, cost)
        return cost
    }
}

/** Adds finer copies of the input on top of each other (fbm). */
export const octavesNode = defineNode({
    type: 'octaves',
    name: 'Octaves',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: { octaves: gridSheet.octaves, lacunarity: gridSheet.lacunarity, gain: gridSheet.gain },
    lineArt: ({ octaves, lacunarity, gain }, _ctx, { field: input }) => ({
        cost: octavesCost(octaves, gain, input),
        sample(at, ctx, out) {
            const n = at.x.length
            const count = usefulOctaves({ octaves, gain }, ctx.tolerance)
            const one = new Float64Array(n)
            const { variant, tolerance } = ctx
            let { scale, shift } = ctx
            let amp = 0.5
            // An input of cost 0 has no pattern (left), so it is the same for each octave after this one. Sampled each
            // time, a chain of these nodes would take 16 times longer per node, and the work limit would not stop it.
            let flat = false
            out.fill(0, 0, n)
            for (let o = 0; o < count; o++) {
                if (!flat) {
                    flat = input.cost(tolerance / amp) === 0
                    input.sample(at, { scale, shift, variant, tolerance: tolerance / amp }, one)
                }
                for (let i = 0; i < n; i++) out[i] += amp * one[i]
                scale *= lacunarity
                shift *= lacunarity
                amp *= gain
            }
        },
    }),
})

/** Makes the pattern of the input tighter or wider. */
export const frequencyNode = defineNode({
    type: 'frequency',
    name: 'Frequency',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: {
        // usual: 0.1 to 3, the range of the Grid sheet. Its reset (0.001) would make the pattern almost flat here, where
        // the minimum is 0.
        frequency: { ...gridSheet.noiseFreq, label: 'Frequency', min: 0, max: 50, reset: 1, usualRange: 2.9 },
    },
    lineArt: ({ frequency }, _ctx, { field: input }) => ({
        cost: input.cost,
        sample(at, ctx, out) {
            input.sample(at, { ...ctx, scale: ctx.scale * frequency, shift: ctx.shift * frequency }, out)
        },
    }),
})

import { describe, expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { checkWork, ZERO_FIELD, type Field, type FieldContext, type Places } from '../graph/field'
import { computeDisplacement, usefulOctaves, type GridNoise } from '../grid/field'
import { gridSheet } from '../grid/grid'
import { sanitizeParams } from '../params'
import { frequencyNode, noiseNode, octavesNode } from './patterns'

const ctx = {} as ToolContext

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
const other = { noiseFreq: 1.7, time: 0.3, octaves: 4, lacunarity: 1.6, gain: 0.6, seed: 0.77 }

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

/** (dx, dy) of each place, as `computeDisplacement` lays them out. */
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
    it.each([
        ['the Grid defaults', defaults],
        ['other values', { ...defaults, ...other }],
        ['gain 1', { ...defaults, ...other, gain: 1 }],
    ])('gives computeDisplacement bit for bit: %s', (_name, n) => {
        const expected = computeDisplacement(n, 0, n.yShapes)
        expect(firstDifference(displacement(chain(n), gridPlaces(n), 1e-4), expected)).toBe(-1)
    })

    it('a larger tolerance leaves out octaves', () => {
        const count = usefulOctaves(defaults, 0.01)
        expect(count).toBeLessThan(usefulOctaves(defaults))
        const expected = computeDisplacement(defaults, 0, defaults.yShapes, count)
        expect(firstDifference(displacement(chain(defaults), gridPlaces(defaults), 0.01), expected)).toBe(-1)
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

    // the work limit cannot stop this chain: its cost is 0, but 8 nodes of 16 octaves are 4e9 samples
    it('Octaves samples an input with no pattern one time', () => {
        let calls = 0
        let field: Field = {
            cost: 0,
            sample: (at, c, out) => {
                // stops a broken chain early, so that the test fails and does not hang
                if (++calls > 1) throw new Error('sampled again')
                ZERO_FIELD.sample(at, c, out)
            },
        }
        for (let i = 0; i < 8; i++) field = octaves(field, 16, 2, 1)
        checkWork(field, 500_000)
        const at = gridPlaces({ ...defaults, xShapes: 3, yShapes: 2 })
        field.sample(at, { scale: 1, shift: 0, variant: 0, tolerance: 0 }, new Float64Array(6))
        expect(calls).toBe(1)
    })

    it('Review Focus 2: three Octaves of 16 in a row are refused for 50,000 places', () => {
        let field = noise(0.4, 0.9)
        for (let i = 0; i < 3; i++) field = octaves(field, 16, 2, 1)
        const refused = 'This pattern needs too much calculation. Use fewer octaves or fewer points.'
        expect(() => checkWork(field, 50_000)).toThrow(refused)
        expect(() => checkWork(chain({ ...defaults, octaves: 16 }), 500 * 500 * 2)).not.toThrow()
        expect(() => checkWork({ ...ZERO_FIELD, cost: Infinity }, 0)).toThrow(refused)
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

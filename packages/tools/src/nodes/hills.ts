import { displaceSheet, layerNoise } from '../displace/displace'
import { MAX_COST, PASS_COST, shortSides, ZERO_FIELD, type FieldContext, type Places } from '../graph/field'
import { defineNode } from '../graph/types'

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => x * x * (3 - 2 * x)

/**
 * Where a pattern is read, in short sides: the shift is a part of the sheet, as in the other patterns. New arrays, so a
 * node can write in them. Plain loops: `map` with a function took about a third of the time of a Warp.
 */
function placesIn(at: Places, { scale, shiftX, shiftY }: FieldContext) {
    const { x: fromX, y: fromY } = shortSides(at)
    const moveX = shiftX * at.sizeX
    const moveY = shiftY * at.sizeY
    const n = fromX.length
    const x = new Float64Array(n)
    const y = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        x[i] = fromX[i] * scale + moveX
        y[i] = fromY[i] * scale + moveY
    }
    return { x, y }
}

/** The places as parts of the sheet. */
function partsOf(short: Float64Array, size: number): Float64Array {
    const parts = new Float64Array(short.length)
    for (let i = 0; i < parts.length; i++) parts[i] = short[i] / size
    return parts
}

/** Layers of noise as hills, 0 to 1, as the Displace tool has them; round on each sheet. */
export const hillsNode = defineNode({
    type: 'hills',
    name: 'Hills',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: { style: displaceSheet.style, octaves: displaceSheet.octaves, seed: displaceSheet.seed },
    lineArt({ style, octaves: count, seed }) {
        const octaves = Math.max(1, Math.round(count))
        return {
            seed,
            cost: () => octaves,
            // the order of the operations decides the last bits
            sample(at, ctx, out) {
                const layer = layerNoise(seed, ctx.variant)
                const shape = (x: number, y: number): number => {
                    let sum = 0
                    let norm = 0
                    let amp = 1
                    let f = 1
                    for (let i = 0; i < octaves; i++) {
                        const n = layer(x * f, y * f, i)
                        if (style === 'ridged') sum += amp * (1 - Math.abs(n)) ** 2
                        else if (style === 'billow') sum += amp * Math.abs(n)
                        else sum += amp * (0.5 + 0.5 * n)
                        norm += amp
                        amp *= 0.5
                        f *= 2.03
                    }
                    const v = sum / norm
                    if (style === 'ridged') return clamp01((v - 0.25) / 0.6) ** 1.5
                    if (style === 'billow') return clamp01(v * 1.8)
                    const h = clamp01((v - 0.5) * 1.6 + 0.5)
                    if (style !== 'stepped') return h
                    // soft steps: flat shelves joined by short slopes
                    const k = h * 6
                    const step = Math.floor(k)
                    return (step + smooth(clamp01((k - step - 0.5) * 3 + 0.5))) / 6
                }
                const { x, y } = placesIn(at, ctx)
                for (let i = 0, n = x.length; i < n; i++) out[i] = shape(x[i], y[i])
            },
        }
    },
})

/** Reads the input at places pushed by two slower noises, so its forms swirl. */
export const warpNode = defineNode({
    type: 'warp',
    name: 'Warp',
    category: 'pattern',
    inputs: [{ key: 'field', label: 'Field', type: 'field' }],
    output: 'field',
    // the hint of the sheet speaks of hills, but the input can be any pattern
    params: { warp: { ...displaceSheet.warp, hint: 'How much the pattern twists and swirls.' } },
    lineArt({ warp }, _ctx, { field: input }) {
        if (warp === 0 || input === ZERO_FIELD) return input
        // the two noises and the pass
        const own = 2 + PASS_COST
        return {
            seed: input.seed,
            foldSize: input.foldSize,
            peak: input.peak,
            cost: (tolerance, limit = MAX_COST) => input.cost(tolerance, limit - own) + own,
            sample(at, ctx, out) {
                const layer = layerNoise(input.seed ?? 0, ctx.variant)
                const { x: shortX, y: shortY } = placesIn(at, ctx)
                const { z, rows, sizeX, sizeY } = at
                for (let i = 0, n = shortX.length; i < n; i++) {
                    const x = shortX[i]
                    const y = shortY[i]
                    shortX[i] = x + warp * layer(x * 0.5 + 5.2, y * 0.5 + 1.3, 60)
                    shortY[i] = y + warp * layer(x * 0.5 + 9.7, y * 0.5 + 2.8, 61)
                }
                let partX: Float64Array | undefined
                let partY: Float64Array | undefined
                input.sample(
                    {
                        // made at the first read: another Warp and Hills read the short sides only
                        get x() {
                            return (partX ??= partsOf(shortX, sizeX))
                        },
                        get y() {
                            return (partY ??= partsOf(shortY, sizeY))
                        },
                        z,
                        rows,
                        sizeX,
                        sizeY,
                        shortX,
                        shortY,
                        // read only when the input needs it: Displace Points notes the read
                        get frame() {
                            return at.frame
                        },
                    },
                    // the places have the scale and the shift
                    { ...ctx, scale: 1, shiftX: 0, shiftY: 0 },
                    out
                )
            },
        }
    },
})

import type { Size } from '@xpen/vector/types'
import { fabricSheet, foldRate, makeFolds, profile, random, type Fold } from '../fabric/fabric'
import {
    MAX_COST,
    millimetres,
    PASS_COST,
    ZERO_FIELD,
    type Field,
    type FieldContext,
    type Places,
} from '../graph/field'
import { defineNode } from '../graph/types'
import { simplex3 } from '../noise'

const field = { key: 'field', label: 'Field', type: 'field' } as const

/** The fold size of a pattern that has none: the default of the Fabric tool. */
const FOLD_SIZE = fabricSheet.foldScale.default

/** The mean side of the sheet, in mm. */
const meanSide = ({ w, h }: Size) => (w + h) / 2
/** The seed of a variant. */
const seedOf = (seed: number, variant: 0 | 1) => (variant === 1 ? seed + 1000 : seed)

/** Where a pattern is read, in mm: place `i` is `x[i] * scale + moveX`, `y[i] * scale + moveY`. */
function placesIn(at: Places, { scale, shiftX, shiftY }: FieldContext) {
    const { frame } = at
    return { ...millimetres(at), scale, moveX: shiftX * frame.w, moveY: shiftY * frame.h, size: meanSide(frame) }
}

/** The folds of a cloth, as the Fabric tool has them. */
export const foldsNode = defineNode({
    type: 'folds',
    name: 'Folds',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: {
        folds: fabricSheet.folds,
        foldScale: fabricSheet.foldScale,
        sharpness: fabricSheet.sharpness,
        flowAngle: fabricSheet.flowAngle,
        slide: {
            ...fabricSheet.slide,
            hint: 'How much a cloth bunches up toward the crests. Only a Cloth uses it.',
        },
        seed: fabricSheet.seed,
    },
    // Folds run both ways: 180° is a full turn of their direction.
    canvas: () => [{ kind: 'rotate', label: 'Fold angle', key: 'flowAngle', sign: 1, wrap: true }],
    lineArt(p) {
        // the last folds of each variant: a cloth asks one time for each of its rows
        const made: { size: number; folds: Fold[] }[] = []
        const foldsFor = (size: number, variant: 0 | 1) => {
            if (made[variant]?.size !== size) {
                made[variant] = { size, folds: makeFolds({ ...p, seed: seedOf(p.seed, variant) }, size) }
            }
            return made[variant].folds
        }
        return {
            seed: p.seed,
            foldSize: p.foldScale,
            sideMax: (frame) => foldsFor(meanSide(frame), 0).reduce((n, f) => n + Math.abs(f.gather), 0),
            cost: () => Math.max(1, Math.round(p.folds)),
            // the order of the operations decides the last bits
            sample(at, ctx, out, side) {
                const { x, y, scale, moveX, moveY, size } = placesIn(at, ctx)
                const folds = foldsFor(size, ctx.variant)
                for (let i = 0, n = x.length; i < n; i++) {
                    const px = x[i] * scale + moveX
                    const py = y[i] * scale + moveY
                    let value = 0
                    let sideX = 0
                    let sideY = 0
                    for (const f of folds) {
                        const s = (px * f.dx + py * f.dy) * f.k + f.phase
                        value += f.weight * profile(s, p.sharpness)
                        if (!side) continue
                        // cloth slides toward the crests
                        const g = f.gather * Math.cos(s)
                        sideX += g * f.dx
                        sideY += g * f.dy
                    }
                    out[i] = value
                    if (!side) continue
                    side.x[i] = sideX
                    side.y[i] = sideY
                }
            },
        }
    },
})

/** Adds small noise to the input, finer than its main forms. */
export const ripplesNode = defineNode({
    type: 'ripples',
    name: 'Ripples',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    // the hint of the sheet speaks of folds, but the input can be any pattern
    params: { noise: { ...fabricSheet.noise, hint: 'Adds small random ripples on top of the pattern.' } },
    lineArt({ noise }, _ctx, { field: input }) {
        if (noise === 0) return input
        const { seed = 0, foldSize = FOLD_SIZE } = input
        const height = noise * 0.35
        // the noise and the pass
        const own = 1 + PASS_COST
        return {
            seed: input.seed,
            foldSize: input.foldSize,
            peak: (input === ZERO_FIELD ? 0 : (input.peak ?? 1)) + height,
            sideMax: input.sideMax,
            cost: (tolerance, limit = MAX_COST) => input.cost(tolerance, limit - own) + own,
            sample(at, ctx, out, side) {
                input.sample(at, ctx, out, side)
                const { x, y, scale, moveX, moveY, size } = placesIn(at, ctx)
                const ownSeed = seedOf(seed, ctx.variant)
                // 2.7 ripples on each main fold
                const rate = (foldRate(foldSize, size, 0, random(ownSeed)) / (Math.PI * 2)) * 2.7
                const z = ownSeed * 17.3 + 5.3
                for (let i = 0, n = x.length; i < n; i++) {
                    out[i] += height * simplex3((x[i] * scale + moveX) * rate, (y[i] * scale + moveY) * rate, z)
                }
            },
        }
    },
})

/** Reads the input at places pushed by two slow noises, as far as its forms are large. */
export const bendNode = defineNode({
    type: 'bend',
    name: 'Bend',
    category: 'pattern',
    inputs: [field],
    output: 'field',
    params: {
        warp: { ...fabricSheet.warp, hint: 'How much the pattern bends and wanders.' },
        warpScale: { ...fabricSheet.warpScale, hint: 'How large the bends are.' },
    },
    lineArt({ warp, warpScale }, _ctx, { field: input }) {
        if (warp === 0 || input === ZERO_FIELD) return input
        const { seed = 0, foldSize = FOLD_SIZE } = input
        // the two noises and the pass
        const own = 2 + PASS_COST
        return {
            seed: input.seed,
            foldSize: input.foldSize,
            peak: input.peak,
            sideMax: input.sideMax,
            cost: (tolerance, limit = MAX_COST) => input.cost(tolerance, limit - own) + own,
            sample(at, ctx, out, side) {
                const { x, y, scale, moveX, moveY, size } = placesIn(at, ctx)
                const { z, rows, sizeX, sizeY, frame } = at
                const z0 = seedOf(seed, ctx.variant) * 17.3
                const wide = Math.max(1, warpScale * size)
                const amount = warp * foldSize * size * 0.5
                const n = x.length
                const bent = {
                    x: new Float64Array(n),
                    y: new Float64Array(n),
                    mmX: new Float64Array(n),
                    mmY: new Float64Array(n),
                }
                for (let i = 0; i < n; i++) {
                    const px = x[i] * scale + moveX
                    const py = y[i] * scale + moveY
                    const u = px / wide
                    const v = py / wide
                    bent.mmX[i] = px + amount * simplex3(u, v, z0)
                    bent.mmY[i] = py + amount * simplex3(u + 31.7, v - 17.1, z0)
                    bent.x[i] = bent.mmX[i] / frame.w
                    bent.y[i] = bent.mmY[i] / frame.h
                }
                // the places have the scale and the shift
                const plain = { ...ctx, scale: 1, shiftX: 0, shiftY: 0 }
                input.sample({ ...bent, z, rows, sizeX, sizeY, frame }, plain, out, side)
            },
        }
    },
})

import { defineNode } from '../graph/types'
import { simplex3 } from '../noise'
import { ribbonSheet } from '../ribbon/ribbon'

/** Noise that runs along a line and has its own lane for each signal, as the swirls of the Ribbon tool have it. */
export const driftNode = defineNode({
    type: 'drift',
    name: 'Drift',
    category: 'pattern',
    inputs: [],
    output: 'field',
    // the hint of the sheet speaks of swirls, but the pattern can go anywhere
    params: { seed: { ...ribbonSheet.seed, hint: 'Picks a different random pattern.' } },
    lineArt: ({ seed }) => ({
        seed,
        cost: () => 1,
        // the order of the operations decides the last bits
        sample({ x, y, z, strand }, { scale, shiftX, shiftY, variant }, out) {
            // variant 1 reads far away, so it is independent of variant 0
            const v = variant * 1000
            const start = (seed + (strand?.seed ?? 0)) * 1000
            for (let i = 0, n = x.length; i < n; i++) {
                const lane = start + (strand ? strand.lane[i] : y[i]) * scale + shiftY + v
                out[i] = simplex3(x[i] * scale + shiftX, lane, z[i] * scale)
            }
        },
    }),
})

import { ballPlaces } from '../graph/field'
import { defineNode } from '../graph/types'
import { simplex3 } from '../noise'
import { orbSheet } from '../orb/orb'

// the rule of the sheet hides the seed when the Orb has no dents, and its hint speaks of them
const { visibleWhen: _dentsRule, ...seedSpec } = orbSheet.seed

/** Two layers of noise in a ball, as the dents of the Orb tool have them. */
export const bumpsNode = defineNode({
    type: 'bumps',
    name: 'Bumps',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: { seed: { ...seedSpec, hint: 'Picks a different random pattern of bumps.' } },
    lineArt: ({ seed }) => ({
        seed,
        cost: () => 2,
        // the order of the operations decides the last bits
        sample(at, { scale, shiftX, shiftY, variant }, out) {
            const { x, y, z } = ballPlaces(at)
            // the seed moves the two layers in opposite directions
            const s = (Math.abs(seed) % 1) * 173.1
            // variant 1 reads far away, so it is independent of variant 0
            const v = variant * 1000
            // the shift is a part of the sheet, and a short side is 2 long in the ball
            const moveX = 2 * shiftX * at.sizeX
            const moveY = 2 * shiftY * at.sizeY
            for (let i = 0, n = x.length; i < n; i++) {
                const px = x[i] * scale + moveX
                const py = y[i] * scale + moveY
                const pz = z[i] * scale
                out[i] =
                    (simplex3(px + s + v, py - s + v, pz) +
                        0.5 * simplex3(px * 2.3 - s + v, py * 2.3 + s + v, pz * 2.3 + 5.1)) /
                    1.5
            }
        },
    }),
})

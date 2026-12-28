import { expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { sheetSize, type Field, type Places } from '../graph/field'
import { simplex3 } from '../noise'
import { driftNode } from './drift'
import { bendNode } from './folds'
import { warpNode } from './hills'
import { frequencyNode, shiftNode } from './patterns'

const ctx = {} as ToolContext
const drift = (seed = 0.3141) => driftNode.lineArt({ seed }, ctx, {}, undefined)

/** 100 places along a ribbon. */
const along = Float64Array.from({ length: 100 }, (_, i) => (i - 50) * 0.137)

/** Places on one line of a source with several signals, as a ribbon has them. */
function strandPlaces(lane: number, ribbon: number, z: number, x = along): Places {
    return {
        x,
        y: new Float64Array(x.length).fill(lane + ribbon * 7.3),
        z: new Float64Array(x.length).fill(z),
        rows: 60,
        sizeX: 1,
        sizeY: 1,
        frame: { w: 180, h: 180 },
        strand: { lane, seed: ribbon * 0.1234567 },
    }
}
/** Places on a flat sheet, as parts of it. */
function flatPlaces(x: Float64Array, y: Float64Array): Places {
    const frame = { w: 180, h: 267 }
    return { x, y, z: new Float64Array(x.length), rows: 60, ...sheetSize(frame), frame }
}
function read(field: Field, at: Places, variant: 0 | 1 = 0) {
    // old values in `out`: `sample` has to overwrite them
    const out = new Float64Array(at.x.length).fill(7)
    field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance: 1e-4 }, out)
    return Array.from(out)
}
const equalCount = (a: number[], b: number[]) => a.filter((v, i) => Object.is(v, b[i])).length

it('drift gives the noises of Ribbon bit for bit', () => {
    const wrong: string[] = []
    for (const seed of [0, 0.3141, 1]) {
        for (let r = 0; r <= 5; r++) {
            for (const lane of [0, 31.7, 63.1, 211.7, 337.3]) {
                for (const z of [0, 0.05, 0.15]) {
                    const got = read(drift(seed), strandPlaces(lane, r, z))
                    const want = Array.from(along, (x) => simplex3(x, (seed + r * 0.1234567) * 1000 + lane, z))
                    if (equalCount(got, want) < along.length) wrong.push(`seed ${seed}, r ${r}, lane ${lane}, z ${z}`)
                }
            }
        }
    }
    expect(wrong).toEqual([])
})

it.each<[string, (field: Field) => Field]>([
    ['Frequency', (field) => frequencyNode.lineArt({ frequency: 2 }, ctx, { field }, undefined)],
    ['Shift', (field) => shiftNode.lineArt({ x: 0.1, y: 0.2 }, ctx, { field }, undefined)],
    ['Warp', (field) => warpNode.lineArt({ warp: 0.5 }, ctx, { field }, undefined)],
    ['Bend', (field) => bendNode.lineArt({ warp: 0.5, warpScale: 0.6 }, ctx, { field }, undefined)],
])('Review Focus 4: lanes stay apart after %s', (_name, change) => {
    const field = change(drift())
    const angle = read(field, strandPlaces(0, 1, 0.05))
    const length = read(field, strandPlaces(31.7, 1, 0.05))
    expect(equalCount(angle, length)).toBeLessThan(5)
})

it('frequency scales the place, the lane and z', () => {
    const doubled = frequencyNode.lineArt({ frequency: 2 }, ctx, { field: drift() }, undefined)
    const at = strandPlaces(31.7, 1, 0.05)
    const want = Array.from(along, (x) => simplex3(x * 2, (0.3141 + at.strand!.seed) * 1000 + 31.7 * 2, 0.05 * 2))
    expect(equalCount(read(doubled, at), want)).toBe(along.length)
})

it.each<[string, (field: Field) => Field]>([
    ['Warp', (field) => warpNode.lineArt({ warp: 0.5 }, ctx, { field }, undefined)],
    ['Bend', (field) => bendNode.lineArt({ warp: 0.5, warpScale: 0.6 }, ctx, { field }, undefined)],
])('%s makes new places, which lie on no strand', (_name, change) => {
    const seen: Places[] = []
    const recorder: Field = {
        cost: () => 1,
        sample: (at, _ctx, out) => {
            seen.push(at)
            out.fill(0)
        },
    }
    read(change(recorder), strandPlaces(31.7, 1, 0.05))
    expect(seen.map((at) => at.strand)).toEqual([undefined])
})

it('shift moves drift along the line', () => {
    const shifted = shiftNode.lineArt({ x: 0.1, y: 0 }, ctx, { field: drift() }, undefined)
    const want = read(drift(), strandPlaces(31.7, 1, 0.05))
    const moved = strandPlaces(
        31.7,
        1,
        0.05,
        along.map((x) => x + 0.1)
    )
    read(shifted, moved).forEach((v, i) => expect(v).toBeCloseTo(want[i], 9))
})

it('drift on a flat sheet is noise in x and y', () => {
    const steps = Float64Array.from({ length: 50 }, (_, i) => i / 50)
    const still = new Float64Array(50).fill(0.3)
    for (const at of [flatPlaces(steps, still), flatPlaces(still, steps)]) {
        const want = Array.from(at.x, (x, i) => simplex3(x, 0.3141 * 1000 + at.y[i], 0))
        expect(equalCount(read(drift(), at), want)).toBe(50)
        expect(new Set(read(drift(), at)).size).toBeGreaterThan(45)
    }
})

it('the second variant is another pattern', () => {
    const at = strandPlaces(31.7, 1, 0.05)
    expect(equalCount(read(drift(), at), read(drift(), at, 1))).toBeLessThan(5)
})

import type { Size } from '@xpen/vector/types'
import { expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { ballPlaces, sheetSize, type Field, type Places } from '../graph/field'
import { simplex3 } from '../noise'
import { bumpsNode } from './bumps'
import { bendNode } from './folds'
import { warpNode } from './hills'
import { frequencyNode, noiseNode, shiftNode } from './patterns'

const ctx = {} as ToolContext
const bumps = (seed = 0.37) => bumpsNode.lineArt({ seed }, ctx, {}, undefined)
const frequency = (field: Field, value: number) =>
    frequencyNode.lineArt({ frequency: value }, ctx, { field }, undefined)

/** Places given in mm on a flat sheet. */
function flatPlaces(places: [number, number][], frame: Size): Places {
    return {
        x: Float64Array.from(places, (p) => p[0] / frame.w),
        y: Float64Array.from(places, (p) => p[1] / frame.h),
        z: new Float64Array(places.length),
        rows: 60,
        ...sheetSize(frame),
        frame,
    }
}
/** Places given in the ball, as a round source has them. */
function roundPlaces(places: [number, number, number][]): Places {
    const axis = (k: 0 | 1 | 2) => Float64Array.from(places, (p) => p[k])
    const ball = { x: axis(0), y: axis(1), z: axis(2) }
    return {
        x: ball.x.map((v) => (v + 1) / 2),
        y: ball.y.map((v) => (v + 1) / 2),
        z: ball.z.map((v) => v / 2),
        rows: 60,
        sizeX: 1,
        sizeY: 1,
        frame: { w: 180, h: 180 },
        ball,
    }
}
function read(field: Field, at: Places, variant: 0 | 1 = 0) {
    // old values in `out`: `sample` has to overwrite them
    const out = new Float64Array(at.x.length).fill(7)
    field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant, tolerance: 1e-4 }, out)
    return Array.from(out)
}
/** `n` places spread over the ball. */
const onBall = (n: number) =>
    Array.from({ length: n }, (_, i): [number, number, number] => {
        const x = -1 + (2 * (i + 0.5)) / n
        const r = Math.sqrt(1 - x * x)
        const a = i * 2.399963
        return [x, r * Math.cos(a), r * Math.sin(a)]
    })
const equalCount = (a: number[], b: number[]) => a.filter((v, i) => Object.is(v, b[i])).length

it('bumps give the dents of Orb bit for bit', () => {
    /** The noise lines of `deformPoint`. */
    const dent = (grain: number, seed: number, [x, y, z]: [number, number, number]) => {
        const f = grain
        const s = (Math.abs(seed) % 1) * 173.1
        const n =
            simplex3(x * f + s, y * f - s, z * f) + 0.5 * simplex3(x * f * 2.3 - s, y * f * 2.3 + s, z * f * 2.3 + 5.1)
        return 1 + 0.06 * (n / 1.5)
    }
    const places = onBall(500)
    const at = roundPlaces(places)
    for (const grain of [0.5, 3, 12]) {
        for (const seed of [0, 0.37, 1]) {
            const got = read(frequency(bumps(seed), grain), at).map((v) => 1 + 0.06 * v)
            const want = places.map((p) => dent(grain, seed, p))
            expect(equalCount(got, want)).toBe(500)
        }
    }
})

it.each([
    { w: 180, h: 267 },
    { w: 1189, h: 100 },
])('Review Focus 2: bumps on a flat sheet: $w × $h', (frame) => {
    const steps = Array.from({ length: 50 }, (_, i) => i * 2)
    const right = flatPlaces(
        steps.map((d) => [d, 0]),
        frame
    )
    const down = flatPlaces(
        steps.map((d) => [0, d]),
        frame
    )
    for (const at of [right, down]) expect(new Set(read(bumps(), at)).size).toBeGreaterThan(45)

    const { x } = ballPlaces(right)
    const { y } = ballPlaces(down)
    steps.forEach((_, i) => expect(x[i] - x[0]).toBeCloseTo(y[i] - y[0], 12))
    // 98 mm of the short side, which is 2 long in the ball
    expect(x[49] - x[0]).toBeCloseTo((2 * 98) / Math.min(frame.w, frame.h), 12)
})

it.each([
    { frame: { w: 1189, h: 100 }, x: 0.1, y: 0 },
    { frame: { w: 100, h: 1189 }, x: 0, y: 0.1 },
])('shift moves bumps by a part of the sheet: $x, $y on $frame.w × $frame.h', ({ frame, x, y }) => {
    const places = Array.from({ length: 50 }, (_, i): [number, number] => [(i * frame.w) / 60, (i * frame.h) / 60])
    const moved = places.map(([px, py]): [number, number] => [px + x * frame.w, py + y * frame.h])
    const shifted = shiftNode.lineArt({ x, y }, ctx, { field: bumps() }, undefined)
    const want = read(bumps(), flatPlaces(places, frame))
    read(shifted, flatPlaces(moved, frame)).forEach((v, i) => expect(v).toBeCloseTo(want[i], 9))
})

it('Review Focus 4: Warp and Bend read new places and keep the depth', () => {
    const noise = noiseNode.lineArt({ seed: 0.3, time: 0 }, ctx, {}, undefined)
    const sides = (z: number) => roundPlaces(onBall(100).map(([x, y]) => [x * 0.8, y * 0.8, z]))
    for (const field of [noise, bumps()]) {
        for (const moved of [
            warpNode.lineArt({ warp: 0.5 }, ctx, { field }, undefined),
            bendNode.lineArt({ warp: 0.5, warpScale: 0.6 }, ctx, { field }, undefined),
        ]) {
            const front = read(moved, sides(0.5))
            expect(equalCount(front, read(moved, sides(-0.5)))).toBeLessThan(5)
            // the places in the ball are not passed on: Bumps would read those and not see the new ones
            expect(equalCount(front, read(field, sides(0.5)))).toBeLessThan(5)
        }
    }
})

it('the second variant is another pattern', () => {
    const at = roundPlaces(onBall(100))
    expect(equalCount(read(bumps(), at), read(bumps(), at, 1))).toBeLessThan(5)
})

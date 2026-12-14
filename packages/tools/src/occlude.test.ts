import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { draftPrepare } from './draft'
import { joinByPen, joinLines, longEnough, occlude, occludeGeometry, packLines, unpackLines } from './occlude'

const frame = { w: 100, h: 100 }

/** Closed square contour, clockwise or counter-clockwise. */
function square(x: number, y: number, s: number, ccw = false): number[] {
    const pts = [x, y, x + s, y, x + s, y + s, x, y + s]
    if (ccw) pts.splice(0, 8, x, y, x, y + s, x + s, y + s, x + s, y)
    return [...pts, x, y]
}

const total = (lines: number[][]) => lines.reduce((s, l) => s + polylineLength(l), 0)

describe('occlude', () => {
    it('keeps shapes that do not overlap', () => {
        const lines = occlude([{ lines: [square(10, 10, 20)] }, { lines: [square(50, 50, 20)] }], frame)
        expect(total(lines)).toBeCloseTo(160, 6)
    })

    it('the front shape hides the covered part of the back shape and stays complete', () => {
        // back 20×20 at (10,10), front 20×20 at (20,20): back loses its right and bottom halves inside the front
        const back = [square(10, 10, 20)]
        const front = [square(20, 20, 20)]
        const lines = occlude([{ lines: back }, { lines: front }], frame)
        expect(total(lines)).toBeCloseTo(80 + 60, 0)
        // no visible point lies strictly inside the front square
        for (const l of lines) {
            for (let i = 0; i < l.length; i += 2) {
                const inside = l[i] > 20.2 && l[i] < 39.8 && l[i + 1] > 20.2 && l[i + 1] < 39.8
                expect(inside).toBe(false)
            }
        }
    })

    it('a shape fully behind a bigger one draws nothing', () => {
        const lines = occlude([{ lines: [square(30, 30, 10)] }, { lines: [square(20, 20, 40)] }], frame)
        expect(total(lines)).toBeCloseTo(160, 6)
    })

    it('lines behind a hole stay visible (nonzero rule with a reversed inner contour)', () => {
        const ring = [square(10, 10, 60), square(25, 25, 30, true)]
        const lines = occlude([{ lines: [square(35, 35, 10)] }, { lines: ring }], frame)
        expect(total(lines)).toBeCloseTo(240 + 120 + 40, 0)
    })

    it('lines just past the frame are hidden too (the Position params can turn them into the frame)', () => {
        const lines = occlude([{ lines: [square(-30, 10, 10)] }, { lines: [square(-35, 5, 20)] }], frame)
        expect(total(lines)).toBeCloseTo(80, 6)
    })

    it('lines more than half the longer frame side past it are never hidden', () => {
        const lines = occlude([{ lines: [square(-80, 10, 10)] }, { lines: [square(-85, 5, 20)] }], frame)
        expect(total(lines)).toBeCloseTo(40 + 80, 6)
    })
    it('a line along the edge of a front shape gives no dots (pieces shorter than the minimum length)', () => {
        // The front top edge wobbles 0.06 mm about y = 50, so the line flickers between covered and visible mask pixels.
        const edge: number[] = []
        for (let x = 0; x <= 100; x += 0.3) edge.push(x, 50 + 0.06 * Math.sin(x * 7))
        const front = [...edge, 100, 80, 0, 80, edge[0], edge[1]]
        const lines = occlude([{ lines: [[0, 50, 100, 50]] }, { lines: [], fill: [front] }], frame)
        for (const l of lines) expect(polylineLength(l)).toBeGreaterThanOrEqual(0.5)
    })

    it('keeps a long visible part next to a short hidden gap as one line', () => {
        const lines = occlude([{ lines: [[0, 50, 100, 50]] }, { lines: [], fill: [square(50, 49.95, 0.15)] }], frame)
        expect(lines).toHaveLength(1)
    })
})

describe('occlude with separate fill', () => {
    it('a shape with fill but no lines still hides, and its own lines are not hidden by its fill', () => {
        const line = [0, 50, 100, 50]
        const lines = occlude([{ lines: [line] }, { lines: [], fill: [square(40, 40, 20)] }], frame)
        expect(total(lines)).toBeCloseTo(80, 0)
        const own = occlude([{ lines: [line], fill: [square(40, 40, 20)] }], frame)
        expect(total(own)).toBeCloseTo(100, 6)
    })
})

describe('longEnough', () => {
    it('answers polylineLength(points) >= min, also with NaN and infinite coordinates', () => {
        const values = [0, 0.1, 0.3, -0.2, 1, NaN, Infinity, -Infinity]
        let seed = 1
        const pick = () => values[(seed = (seed * 16807) % 2147483647) % values.length]
        for (let n = 0; n < 2000; n++) {
            const points = Array.from({ length: 2 + 2 * (n % 9) }, pick)
            expect(longEnough(points, 0.5)).toBe(polylineLength(points) >= 0.5)
        }
    })
})

describe('joinLines', () => {
    it('chains pieces whose ends meet within the tolerance, in any input order', () => {
        const joined = joinLines(
            [
                [2, 0, 3, 0],
                [0, 0, 1, 0],
                [1.05, 0, 2, 0],
                [10, 10, 11, 11],
            ],
            0.1
        )
        expect(joined).toEqual([
            [0, 0, 1, 0, 2, 0, 3, 0],
            [10, 10, 11, 11],
        ])
    })

    it('keeps a closed loop of pieces', () => {
        const joined = joinLines(
            [
                [0, 0, 1, 0],
                [1, 0, 0, 1],
                [0, 1, 0, 0],
            ],
            0.1
        )
        expect(joined).toHaveLength(1)
        expect(joined[0]).toHaveLength(8)
    })
})

describe('packLines', () => {
    it('round-trips through unpackLines', () => {
        const lines = [
            [0, 0, 1, 1],
            [2, 2],
            [3, 3, 4, 4, 5, 5],
        ]
        expect(unpackLines(packLines(lines)).map((l) => l.points)).toEqual(lines)
        expect(unpackLines(packLines([]))).toEqual([])
    })
})

describe('draftPrepare', () => {
    const shapes = [{ lines: [square(10.03, 10.03, 20)] }, { lines: [square(20.07, 20.07, 20)] }]

    it('makes masks coarser only inside the draft, and says so', () => {
        const full = occlude(shapes, frame)
        const draft = draftPrepare(() => occlude(shapes, frame))
        expect(draft.coarse).toBe(true)
        expect(draft.value).not.toEqual(full)
        expect(total(draft.value)).toBeCloseTo(total(full), -1)
        expect(occlude(shapes, frame)).toEqual(full)
    })

    it('is not coarse when no mask is made or the mask is already coarse', () => {
        expect(draftPrepare(() => 42)).toEqual({ value: 42, coarse: false })
        expect(draftPrepare(() => occlude(shapes, frame, 0.5)).coarse).toBe(false)
    })

    it('ends the draft when the function throws', () => {
        expect(() =>
            draftPrepare(() => {
                throw new Error('x')
            })
        ).toThrow('x')
        expect(draftPrepare(() => 1).coarse).toBe(false)
        expect(occlude(shapes, frame)).toEqual(occlude(shapes, frame, 0.1))
    })
})

describe('pens through occlusion and joining', () => {
    const touching = [
        { pen: 1, points: [0, 0, 10, 0] },
        { pen: 2, points: [10, 0, 20, 0] },
    ]

    it('joinByPen never joins across pens', () => {
        expect(joinByPen(touching, 0.01)).toHaveLength(2)
        expect(joinByPen([touching[0], { pen: 1, points: touching[1].points }], 0.01)).toEqual([
            { pen: 1, points: [0, 0, 10, 0, 20, 0] },
        ])
    })

    it('joinByPen with one pen equals joinLines and groups follow first appearance', () => {
        const lines = [
            [0, 0, 10, 0],
            [10, 0, 20, 5],
            [50, 50, 60, 60],
        ]
        expect(
            joinByPen(
                lines.map((points) => ({ pen: 3, points })),
                0.01
            )
        ).toEqual(joinLines(lines, 0.01).map((points) => ({ pen: 3, points })))
        const g = joinByPen(
            [
                { pen: 2, points: [0, 0, 1, 1] },
                { pen: 1, points: [5, 5, 6, 6] },
                { pen: 2, points: [20, 20, 30, 30] },
            ],
            0.01
        )
        expect(g.map((l) => l.pen)).toEqual([2, 2, 1])
    })

    it('occludeGeometry keeps pens', () => {
        const g = occludeGeometry(
            [
                { lines: [square(10, 10, 20)], pen: 2 },
                { lines: [square(20, 20, 20)], pen: 3 },
            ],
            frame
        )
        expect(g.some((l) => l.pen === 2)).toBe(true)
        expect(g.some((l) => l.pen === 3)).toBe(true)
        expect(g.filter((l) => l.pen === 3).reduce((s, l) => s + polylineLength(l.points), 0)).toBeCloseTo(80, 0)
        expect(g.filter((l) => l.pen === 2).reduce((s, l) => s + polylineLength(l.points), 0)).toBeCloseTo(60, 0)
    })

    it('single pen equals occlude, and the default pen is 1', () => {
        const shapes = [{ lines: [square(10, 10, 20)] }, { lines: [square(20, 20, 20, true)] }]
        const g = occludeGeometry(shapes, frame)
        expect(g.map((l) => l.points)).toEqual(occlude(shapes, frame))
        expect(g.every((l) => l.pen === 1)).toBe(true)
    })
})

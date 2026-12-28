import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { draftPrepare } from './draft'
import {
    hidingBudget,
    joinByPen,
    joinLines,
    longEnough,
    occlude,
    occludeGeometry,
    occludeWork,
    packLines,
    unpackLines,
    type OccludeShape,
} from './occlude'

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

/**
 * The visible pieces found by a walk over every step of every segment, as `occlude` made them before it took the steps
 * outside the mask in one go. The mask is a winding count at the pixel centers.
 */
function everyStep(shapes: readonly OccludeShape[], res: number, minPiece: number) {
    const xs = [0, frame.w, ...shapes.flatMap((s) => s.lines.flatMap((l) => l.filter((_, i) => i % 2 === 0)))]
    const ys = [0, frame.h, ...shapes.flatMap((s) => s.lines.flatMap((l) => l.filter((_, i) => i % 2 === 1)))]
    const reach = Math.max(frame.w, frame.h) / 2
    const i0 = Math.floor(Math.max(Math.min(...xs), -reach) / res)
    const j0 = Math.floor(Math.max(Math.min(...ys), -reach) / res)
    const i1 = Math.max(i0 + 1, Math.ceil(Math.min(Math.max(...xs), frame.w + reach) / res))
    const j1 = Math.max(j0 + 1, Math.ceil(Math.min(Math.max(...ys), frame.h + reach) / res))
    const inside = (contours: readonly number[][], i: number, j: number) => {
        let winding = 0
        for (const p of contours) {
            for (let e = 0; e + 3 < p.length; e += 2) {
                const [ax, ay, bx, by] = p.slice(e, e + 4)
                if (j < Math.ceil(Math.min(ay, by) / res - 0.5) || j >= Math.ceil(Math.max(ay, by) / res - 0.5))
                    continue
                const x = ax + ((bx - ax) * ((j + 0.5) * res - ay)) / (by - ay)
                if (Math.ceil(x / res - 0.5) <= i) winding += by > ay ? 1 : -1
            }
        }
        return winding !== 0
    }
    const out: number[][] = []
    const pens: number[] = []
    for (let s = shapes.length - 1; s >= 0; s--) {
        const front = shapes.slice(s + 1).map((f) => f.fill ?? f.lines)
        const covered = (x: number, y: number) => {
            const i = Math.floor(x / res)
            const j = Math.floor(y / res)
            return i >= i0 && j >= j0 && i < i1 && j < j1 && front.some((f) => inside(f, i, j))
        }
        shapes[s].lines.forEach((p, li) => {
            const flush = (piece: number[] | null) => {
                if (!piece || !longEnough(piece, minPiece)) return
                out.push(piece)
                pens.push(shapes[s].pens?.[li] ?? shapes[s].pen ?? 1)
            }
            let cur = null as number[] | null
            let last = null as number[] | null
            let hidden = 0
            for (let i = 0; i + 3 < p.length; i += 2) {
                const [ax, ay] = [p[i], p[i + 1]]
                const [dx, dy] = [p[i + 2] - ax, p[i + 3] - ay]
                const length = Math.hypot(dx, dy)
                const n = Math.max(1, Math.ceil(length / (res / 2)))
                for (let k = 0; k < n; k++) {
                    const tm = (k + 0.5) / n
                    if (covered(ax + dx * tm, ay + dy * tm)) {
                        if (cur) [last, cur, hidden] = [cur, null, 0]
                        hidden += length / n
                        continue
                    }
                    const from = [ax + (dx * k) / n, ay + (dy * k) / n]
                    const to = [ax + (dx * (k + 1)) / n, ay + (dy * (k + 1)) / n]
                    if (!cur) {
                        if (last && hidden <= 2 * res) (cur = last).push(...from, ...to)
                        else {
                            flush(last)
                            cur = [...from, ...to]
                        }
                        last = null
                    } else if (k > 0) cur.splice(-2, 2, ...to)
                    else cur.push(...to)
                }
            }
            flush(cur ?? last)
        })
    }
    return { out, pens }
}

describe('lines far outside the frame', () => {
    /** Random numbers from 0 to 1, the same on each run. */
    const randomOf = (seed: number) => () => {
        seed = (seed * 48271) % 2147483647
        return seed / 2147483647
    }

    it.each([200, 3_000, 40_000])(
        'gives the pieces of a walk over every step: points up to %d mm away',
        (far) => {
            const random = randomOf(far)
            const near = () => random() * 140 - 20
            const away = () => (random() - 0.5) * 2 * far
            let cut = 0
            for (let round = 0; round < 40; round++) {
                const shapes = Array.from({ length: 4 }, (_, s): OccludeShape => {
                    // each line has points in and far outside the mask: its segments start or end outside, cross it or miss
                    // it; some run straight along an axis
                    const lines = [0, 1].map(() => {
                        const line: number[] = []
                        for (let i = 0; i < 4; i++)
                            line.push(random() < 0.4 ? near() : away(), random() < 0.4 ? near() : away())
                        if (random() < 0.3) line[3] = line[1]
                        if (random() < 0.3) line[4] = line[2]
                        return line
                    })
                    const [x, y, size] = [near(), near(), 10 + random() * 40]
                    return { lines, fill: [square(x, y, size, random() < 0.5)], pens: [s, s + 10] }
                })
                const minPiece = round % 2 === 0 ? 0 : 0.5
                const want = everyStep(shapes, 0.4, minPiece)
                const got = occludeGeometry(shapes, frame, 0.4, 0.5, minPiece)
                expect(got.map((l) => l.pen)).toEqual(want.pens)
                expect(got.map((l) => l.points)).toEqual(want.out)
                if (want.out.length > 8) cut++
            }
            // the shapes do hide parts of the lines
            expect(cut).toBeGreaterThan(20)
            // the walk over every step takes about 4 s for the farthest points
        },
        30_000
    )

    it.each([1e6, 1e12, 1e20, 3.4e38, 1e300, Infinity])(
        'ends for a line that is %d mm long, and hides its middle',
        (far) => {
            const line = [-far, 50.05, far, 50.05]
            const pieces = occlude([{ lines: [line] }, { lines: [], fill: [square(20, 20, 60)] }], frame)
            // a segment that is too long to step along is left out
            if (far >= 1e300) expect(pieces).toEqual([])
            else expect(pieces.length).toBeGreaterThan(0)
            // up to here the points of the steps are exact enough to find the square again
            if (far <= 1e12) {
                expect(pieces).toHaveLength(2)
                expect(pieces[0][2]).toBeCloseTo(20, 0)
                expect(pieces[1][0]).toBeCloseTo(80, 0)
            }
        }
    )

    it('a segment without an end breaks its line, and the parts at its sides stay apart', () => {
        const line = [10, 10, 20, 10, Infinity, 10, 30, 10, 40, 10]
        const pieces = occlude([{ lines: [line] }], frame)
        expect(pieces.map((p) => [p[0], p.at(-2)])).toEqual([
            [10, 20],
            [30, 40],
        ])
    })

    it.each([1e14, 1e17, 1e38, Infinity])('joinLines ends for lines %d mm away', (far) => {
        const lines = [
            [0, 0, far, far],
            [far, far, 10, 0],
            [10, 0, 20, 0],
        ]
        // the near ends are joined at any distance of the far ones
        const joined = joinLines(lines, 0.25)
        expect(joined.flat()).toContain(20)
        expect(joined.length).toBeLessThan(3)
    })
})

describe('occludeWork', () => {
    const line = [0, 50, 100, 50]
    const work = (lines: number[][], fill: number[][] = []) => occludeWork([{ lines, fill }], frame)

    it('counts the steps of the lines and the rows of the outlines', () => {
        const [none, one] = [work([]), work([line])]
        // 100 mm in steps of half a 0.1 mm pixel
        expect(one - none).toBeGreaterThan(1900)
        expect(one - none).toBeLessThan(2200)
        // two sides of 60 mm
        const area = work([], [square(20, 20, 60)]) - none
        expect(area).toBeGreaterThan(1200)
        expect(area).toBeLessThan(3000)
    })

    it('is the same in a draft, and asks for no draft', () => {
        const draft = draftPrepare(() => work([line], [square(20, 20, 60)]))
        expect(draft).toEqual({ value: work([line], [square(20, 20, 60)]), coarse: false })
    })

    it.each([1e6, 1e20, 1e160, 1e300, Infinity])(
        'counts only the part in the mask of a line and an outline to %d mm',
        (far) => {
            // across and slanted, and an outline around the whole mask
            const lines = [
                [-far, 50, far, 50],
                [-far, -far, far, far],
            ]
            const got = work(lines, [[-far, -far, far, -far, far, far, -far, far, -far, -far]])
            // the largest mask is 200 mm wide and high
            expect(got).toBeGreaterThan(0)
            expect(got).toBeLessThan(100_000)
        }
    )

    it('an outline with more crossings than fit in memory is refused, the same crossings in many shapes are not', () => {
        // each edge crosses all 1,000 pixel rows of the frame
        const zigzag = (edges: number) => Array.from({ length: edges + 1 }, (_, i) => [50, i % 2 ? 100 : 0]).flat()
        const spend = (shapes: OccludeShape[]) => () => hidingBudget()(occludeWork(shapes, frame))
        const refused = 'Hidden Lines needs too much calculation'
        expect(spend([{ lines: [], fill: [zigzag(90_000)] }])).toThrow(refused)
        // the contours of one shape count together
        expect(spend([{ lines: [], fill: Array(10).fill(zigzag(9_000)) }])).toThrow(refused)
        expect(spend(Array(10).fill({ lines: [], fill: [zigzag(9_000)] }))).not.toThrow()
    })

    it('leaves out what is not a number, and still counts the rest', () => {
        const rest = work([line, line], [square(20, 20, 60)])
        const got = work(
            [[NaN, 0, 50, NaN, NaN, NaN], line, [...line, NaN, 50], line],
            [[NaN, 0, 10, NaN, NaN, 90], square(20, 20, 60)]
        )
        expect(got).toBeGreaterThan(rest)
        expect(got).toBeLessThan(rest * 2)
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

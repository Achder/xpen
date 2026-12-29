import type { Size, Style, VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamSchema, ParamValue, Tool } from '../define'
import { draftPrepare } from '../draft'
import { compileGraph } from '../graph/compile'
import { workBudget, ZERO_FIELD, type Field, type Spend } from '../graph/field'
import { ribbonChain, subGraphs } from '../graph/splits'
import { noRun } from '../graph/test-nodes'
import type { ShapeLines } from '../graph/types'
import { driftNode } from '../nodes/drift'
import { bendNode, foldsNode } from '../nodes/folds'
import { hillsNode } from '../nodes/hills'
import { combineNode, noiseNode, waveNode } from '../nodes/patterns'
import { unpackPieces, type PackedParts } from '../occlude'
import { defaultParams } from '../params'
import { ribbonTool } from '../registry'
import { sharedSpecMismatches } from '../test-variants'
import { simplex3 } from '../noise'
import { centerlines, noiseTrack, offsetPaths, ribbonColoursNode, ribbonLinesNode, ribbonSheet } from './ribbon'

const frame = { w: 180, h: 267 }
const ctx = { frame }
type Data = { lines: PackedParts; count: number }

function params(over: Record<string, unknown> = {}) {
    return { ...defaultParams(ribbonTool.params), ...over } as any
}
function run(over: Record<string, unknown> = {}) {
    const p = params(over)
    const data = ribbonTool.prepare!(p, ctx) as { core: Data }
    return { data: data.core, lines: ribbonTool.lineArt(p, ctx, data) }
}
/** The pattern of the Ribbon template for a seed. */
const drift = (seed: number) => driftNode.lineArt({ seed }, ctx, {}, undefined)
/** The courses of ribbon `r` with the pattern of the template for `seed`. */
const coursesOf = (over: Record<string, unknown>, y: number, seed: number, r = 0) =>
    centerlines(params(over), frame, y, r, drift(seed), drift(seed))
const length = (xs: number[], ys: number[]) => {
    let s = 0
    for (let i = 1; i < xs.length; i++) s += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
    return s
}

/**
 * How many times segments of different lines, or of one line more than one segment apart, cross inside the frame (the
 * last segments at each line end aside).
 */
function crossings(lines: number[][]): number {
    const segs: number[][] = []
    lines.forEach((l, li) => {
        for (let i = 2; i < l.length; i += 2)
            segs.push([l[i - 2], l[i - 1], l[i], l[i + 1], li, i, +(i <= 6 || i >= l.length - 6)])
    })
    const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) =>
        Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax))
    let n = 0
    for (let a = 0; a < segs.length; a++) {
        const [ax, ay, bx, by] = segs[a]
        for (let b = a + 1; b < segs.length; b++) {
            const [cx, cy, dx, dy] = segs[b]
            if (segs[a][4] === segs[b][4] && Math.abs(segs[a][5] - segs[b][5]) <= 2) continue
            // a hidden line ends on the line in front of it, and may reach a little past it
            if (segs[a][6] || segs[b][6]) continue
            if (Math.max(cx, dx) < Math.min(ax, bx) || Math.min(cx, dx) > Math.max(ax, bx)) continue
            if (Math.max(cy, dy) < Math.min(ay, by) || Math.min(cy, dy) > Math.max(ay, by)) continue
            const s1 = side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy)
            const s2 = side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by)
            if (s1 < 0 && s2 < 0 && ax > 0 && ax < frame.w && ay > 0 && ay < frame.h) n++
        }
    }
    return n
}

describe('ribbon', () => {
    it('keeps one course per generation; the courses change, and each spans the frame', () => {
        const courses = coursesOf({ generations: 20 }, frame.h / 2, 0.3)
        expect(courses).toHaveLength(20)
        expect(courses[19][1]).not.toEqual(courses[0][1])
        for (const [xs] of courses) {
            expect(xs[0]).toBeLessThan(0)
            expect(xs[xs.length - 1]).toBeGreaterThan(frame.w)
        }
    })

    it('moves the courses apart by even gaps, with no dense band', () => {
        // same swirls in every course: each course is the one before, moved along the ribbon
        const y = frame.h / 2
        const courses = coursesOf({ variation: 0, sides: 0, grow: 0, generations: 60 }, y, 0.3)
        // where each course crosses its middle line upward, nearest to where the course before crossed it
        const ups = ([xs, ys]: number[][]) => {
            const out: number[] = []
            for (let i = 1; i < xs.length; i++)
                if (ys[i - 1] < y && ys[i] >= y)
                    out.push(xs[i - 1] + ((y - ys[i - 1]) / (ys[i] - ys[i - 1])) * (xs[i] - xs[i - 1]))
            return out
        }
        let at = frame.w / 2
        const gaps: number[] = []
        courses.forEach((c, g) => {
            const next = ups(c).reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a))
            if (g > 0) gaps.push(next - at)
            at = next
        })
        // before, the gap went from +0.75 mm through 0 to -0.55 mm and back: where it was near 0 the lines bunched
        const mean = gaps.reduce((a, b) => a + b) / gaps.length
        // about one Course Step (1 mm) apart across the frame
        expect(mean).toBeGreaterThan(0.7)
        expect(mean).toBeLessThan(1.2)
        for (const gap of gaps) expect(Math.abs(gap - mean)).toBeLessThan(0.1 * mean)
    })

    it('steers each ribbon back to its middle line', () => {
        const p = params({ variation: 1, curl: 1.5, generations: 10 })
        for (const seed of [0.1, 0.5, 0.9]) {
            for (const [, ys] of coursesOf(p, 100, seed)) {
                for (const y of ys) expect(Math.abs(y - 100)).toBeLessThan(p.size * 0.6)
            }
        }
    })

    it('leans the bends over only above Curl 1', () => {
        // a bend leans over where the centerline runs backward (x falls)
        const backward = (curl: number) => {
            const [xs] = coursesOf({ curl, variation: 0, sides: 0, grow: 0, lean: 0 }, 100, 0.5)[0]
            return xs.some((x, i) => i > 0 && x < xs[i - 1])
        }
        expect(backward(0.8)).toBe(false)
        expect(backward(1.3)).toBe(true)
    })

    it('mixes small and large swings with Swing Variation', () => {
        // the spread of the side-to-side swings: the y distance between each turning point and the next
        const spread = (sides: number) => {
            const [, ys] = coursesOf({ sides, variation: 0, grow: 0, size: 60 }, 100, 0.5)[0]
            const turns = ys.filter((y, i) => i > 0 && i < ys.length - 1 && (y - ys[i - 1]) * (ys[i + 1] - y) < 0)
            const swings = turns.slice(1).map((y, i) => Math.abs(y - turns[i]))
            return Math.max(...swings) / Math.min(...swings)
        }
        expect(spread(0)).toBeLessThan(1.3)
        expect(spread(1)).toBeGreaterThan(2)
    })

    it('ends every line inside the frame on another drawn line in front of it, never in empty space', () => {
        const { data, lines } = run()
        const course = data.lines.parts
        // the segments of all lines, in a grid of 1 mm cells, with their course and line
        const cells = new Map<string, number[][]>()
        lines.forEach((l, li) => {
            for (let i = 2; i < l.points.length; i += 2) {
                const seg = [l.points[i - 2], l.points[i - 1], l.points[i], l.points[i + 1], course[li], li, i]
                const k = `${Math.floor(seg[0])},${Math.floor(seg[1])}`
                cells.set(k, [...(cells.get(k) ?? []), seg])
            }
        })
        const distance = (x: number, y: number, [ax, ay, bx, by]: number[]) => {
            const dx = bx - ax
            const dy = by - ay
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
            return Math.hypot(ax + t * dx - x, ay + t * dy - y)
        }
        const floating: string[] = []
        lines.forEach((l, li) => {
            const pts = l.points
            for (const [x, y] of [
                [pts[0], pts[1]],
                [pts[pts.length - 2], pts[pts.length - 1]],
            ]) {
                if (x < 1 || y < 1 || x > frame.w - 1 || y > frame.h - 1) continue
                let near = Infinity
                for (let gx = Math.floor(x) - 2; gx <= Math.floor(x) + 2; gx++) {
                    for (let gy = Math.floor(y) - 2; gy <= Math.floor(y) + 2; gy++) {
                        for (const seg of cells.get(`${gx},${gy}`) ?? []) {
                            // a newer course, or the same course further along the ribbon where it crosses itself
                            // (or the line itself, far from this end: it passed in front of itself)
                            const far = seg[6] > 20 && seg[6] < l.points.length - 20
                            if (seg[4] >= course[li] && (seg[5] !== li || far))
                                near = Math.min(near, distance(x, y, seg))
                        }
                    }
                }
                if (near > 0.15) floating.push(`${x.toFixed(1)},${y.toFixed(1)}`)
            }
        })
        expect(floating).toEqual([])
    })

    it('flattens every loop, so no ribbon crosses itself and the lines of one course never cross', () => {
        const p = { sides: 2, variation: 2, curl: 1.5, size: 120, generations: 3, ribbons: 1 }
        for (let seed = 0.1; seed < 1; seed += 0.1) {
            for (const [xs, ys] of coursesOf(p, frame.h / 2, seed)) {
                expect(crossings([xs.flatMap((x, i) => [x, ys[i]])])).toBe(0)
            }
        }
        const { data, lines } = run(p)
        const newest = lines.filter((_, i) => data.lines.parts[i] === 2).map((l) => l.points)
        expect(crossings(newest)).toBe(0)
    })

    // the crossings of two ribbons checked over all seeds
    let crossed = 0
    it('puts the lower ribbon in front where two ribbons cross, or the upper one with In Front: Upper', () => {
        const over = { sides: 2, variation: 2, ribbons: 2, size: 400, generations: 3 }
        for (const seed of [0.3, 0.52, 0.7, 0.9]) frontIsLower(params({ ...over, seed }))
        for (const seed of [0.3, 0.52, 0.7, 0.9]) frontIsLower(params({ ...over, seed, front: 'upper' }), true)
        expect(crossed).toBeGreaterThan(3)
    })

    function frontIsLower(p: ReturnType<typeof params>, upper = false) {
        const { data, lines } = run(p)
        const newest = lines.filter((_, i) => data.lines.parts[i] === 2).map((l) => l.points)
        // the newest course of each ribbon, as in the tool
        const [a, b] = [0, 1].map((r) => coursesOf(p, (frame.h * (r + 0.5)) / 2, p.seed, r).at(-1)!)
        frontOf(p, upper, newest, a, b)
    }

    function frontOf(p: ReturnType<typeof params>, upper: boolean, newest: number[][], a: number[][], b: number[][]) {
        const ds = Math.hypot(a[0][1] - a[0][0], a[1][1] - a[1][0])
        const around = Math.round(p.size / 4 / ds)
        const meanY = (ys: number[], i: number) => {
            const part = ys.slice(Math.max(0, i - around), i + around + 1)
            return part.reduce((s, y) => s + y, 0) / part.length
        }
        // where the two centerlines cross inside the frame: [x, y, index on ribbon 0, index on ribbon 1]
        const found: number[][] = []
        for (let i = 0; i + 1 < a[0].length; i++) {
            for (let j = 0; j + 1 < b[0].length; j++) {
                const [ax, ay, bx, by] = [a[0][i], a[1][i], a[0][i + 1], a[1][i + 1]]
                const [cx, cy, dx, dy] = [b[0][j], b[1][j], b[0][j + 1], b[1][j + 1]]
                const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
                if (!d) continue
                const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d
                const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d
                if (t < 0 || t > 1 || u < 0 || u > 1) continue
                if (ax <= 10 || ax >= frame.w - 10 || ay <= 10 || ay >= frame.h - 10) continue
                // a third stretch of either ribbon over the crossing has its own front, which this check cannot judge
                const third = (c: number[][], k: number) =>
                    c[0].some((x, q) => Math.abs(q - k) > around && Math.hypot(x - ax, c[1][q] - ay) < 3 * p.width)
                if (!third(a, i) && !third(b, j)) found.push([ax, ay, i, j])
            }
        }
        crossed += found.length
        for (const [x, y, i, j] of found) {
            const aFront = meanY(a[1], i) > meanY(b[1], j) !== upper
            const [[fx, fy], f] = aFront ? [a, i] : [b, j]
            // no drawn point near the crossing lies inside the band of the ribbon in front
            const inside = newest.flat().filter((_, k, flat) => {
                if (k % 2) return false
                const [px, py] = [flat[k], flat[k + 1]]
                if (Math.hypot(px - x, py - y) > 2 * p.width) return false
                let near = Infinity
                for (let q = f - 40; q <= f + 40; q++) near = Math.min(near, Math.hypot(px - fx[q], py - fy[q]))
                return near < p.width / 2 - 0.3
            })
            expect(inside).toEqual([])
        }
    }

    it('shifts the older courses in the Shift Direction, spread by Shift Ease', () => {
        const at = (t: number, over: Record<string, unknown>) =>
            offsetPaths(params({ shift: 100, ...over }), drift(0.3), 0, frame, [t])[0].map(
                (v) => Math.round(v * 1e6) / 1e6 + 0
            )
        expect(at(1, {})).toEqual([0, 0])
        // 90° is up the page (-y), 0° to the right
        expect(at(0, { shiftAngle: 90 })).toEqual([0, -100])
        expect(at(0, { shiftAngle: 0 })).toEqual([100, 0])
        expect(at(0.5, { shiftAngle: 0 })).toEqual([50, 0])
        // above 0 the newer half stays close, below 0 it spreads far
        expect(at(0.5, { shiftAngle: 0, shiftEase: 1 })[0]).toBeLessThan(20)
        expect(at(0.5, { shiftAngle: 0, shiftEase: -1 })[0]).toBeGreaterThan(70)
    })

    it('wobbles the older courses gradually, and keeps the newest one in place', () => {
        const n = 40
        const times = Array.from({ length: n }, (_, g) => g / (n - 1))
        const path = (bends: number) =>
            offsetPaths(params({ wobble: 30, wobbleBends: bends }), drift(0.3), 0, frame, times)
        const few = path(3)
        expect(Math.hypot(...few.at(-1)!)).toBe(0)
        expect(Math.max(...few.map((o) => Math.hypot(...o)))).toBeGreaterThan(5)
        const steps = (pts: [number, number][]) =>
            pts.slice(1).map((o, g) => Math.hypot(o[0] - pts[g][0], o[1] - pts[g][1]))
        for (const d of steps(few)) expect(d).toBeLessThan(6)
        // more bends: a longer, wavier path
        const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
        expect(sum(steps(path(12)))).toBeGreaterThan(1.5 * sum(steps(few)))
        // the newest course is the same with or without the offset
        const newest = (wobble: number) => coursesOf({ wobble, shift: wobble, generations: n }, 100, 0.3).at(-1)
        expect(newest(30)).toEqual(newest(0))
    })

    it('blends the noise between grid points close to the real noise, also after a jump ahead', () => {
        const track = noiseTrack({ field: drift(0), lane: 3.7, ribbon: 0, z: 0.2 }, frame, new Map())
        for (const x of [-0.513, -0.5, -0.49, -0.47, -0.2, 0, 0.004, 0.03126, 0.07, 1.9, 1.93, 1.96]) {
            expect(Math.abs(track(x) - simplex3(x, 3.7, 0.2))).toBeLessThan(0.002)
        }
    })

    it('spreads the pens from the oldest course to the newest', () => {
        const { data, lines } = run({ penMode: 'multi', pens: [2, 5], generations: 10 })
        lines.forEach((l, i) => expect(l.pen).toBe(data.lines.parts[i] < 5 ? 2 : 5))
        expect(new Set(lines.map((l) => l.pen))).toEqual(new Set([2, 5]))
    })

    it('gives the same ribbons for the same seed and others for another seed', () => {
        const few = { generations: 15 }
        const first = run(few).lines
        expect(run(few).lines).toEqual(first)
        expect(run({ ...few, seed: 0.77 }).lines).not.toEqual(first)
    })
})

describe('the Ribbon chain', () => {
    const keys = Object.keys(ribbonSheet)
    const sourceKeys = keys.slice(0, 17)
    const colourKeys = ['background', 'lineColor', 'strokeWidth']

    it('the two line nodes have the 17 keys of the sheet up to the wobble, Ribbon Colours the 3 colour keys', () => {
        expect(sourceKeys[0]).toBe('width')
        expect(sourceKeys[16]).toBe('wobbleBends')
        expect(Object.keys(subGraphs.get('ribbon-bands')!.keys)).toEqual(sourceKeys)
        expect(Object.keys(ribbonLinesNode.params)).toEqual(sourceKeys.filter((key) => key !== 'seed'))
        expect(Object.keys(ribbonColoursNode.params)).toEqual(colourKeys)
        expect(keys).toEqual([...sourceKeys, ...colourKeys, 'pens'])
        const sheet = ribbonSheet as ParamSchema
        for (const [key, spec] of Object.entries(ribbonLinesNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(ribbonColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('the nodes after the source have the specs of the sheet, except the hint of the pens', () => {
        expect(sharedSpecMismatches(ribbonSheet, ribbonChain)).toEqual({ checked: 4, mismatches: [] })
    })

    it('runs in the worker and keeps only the lines and the course count of Ribbon Lines', () => {
        expect(ribbonTool.worker).toBe(true)
        const data = ribbonTool.prepare!(params({ generations: 3 }), ctx) as Record<string, object>
        expect(Object.keys(data)).toEqual(['core'])
        expect(Object.keys(data.core)).toEqual(['lines', 'count'])
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        expect(() => ribbonTool.lineArt(params(), ctx, undefined)).toThrow()
        expect(() => ribbonTool.color!(target, params(), ctx, undefined)).toThrow()
    })

    it('gives lines that are pieces and do not hide, each on the course of its part', () => {
        const p = params({ generations: 5 })
        const inputs = { swirl: drift(0.3141), wobblePattern: ZERO_FIELD }
        const data = ribbonLinesNode.prepare!(p, ctx, inputs, noRun)
        const v = ribbonLinesNode.lineArt(p, ctx, inputs, data as never) as ShapeLines
        expect(v).toMatchObject({ count: 5, hides: false, cut: true, prepared: true })
        expect(v.shapeCount).toBeUndefined()
        expect(v.fills).toBeUndefined()
        expect(v.lines.length).toBeGreaterThan(0)
        expect(v.lines.every((l) => Number.isInteger(l.part) && l.part >= 0 && l.part < 5)).toBe(true)
        // one unpack behind the getter
        expect(v.lines).toBe(v.lines)
    })
})

describe('the Ribbon nodes in odd graphs', () => {
    const size = { w: 100, h: 150 }
    const sized = { frame: size }
    const few = { generations: 10 }
    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const arts: { pen: number; points: number[] }[][] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, pens: [1, 2], ...over }
            arts.push(tool.lineArt(p, sized, await tool.prepare?.(p, sized)))
        }
        for (const l of arts.flat()) expect(l.points.every(Number.isFinite)).toBe(true)
        const p = { ...defaultParams(tool.params), ...over }
        const calls: { kind: string; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) =>
                    void calls.push({ kind, style: args.at(-1) as Style }),
        })
        tool.color!(target, p, sized, await tool.prepare?.(p, sized))
        return { arts, pens: arts.map((a) => new Set(a.map((l) => l.pen))), calls }
    }
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'position', 'border', 'plot']
        const input = (to: string, i: number) => {
            if (to === 'ribbon-lines') return 'swirl'
            return i + 1 < types.length ? 'shapes' : 'art'
        }
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: input(to, i) })),
        })
    }

    it('Review Focus 3: runs Ribbon Lines straight into Ribbon Colours: every line on pen 1', async () => {
        const { arts, pens, calls } = await run(chain('drift', 'ribbon-lines', 'ribbon-colours'), few)
        const template = await run(ribbonTool, few)
        expect(arts.map((a) => a.length)).toEqual(template.arts.map((a) => a.length))
        expect(pens).toEqual([new Set([1]), new Set([1])])
        expect(calls).toEqual(template.calls)
    })

    it('Review Focus 3: Hidden Lines after Ribbon Lines changes nothing', async () => {
        const tool = chain('drift', 'ribbon-lines', 'hidden-lines', 'spread-pens', 'ribbon-colours')
        const got = await run(tool, few)
        const want = await run(ribbonTool, few)
        expect(got.arts).toEqual(want.arts)
        expect(got.calls).toEqual(want.calls)
    })

    it('Review Focus 3: runs with Join Lines after Spread Pens', async () => {
        const tool = chain('drift', 'ribbon-lines', 'spread-pens', 'join-lines', 'ribbon-colours')
        const { arts, calls } = await run(tool, few)
        expect(arts[0].length).toBeGreaterThan(0)
        expect(calls[0].kind).toBe('rect')
        expect(calls.length).toBeGreaterThan(1)
    })

    it('Review Focus 4: Ramp Colours gives each course a colour, see-through', async () => {
        const tool = chain('drift', 'ribbon-lines', 'spread-pens', 'ramp-colours')
        const p = defaultParams(tool.params)
        expect(p.strokeAlpha).toBeLessThan(1)
        const { calls } = await run(tool, few)
        expect(new Set(calls.map((c) => c.style.stroke)).size).toBeGreaterThan(1)
        for (const { kind, style } of calls) {
            expect(kind).toBe('path')
            expect(Object.keys(style)).toEqual(['stroke', 'strokeWidth', 'strokeOpacity'])
            expect(style.strokeOpacity).toBe(p.strokeAlpha)
        }
    })

    it('fills the faces of Cloth with the background colour, so they hide and the lines show', async () => {
        const tool = chain('cloth', 'hidden-lines', 'fabric-pens', 'join-edges', 'ribbon-colours')
        const { calls } = await run(tool, { rows: 8, background: '#123456', lineColor: '#abcdef' })
        const faces = calls.filter((c) => c.kind === 'path' && c.style.fill !== undefined)
        expect(faces.length).toBeGreaterThan(0)
        expect(new Set(faces.map((c) => c.style.fill))).toEqual(new Set(['#123456']))
        expect(calls.some((c) => c.style.fill === '#abcdef')).toBe(false)
    })

    it('Review Focus 4: runs Wave Lines into Ribbon Colours', async () => {
        const tool = chain('wave-lines', 'fill-below', 'hidden-lines', 'spread-pens', 'ribbon-colours')
        const { arts, calls } = await run(tool)
        for (const art of arts) expect(art.length).toBeGreaterThan(0)
        expect(calls[0].kind).toBe('rect')
        expect(calls.length).toBeGreaterThan(1)
    })

    it('Review Focus 5: two courses, one ribbon and six ribbons draw in both modes', async () => {
        for (const over of [{ generations: 2 }, { ...few, ribbons: 1 }, { ...few, ribbons: 6 }]) {
            const { arts, calls } = await run(ribbonTool, over)
            for (const art of arts) expect(art.length).toBeGreaterThan(0)
            expect(calls[0].kind).toBe('rect')
            expect(calls).toHaveLength(arts[0].length + 1)
        }
    })
})

describe('the patterns of Ribbon Lines', () => {
    function linesOf(over: Record<string, unknown>, swirl: Field, wobblePattern = ZERO_FIELD, spend = noRun.spend) {
        const data = ribbonLinesNode.prepare!(params(over), ctx, { swirl, wobblePattern }, { ...noRun, spend }) as Data
        return unpackPieces(data.lines).map(({ part, points }) => ({ part, points: Array.from(points) }))
    }
    const noise = noiseNode.lineArt({ seed: 0.3, time: 0 }, ctx, {}, undefined)
    const wave = waveNode.lineArt({ shape: 'square', angle: 30, phase: 0.1 }, ctx, {}, undefined)
    const folds = foldsNode.lineArt(
        { folds: 3, foldScale: 0.5, sharpness: 1.6, flowAngle: 20, slide: 0.5, seed: 0.4 },
        ctx,
        {},
        undefined
    )
    const patterns: [string, Field][] = [
        ['Noise', noise],
        ['a square Wave', wave],
        ['Hills', hillsNode.lineArt({ style: 'smooth', octaves: 3, seed: 7 }, ctx, {}, undefined)],
        ['Folds and Bend', bendNode.lineArt({ warp: 0.5, warpScale: 0.6 }, ctx, { field: folds }, undefined)],
        ['Drift and Wave', combineNode.lineArt({ operation: 'add' }, ctx, { a: drift(0.3), b: wave }, undefined)],
    ]

    it.each(patterns)('Review Focus 1: another pattern steers the ribbon: %s', (_name, pattern) => {
        const p = params({ generations: 10, variation: 2, wobble: 100 })
        const courses = centerlines(p, frame, frame.h / 2, 0, pattern, pattern)
        expect(courses).toHaveLength(10)
        for (const [xs, ys] of courses) {
            expect([...xs, ...ys].every(Number.isFinite)).toBe(true)
            expect(xs[0]).toBeLessThan(0)
            expect(xs.at(-1)).toBeGreaterThan(frame.w)
        }
        // with the same seed: it alone gives other lines too
        const still: Field = { ...ZERO_FIELD, seed: pattern.seed }
        expect(courses).not.toEqual(centerlines(p, frame, frame.h / 2, 0, still, still))
    })

    // a square Wave jumps: the repair cannot prevent every crossing there
    it.each(patterns.filter(([name]) => !name.includes('Wave')))(
        'Review Focus 1: no course crosses itself with a smooth pattern: %s',
        (_name, pattern) => {
            const p = params({ generations: 10, variation: 2, wobble: 100, curl: 1.5, size: 120 })
            for (const [xs, ys] of centerlines(p, frame, frame.h / 2, 0, pattern, pattern)) {
                expect(crossings([xs.flatMap((x, i) => [x, ys[i]])])).toBe(0)
            }
        }
    )

    it('Review Focus 2: each ribbon has its own swirls', () => {
        const p = params({ generations: 2, sides: 0 })
        const courses = [0, 1, 2].map((r) => JSON.stringify(centerlines(p, frame, 100, r, noise, noise)))
        expect(new Set(courses).size).toBe(3)
        // the start of the swirls differs too, so look at the pattern alone: each signal of each ribbon is another one
        const tracks = [0, 1, 2].flatMap((ribbon) =>
            [0, 31.7, 63.1].map((lane) => {
                const track = noiseTrack({ field: noise, lane, ribbon, z: 0 }, frame, new Map())
                return [0.1, 0.4, 0.7].map(track).join(' ')
            })
        )
        expect(new Set(tracks).size).toBe(9)
    })

    it('Review Focus 3: a pattern that is not needed is not read', () => {
        const unread: Field = {
            cost: () => {
                throw new Error('cost read')
            },
            sample: () => {
                throw new Error('pattern read')
            },
        }
        const few = { generations: 5 }
        const even = linesOf({ ...few, variation: 0, wobble: 0 }, unread, unread)
        expect(even.length).toBeGreaterThan(0)
        expect(even).toEqual(linesOf({ ...few, variation: 0, wobble: 0 }, drift(0)))
        // no wire
        expect(linesOf({ ...few, variation: 0.8, wobble: 100 }, ZERO_FIELD)).toEqual(even)
    })

    it('the wobble uses the swirl pattern when it has no wire', () => {
        const p = { generations: 8, wobble: 100 }
        const alone = linesOf(p, drift(0.3))
        expect(alone).toEqual(linesOf(p, drift(0.3), drift(0.3)))
        expect(alone).not.toEqual(linesOf(p, drift(0.3), noise))
        const [one, other] = [drift(0.3), noise].map((w) => centerlines(params(p), frame, 100, 0, drift(0.3), w))
        expect(other[0]).not.toEqual(one[0])
        expect(other.at(-1)).toEqual(one.at(-1))
    })

    it('reads the wobble of all courses of a ribbon with one call for each direction', () => {
        const sizes: number[] = []
        const pattern: Field = { cost: () => 1, sample: (at, _ctx, out) => (sizes.push(at.x.length), void out.fill(0)) }
        linesOf({ generations: 10, ribbons: 3, wobble: 100 }, ZERO_FIELD, pattern)
        // each course, and the newest one to compare with
        expect(sizes).toEqual(new Array(6).fill(11))
    })

    it('values that are not finite count as 0, large ones are cut', () => {
        const repeat = (values: number[]): Field => ({
            cost: () => 1,
            sample(at, _ctx, out) {
                for (let i = 0; i < at.x.length; i++) out[i] = values[i % values.length]
            },
        })
        const p = { generations: 5, variation: 2, wobble: 100 }
        const lines = linesOf(p, repeat([NaN, 1e300, Infinity, -1e300, -Infinity]))
        expect(lines.length).toBeGreaterThan(0)
        expect(lines.every((l) => l.points.every(Number.isFinite))).toBe(true)
        expect(lines).toEqual(linesOf(p, repeat([0, 8, 0, -8, 0])))
    })

    it('the largest Ribbon is not refused, two of them are', () => {
        /** Costs as much as Drift; the first read comes after the count, and stops the prepare. */
        const stop: Field = {
            cost: () => 1,
            sample: () => {
                throw new Error('counted')
            },
        }
        const large = { size: 30, width: 12, generations: 300, ribbons: 6, variation: 2, wobble: 300 }
        const run = (spend: Spend) =>
            ribbonLinesNode.prepare!(
                params(large),
                { frame: { w: 1189, h: 841 } },
                { swirl: stop, wobblePattern: ZERO_FIELD },
                { ...noRun, spend }
            )
        for (const mode of [draftPrepare, (fn: () => unknown) => fn()]) {
            const budget = workBudget()
            expect(() => mode(() => run(budget))).toThrow('counted')
            expect(() => mode(() => run(budget))).toThrow('too much calculation')
        }
    })

    it('the count is never smaller than the places read', () => {
        // a fixed row of numbers from 0 to 1
        let state = 1
        const random = () => (state = (state * 16807) % 2147483647) / 2147483647
        const between = (min: number, max: number) => min + random() * (max - min)
        const whole = (min: number, max: number) => Math.floor(between(min, max + 1))
        for (let i = 0; i < 20; i++) {
            const reads = { swirl: 0, wobble: 0 }
            /** Drift, up to 8 times as strong, that counts its places. */
            const counted = (key: keyof typeof reads): Field => {
                const source = drift(random())
                const strength = i % 2 === 0 ? 1 : 8
                return {
                    ...source,
                    sample(at, sampleCtx, out) {
                        reads[key] += at.x.length
                        source.sample(at, sampleCtx, out)
                        for (let k = 0; k < at.x.length; k++) out[k] *= strength
                    },
                }
            }
            const spent: number[] = []
            const over = {
                width: between(3, 12),
                ribbons: whole(1, 3),
                size: between(30, 600),
                curl: between(0.2, 1.5),
                variation: between(0.1, 2),
                sides: between(0, 2),
                generations: whole(2, 10),
                step: between(0.1, 10),
                grow: random(),
                wobble: between(1, 300),
                wobbleBends: between(1, 12),
            }
            const size: Size = i % 3 === 0 ? { w: 267, h: 180 } : frame
            ribbonLinesNode.prepare!(
                params(over),
                { frame: size },
                { swirl: counted('swirl'), wobblePattern: counted('wobble') },
                { ...noRun, spend: (_cost, places) => void spent.push(places) }
            )
            expect(spent).toHaveLength(2)
            expect(reads.swirl).toBeGreaterThan(0)
            expect(reads.wobble).toBeGreaterThan(0)
            expect(spent[0]).toBeGreaterThanOrEqual(reads.swirl)
            expect(spent[1]).toBeGreaterThanOrEqual(reads.wobble)
        }
    })
})

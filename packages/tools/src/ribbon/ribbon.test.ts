import type { Style, VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamSchema, ParamValue, Tool } from '../define'
import { compileGraph } from '../graph/compile'
import { ribbonChain } from '../graph/splits'
import { noRun } from '../graph/test-nodes'
import type { ShapeLines } from '../graph/types'
import { defaultParams } from '../params'
import { ribbonTool } from '../registry'
import { sharedSpecMismatches } from '../test-variants'
import { simplex3 } from '../noise'
import { centerlines, noiseTrack, offsetPath, ribbonBandsNode, ribbonColoursNode, ribbonSheet } from './ribbon'

const frame = { w: 180, h: 267 }
const ctx = { frame }
type Data = { lines: { parts: Uint16Array }; count: number }

function params(over: Record<string, unknown> = {}) {
    return { ...defaultParams(ribbonTool.params), ...over } as any
}
function run(over: Record<string, unknown> = {}) {
    const p = params(over)
    const data = ribbonTool.prepare!(p, ctx) as { core: Data }
    return { data: data.core, lines: ribbonTool.lineArt(p, ctx, data) }
}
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
        const courses = centerlines(params({ generations: 20 }), frame, frame.h / 2, 0.3)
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
        const courses = centerlines(params({ variation: 0, sides: 0, grow: 0, generations: 60 }), frame, y, 0.3)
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
            for (const [, ys] of centerlines(p, frame, 100, seed)) {
                for (const y of ys) expect(Math.abs(y - 100)).toBeLessThan(p.size * 0.6)
            }
        }
    })

    it('leans the bends over only above Curl 1', () => {
        // a bend leans over where the centerline runs backward (x falls)
        const backward = (curl: number) => {
            const [xs] = centerlines(params({ curl, variation: 0, sides: 0, grow: 0, lean: 0 }), frame, 100, 0.5)[0]
            return xs.some((x, i) => i > 0 && x < xs[i - 1])
        }
        expect(backward(0.8)).toBe(false)
        expect(backward(1.3)).toBe(true)
    })

    it('mixes small and large swings with Swing Variation', () => {
        // the spread of the side-to-side swings: the y distance between each turning point and the next
        const spread = (sides: number) => {
            const [, ys] = centerlines(params({ sides, variation: 0, grow: 0, size: 60 }), frame, 100, 0.5)[0]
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
            for (const [xs, ys] of centerlines(params({ ...p, seed }), frame, frame.h / 2, seed)) {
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
        const [a, b] = [0, 1].map((r) =>
            centerlines(p, frame, (frame.h * (r + 0.5)) / 2, p.seed + r * 0.1234567).at(-1)!
        )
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
            offsetPath(params({ shift: 100, ...over }), 0.3, t).map((v) => Math.round(v * 1e6) / 1e6 + 0)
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
        const path = (bends: number) =>
            Array.from({ length: n }, (_, g) =>
                offsetPath(params({ wobble: 30, wobbleBends: bends }), 0.3, g / (n - 1))
            )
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
        const newest = (wobble: number) =>
            centerlines(params({ wobble, shift: wobble, generations: n }), frame, 100, 0.3).at(-1)
        expect(newest(30)).toEqual(newest(0))
    })

    it('blends the noise between grid points close to the real noise, also after a jump ahead', () => {
        const track = noiseTrack(3.7, 0.2)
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

    it('Ribbon Bands has the 17 keys of the sheet up to the wobble, Ribbon Colours the 3 colour keys, same specs', () => {
        expect(sourceKeys[0]).toBe('width')
        expect(sourceKeys[16]).toBe('wobbleBends')
        expect(Object.keys(ribbonBandsNode.params)).toEqual(sourceKeys)
        expect(Object.keys(ribbonColoursNode.params)).toEqual(colourKeys)
        expect(keys).toEqual([...sourceKeys, ...colourKeys, 'pens'])
        const sheet = ribbonSheet as ParamSchema
        for (const [key, spec] of Object.entries(ribbonBandsNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(ribbonColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('the nodes after the source have the specs of the sheet, except the hint of the pens', () => {
        expect(sharedSpecMismatches(ribbonSheet, ribbonChain)).toEqual({ checked: 4, mismatches: [] })
    })

    it('runs in the worker and keeps only the lines and the course count of Ribbon Bands', () => {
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
        const data = ribbonBandsNode.prepare!(p, ctx, {}, noRun)
        const v = ribbonBandsNode.lineArt(p, ctx, {}, data as never) as ShapeLines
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
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }

    it('Review Focus 3: runs Ribbon Bands straight into Ribbon Colours: every line on pen 1', async () => {
        const { arts, pens, calls } = await run(chain('ribbon-bands', 'ribbon-colours'), few)
        const template = await run(ribbonTool, few)
        expect(arts.map((a) => a.length)).toEqual(template.arts.map((a) => a.length))
        expect(pens).toEqual([new Set([1]), new Set([1])])
        expect(calls).toEqual(template.calls)
    })

    it('Review Focus 3: Hidden Lines after Ribbon Bands changes nothing', async () => {
        const tool = chain('ribbon-bands', 'hidden-lines', 'spread-pens', 'ribbon-colours')
        const got = await run(tool, few)
        const want = await run(ribbonTool, few)
        expect(got.arts).toEqual(want.arts)
        expect(got.calls).toEqual(want.calls)
    })

    it('Review Focus 3: runs with Join Lines after Spread Pens', async () => {
        const tool = chain('ribbon-bands', 'spread-pens', 'join-lines', 'ribbon-colours')
        const { arts, calls } = await run(tool, few)
        expect(arts[0].length).toBeGreaterThan(0)
        expect(calls[0].kind).toBe('rect')
        expect(calls.length).toBeGreaterThan(1)
    })

    it('Review Focus 4: Ramp Colours gives each course a colour, see-through', async () => {
        const tool = chain('ribbon-bands', 'spread-pens', 'ramp-colours')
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

    it('fills the faces of Fabric Sheet with the background colour, so they hide and the lines show', async () => {
        const tool = chain('fabric-sheet', 'hidden-lines', 'fabric-pens', 'join-edges', 'ribbon-colours')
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

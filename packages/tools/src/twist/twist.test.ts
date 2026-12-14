import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { baseShape, twistData, twistShapes, twistTool } from './twist'

type Params = Parameters<typeof twistTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(twistTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 140 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
const art = (p: Params) => twistTool.lineArt(p, { frame }, twistData(p, frame))
const plain = { twist: 0, taper: 0, bulge: 0, bend: 0, amplitude: 0, rotation: 0 }
const centre = (l: number[]) => {
    let [x, y] = [0, 0]
    const n = l.length / 2 - 1
    for (let k = 0; k < 2 * n; k += 2) [x, y] = [x + l[k], y + l[k + 1]]
    return [x / n, y / n]
}

describe('twistTool', () => {
    it('same params give the same line art', () => {
        const p = defaults()
        expect(art(p)).toEqual(art(p))
    })

    it('a plain polygon or star is only its corners; an outline wave samples the edges', () => {
        expect(baseShape(defaults({ ...plain, shape: 'polygon', sides: 5 })).points).toHaveLength(10)
        const star = baseShape(defaults({ ...plain, shape: 'star', sides: 5, innerRadius: 0.4 })).points
        expect(star).toHaveLength(20)
        expect(Math.hypot(star[2], star[3])).toBeCloseTo(0.4, 12)
        const waved = baseShape(defaults({ ...plain, shape: 'polygon', sides: 5, amplitude: 0.1 })).points
        expect(waved.length).toBeGreaterThan(100)
    })

    it('an ellipse has the set width and height', () => {
        const { points } = baseShape(defaults({ ...plain, shape: 'ellipse', ellipseWidth: 0.8, ellipseHeight: 0.3 }))
        for (let k = 0; k < points.length; k += 2) {
            expect((points[k] / 0.8) ** 2 + (points[k + 1] / 0.3) ** 2).toBeCloseTo(1, 12)
        }
    })

    it('the shapes stack up the frame, each squashed by Tilt and turned by Twist', () => {
        const p = defaults({ ...plain, shape: 'polygon', sides: 4, count: 3, height: 0.5, tilt: 0.5, size: 0.2 })
        const { outlines, t } = twistShapes(p, frame)
        expect(t).toEqual([0, 0.5, 1])
        // bottom (t 0) at the lower quarter, top at the upper quarter, closed
        expect(centre(outlines[0])[1]).toBeCloseTo(105, 9)
        expect(centre(outlines[2])[1]).toBeCloseTo(35, 9)
        for (const l of outlines) expect(l.slice(-2)).toEqual(l.slice(0, 2))
        // the first corner points up (y down in the frame), squashed by the tilt: 0.2 · 100 · 0.5
        expect(outlines[1][1] - centre(outlines[1])[1]).toBeCloseTo(-10, 9)
        // a quarter turn of twist across the stack turns the top corner 45° from the middle one
        const turned = twistShapes({ ...p, twist: 90 }, frame).outlines
        const [cx, cy] = centre(turned[2])
        const dx = turned[2][0] - cx
        const dy = (turned[2][1] - cy) / 0.5
        expect(Math.atan2(-dy, dx)).toBeCloseTo(Math.PI / 2 + Math.PI / 4, 9)
    })

    it('seen from above the top shape is painted last; a negative Tilt paints the bottom shape last', () => {
        expect(twistShapes(defaults({ tilt: 0.3 }), frame).t.at(-1)).toBe(1)
        expect(twistShapes(defaults({ tilt: -0.3 }), frame).t.at(-1)).toBe(0)
    })

    it('Bulge swells the shapes along the stack; Bend swings them sideways', () => {
        const width = (l: number[]) => {
            const xs = l.filter((_, k) => k % 2 === 0)
            return Math.max(...xs) - Math.min(...xs)
        }
        const p = defaults({
            ...plain,
            shape: 'ellipse',
            ellipseWidth: 1,
            ellipseHeight: 1,
            count: 5,
            bulge: 0.5,
            bulgeWaves: 1,
        })
        const { outlines } = twistShapes(p, frame)
        // t = 0.25 is widest (1.5×), t = 0.75 narrowest (0.5×)
        expect(width(outlines[1]) / width(outlines[3])).toBeCloseTo(3, 6)
        const bent = twistShapes(defaults({ ...plain, count: 5, bend: 0.5, bendWaves: 1 }), frame).outlines
        expect(centre(bent[1])[0]).toBeCloseTo(50 + 25, 9)
        expect(centre(bent[3])[0]).toBeCloseTo(50 - 25, 9)
    })

    it('Fill hides what the shapes in front cover', () => {
        const p = defaults()
        const filled = length(art(p))
        expect(filled).toBeGreaterThan(0)
        expect(filled).toBeLessThan(length(art({ ...p, fill: false })) * 0.5)
    })

    it('extremes give finite line art', () => {
        const cases: Partial<Params>[] = [
            { count: 2, size: 0.02, height: 0 },
            { count: 1500, shape: 'star', sides: 12, innerRadius: 0.1, tilt: 1 },
            { shape: 'squircle', squareness: 20, twist: -1440, taper: 0.95, tilt: -1 },
            { shape: 'heart', amplitude: 0.4, lobes: 48, waveform: 'zigzag', lobeShift: 1440, taper: -1 },
            {
                shape: 'ellipse',
                ellipseWidth: 0.05,
                ellipseHeight: 1,
                bulge: -0.9,
                bulgeWaves: 12,
                bend: 1,
                bendWaves: 12,
                height: 1.5,
                size: 0.6,
            },
            { tilt: 0, rotation: 180, fill: false, waveform: 'scallop', amplitude: 0.2 },
        ]
        for (const over of cases) {
            const g = art(defaults(over))
            expect(g.length).toBeGreaterThan(0)
            for (const { points } of g) expect(points.every(Number.isFinite)).toBe(true)
        }
    })

    it('color: background, then one filled path per shape, no NaN', () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        const p = defaults({ count: 12 })
        twistTool.color!(target, p, { frame }, twistData(p, frame))
        expect(calls[0].kind).toBe('rect')
        const paths = calls.slice(1)
        expect(paths).toHaveLength(12)
        for (const c of paths) {
            expect(c.kind).toBe('path')
            for (const line of c.args[0] as ArrayLike<number>[])
                expect(Array.from(line).every(Number.isFinite)).toBe(true)
            expect(c.style.fill as string).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    it('multi pens: the first half of the stack is pen 2, the second half pen 5, whichever way it tilts', () => {
        for (const tilt of [0.3, -0.3]) {
            const p = defaults({
                ...plain,
                count: 6,
                tilt,
                fill: false,
                ...({ penMode: 'multi', pens: [2, 5] } as any),
            })
            const out = art(p)
            const pens = out.map((l) => l.pen)
            // the stack is drawn back to front: a negative tilt reverses it, the pens still count up the stack
            expect(pens).toEqual(tilt > 0 ? [2, 2, 2, 5, 5, 5] : [5, 5, 5, 2, 2, 2])
        }
        const p = defaults({ ...plain, count: 6, fill: true, ...({ penMode: 'multi', pens: [2, 5] } as any) })
        const out = art(p)
        // with Fill the hidden-line pass lists the front layer (the last up the stack) first
        expect(out[0].pen).toBe(5)
        expect(out.at(-1)!.pen).toBe(2)
    })
})

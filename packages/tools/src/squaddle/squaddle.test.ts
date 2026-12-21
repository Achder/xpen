import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { colorRamp } from '../color/mix'
import { getNodeType } from '../graph/nodes'
import { ringsChain } from '../graph/splits'
import { unpackPieces, type PackedParts } from '../occlude'
import { squaddleTool, tools } from '../registry'
import { squaddleShapesNode, squaddleSheet } from './squaddle'

type Params = Parameters<typeof squaddleTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(squaddleTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, shapes: 4, ...over } as Params
}

const frame = { w: 100, h: 150 }

/** The prepared data of the Hidden Lines node of the Squaddle template. */
const hidden = (data: unknown) => (data as Record<string, unknown>)['core-hidden']

describe('squaddleTool', () => {
    it('is registered right after swirly', () => {
        expect(tools.map((t) => t.id).slice(0, 3)).toEqual(['grid', 'swirly', 'squaddle'])
    })

    it('line art: the zero-radius ends are skipped, the middle ellipse is centered', () => {
        const art = squaddleTool.lineArt(defaults(), { frame }, null)
        expect(art).toHaveLength(3)
        for (const { points } of art) {
            expect(points.slice(0, 2)).toEqual(points.slice(-2))
        }
        const pts = art[1].points
        const n = pts.length / 2 - 1
        let sx = 0
        let sy = 0
        let mx = 0
        let my = 0
        for (let i = 0; i < n; i++) {
            sx += pts[2 * i]
            sy += pts[2 * i + 1]
            mx = Math.max(mx, Math.abs(pts[2 * i] - 50))
            my = Math.max(my, Math.abs(pts[2 * i + 1] - 75))
        }
        expect(sx / n).toBeCloseTo(50, 9)
        expect(sy / n).toBeCloseTo(75, 9)
        expect(Math.abs(mx - 20)).toBeLessThan(0.05)
        expect(Math.abs(my - 30)).toBeLessThan(0.05)
    })

    it('color: gradient background, then 5 ellipses with ramped colors', () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        const p = defaults()
        squaddleTool.color!(target, p, { frame }, null)

        expect(calls[0].kind).toBe('rect')
        expect(calls[0].args).toEqual([0, 0, 100, 150])
        expect((calls[0].style.fill as any).stops).toHaveLength(10)
        const ellipses = calls.slice(1)
        expect(ellipses).toHaveLength(5)
        expect(ellipses.every((c) => c.kind === 'ellipse')).toBe(true)
        expect(ellipses[0].args.slice(2, 4)).toEqual([0, 0])
        ;[50, 75, 20, 30, 0].forEach((v, i) => expect(ellipses[2].args[i] as number).toBeCloseTo(v, 9))

        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd] as string[], 'hwb')
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd] as string[], 'hwb')
        expect(ellipses[0].style).toEqual({
            fill: fillRamp(0),
            fillOpacity: 1,
            stroke: strokeRamp(0),
            strokeOpacity: 1,
            strokeWidth: 0.1,
        })
        expect(ellipses[2].style.fill).toBe(fillRamp(0.5))
        expect(ellipses[2].style.stroke).toBe(strokeRamp(0.5))
        expect(ellipses[2].style.fill).not.toBe(ellipses[0].style.fill)
    })

    it('extremes give finite line art', () => {
        const cases = [{ shapes: 2 }, { shapes: 1500 }, { radiusWobble: -1, radiusX: 0, radiusY: 0 }]
        for (const over of cases) {
            const art = squaddleTool.lineArt(defaults(over), { frame }, null)
            for (const { points } of art) {
                expect(points.every(Number.isFinite)).toBe(true)
            }
        }
        const negative = defaults({ radiusWobble: -1, radiusX: 0, radiusY: 0, radiusFreq: 1 })
        expect(() => squaddleTool.lineArt(negative, { frame }, null)).not.toThrow()
    })

    it('line art: Fill (default on) hides the lines that later shapes cover', async () => {
        const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
        const p = defaults()
        expect(p.fill).toBe(true)
        const data = await squaddleTool.prepare!(p, { frame })
        const filled = squaddleTool.lineArt(p, { frame }, data)
        const plain = squaddleTool.lineArt(p, { frame }, null)
        expect(length(filled)).toBeGreaterThan(0)
        expect(length(filled)).toBeLessThan(length(plain) * 0.8)
    })

    it('without Fill the prepared data holds all lines, which draw as the line art with no data', async () => {
        const p = defaults({ fill: false })
        const data = await squaddleTool.prepare!(p, { frame })
        const plain = squaddleTool.lineArt(p, { frame }, null)
        const lines = hidden(data) as { lines: PackedParts; count: number }
        expect(lines.count).toBe(3)
        expect(unpackPieces(lines.lines).map((l) => l.points)).toEqual(plain.map((l) => l.points))
        expect(squaddleTool.lineArt(p, { frame }, data)).toEqual(plain)
    })

    it('multi pens: the first half of the rings is pen 2, the second half pen 5', async () => {
        for (const fill of [false, true]) {
            const p = defaults({ shapes: 10, fill, ...({ penMode: 'multi', pens: [2, 5] } as any) })
            const art = squaddleTool.lineArt(p, { frame }, await squaddleTool.prepare!(p, { frame }))
            // with Fill the hidden-line pass lists the front rings first
            const pens = art.map((l) => l.pen)
            expect(pens).toEqual(fill ? [...pens].sort().reverse() : [...pens].sort())
            expect(new Set(pens)).toEqual(new Set([2, 5]))
        }
    })
})

describe('squaddleShapesNode and squaddleSheet', () => {
    const shapeKeys = [
        'shapes',
        'rotation',
        'fill',
        'xStride',
        'yStride',
        'xAmplitude',
        'yAmplitude',
        'xWobbleFreq',
        'yWobbleFreq',
        'xWobblePhase',
        'yWobblePhase',
        'radiusX',
        'radiusY',
        'radiusWobble',
        'radiusFreq',
    ]

    it('the shapes node has the 15 shape keys of the sheet, with the same spec objects', () => {
        expect(Object.keys(squaddleShapesNode.params)).toEqual(shapeKeys)
        for (const key of shapeKeys) {
            expect(squaddleShapesNode.params[key as keyof typeof squaddleShapesNode.params]).toBe(
                squaddleSheet[key as keyof typeof squaddleSheet]
            )
        }
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset and hint', () => {
        const fields = [
            'kind',
            'label',
            'section',
            'min',
            'max',
            'step',
            'only',
            'unit',
            'control',
            'visual',
            'tint',
            'options',
        ] as const
        type Specs = Record<string, Record<string, unknown>>
        const shared = ringsChain('squaddle-shapes')
            .slice(1)
            .map((step) => getNodeType(step.type)!.params as unknown as Specs)
        let checked = 0
        for (const [key, spec] of Object.entries(squaddleSheet as unknown as Specs)) {
            if (shapeKeys.includes(key)) continue
            const own = shared.find((params) => Object.hasOwn(params, key))
            expect(own, key).toBeDefined()
            for (const field of fields) expect(own![key][field], `${key}.${field}`).toEqual(spec[field])
            checked++
        }
        expect(checked).toBe(14)
    })
})

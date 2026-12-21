import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { getNodeType } from '../graph/nodes'
import { ringsChain } from '../graph/splits'
import { unpackPieces, type PackedParts } from '../occlude'
import { swirlyTool, tools } from '../registry'
import { swirlyRingsNode, swirlySheet } from './swirly'

type Params = Parameters<typeof swirlyTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(swirlyTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 150 }

/** The prepared data of the Hidden Lines node of the Swirly template. */
const hidden = (data: unknown) => (data as Record<string, unknown>)['core-hidden']

describe('swirlyTool', () => {
    it('is registered right after grid', () => {
        expect(tools.map((t) => t.id).slice(0, 2)).toEqual(['grid', 'swirly'])
    })

    it('line art: 38 closed ellipses around the first center', () => {
        const art = swirlyTool.lineArt(defaults(), { frame }, null)
        expect(art).toHaveLength(38)
        for (const { points } of art) {
            expect(points.slice(0, 2)).toEqual(points.slice(-2))
        }
        const pts = art[0].points
        const n = pts.length / 2 - 1
        let sx = 0
        let sy = 0
        let max = 0
        for (let i = 0; i < n; i++) {
            sx += pts[2 * i]
            sy += pts[2 * i + 1]
        }
        // the ring is symmetric about its center, so the mean of the points is the center
        expect(sx / n).toBeCloseTo(50, 9)
        expect(sy / n).toBeCloseTo(45, 9)
        for (let i = 0; i < n; i++) {
            max = Math.max(max, Math.hypot(pts[2 * i] - 50, pts[2 * i + 1] - 45))
        }
        expect(Math.abs(max - 109.3)).toBeLessThan(0.05)
    })

    it('color: gradient background, then 38 ellipses', () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        swirlyTool.color!(target, defaults(), { frame }, null)

        expect(calls[0].kind).toBe('rect')
        expect(calls[0].args).toEqual([0, 0, 100, 150])
        expect((calls[0].style.fill as any).stops).toHaveLength(10)
        const ellipses = calls.slice(1)
        expect(ellipses).toHaveLength(38)
        expect(ellipses.every((c) => c.kind === 'ellipse')).toBe(true)
        ;[50, 45, 109.3, 51.7, -28].forEach((v, i) => expect(ellipses[0].args[i] as number).toBeCloseTo(v, 9))
        expect(ellipses[0].style).toEqual({
            fill: '#ff0000',
            fillOpacity: 0.29,
            stroke: expect.any(String),
            strokeOpacity: 0.44,
            strokeWidth: 0.2,
        })
    })

    it('extremes give finite line art', () => {
        const cases = [
            { stride: 0.05 },
            { stride: 1 },
            { freq: -5 },
            { freq: 5 },
            { radiusMin: 0, radiusX: 0, radiusY: 0 },
        ]
        for (const over of cases) {
            const art = swirlyTool.lineArt(defaults(over), { frame }, null)
            for (const { points } of art) {
                expect(points.every(Number.isFinite)).toBe(true)
            }
        }
        expect(swirlyTool.lineArt(defaults({ radiusMin: 0, radiusX: 0, radiusY: 0 }), { frame }, null)).toEqual([])
    })

    it('line art: Fill (default on) hides the lines that later shapes cover', async () => {
        const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
        const p = defaults()
        expect(p.fill).toBe(true)
        const data = await swirlyTool.prepare!(p, { frame })
        const filled = swirlyTool.lineArt(p, { frame }, data)
        const plain = swirlyTool.lineArt(p, { frame }, null)
        expect(length(filled)).toBeGreaterThan(0)
        expect(length(filled)).toBeLessThan(length(plain) - 1)
    })

    it('without Fill the prepared data holds all lines, which draw as the line art with no data', async () => {
        const p = defaults({ fill: false })
        const data = await swirlyTool.prepare!(p, { frame })
        const plain = swirlyTool.lineArt(p, { frame }, null)
        const lines = hidden(data) as { lines: PackedParts; count: number }
        expect(lines.count).toBe(38)
        expect(unpackPieces(lines.lines).map((l) => l.points)).toEqual(plain.map((l) => l.points))
        expect(swirlyTool.lineArt(p, { frame }, data)).toEqual(plain)
    })

    it('multi pens: the outer half of the rings is pen 2, the inner half pen 5', () => {
        const p = defaults({ fill: false, ...({ penMode: 'multi', pens: [2, 5] } as any) })
        const art = swirlyTool.lineArt(p, { frame }, null)
        expect(art).toHaveLength(38)
        expect(art.map((l) => l.pen)).toEqual([...Array(19).fill(2), ...Array(19).fill(5)])
    })

    it('multi pens with Fill: pens follow the rings, not the visible pieces', async () => {
        const p = defaults({ fill: true, ...({ penMode: 'multi', pens: [2, 5] } as any) })
        const art = swirlyTool.lineArt(p, { frame }, await swirlyTool.prepare!(p, { frame }))
        // the hidden-line pass lists the front (innermost) rings first
        expect(art.map((l) => l.pen)).toEqual([...art.map((l) => l.pen)].sort().reverse())
        expect(new Set(art.map((l) => l.pen))).toEqual(new Set([2, 5]))
        const single = swirlyTool.lineArt(defaults(), { frame }, await swirlyTool.prepare!(defaults(), { frame }))
        expect(art.map((l) => l.points)).toEqual(single.map((l) => l.points))
    })
})

describe('swirlyRingsNode and swirlySheet', () => {
    const ringKeys = ['stride', 'rotation', 'fill', 'radiusX', 'radiusY', 'radiusMin', 'freq', 'offsetX', 'offsetY']

    it('the rings node has the 9 shape keys of the sheet, with the same spec objects', () => {
        expect(Object.keys(swirlyRingsNode.params)).toEqual(ringKeys)
        for (const key of ringKeys) {
            expect(swirlyRingsNode.params[key as keyof typeof swirlyRingsNode.params]).toBe(
                swirlySheet[key as keyof typeof swirlySheet]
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
        const shared = ringsChain('swirly-rings')
            .slice(1)
            .map((step) => getNodeType(step.type)!.params as unknown as Specs)
        let checked = 0
        for (const [key, spec] of Object.entries(swirlySheet as unknown as Specs)) {
            if (ringKeys.includes(key)) continue
            const own = shared.find((params) => Object.hasOwn(params, key))
            expect(own, key).toBeDefined()
            for (const field of fields) expect(own![key][field], `${key}.${field}`).toEqual(spec[field])
            checked++
        }
        expect(checked).toBe(14)
    })
})

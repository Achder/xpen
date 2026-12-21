import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { defaultParams, sanitizeParams } from '../params'
import { getNodeType } from '../graph/nodes'
import { ringsChain } from '../graph/splits'
import { unpackPieces, type PackedParts } from '../occlude'
import { tools, wordyTool } from '../registry'
import { colorRamp } from '../color/mix'
import { seesaw } from '../form'
import { OUTLINE_FONTS, getFont } from './fonts'
import { wordyCopiesNode, wordySheet } from './wordy'

type Params = Parameters<typeof wordyTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    return { ...defaultParams(wordyTool.params), ...over } as Params
}

const frame = { w: 100, h: 141 }

/** The prepared data of the Hidden Lines node of the Wordy template. */
const hidden = (data: unknown) => (data as Record<string, unknown>)['core-hidden']

interface Call {
    kind: string
    args: unknown[]
    style: Style
}

function record(p: Params): Call[] {
    const calls: Call[] = []
    const target = new Proxy({} as VectorTarget, {
        get:
            (_, kind: string) =>
            (...args: unknown[]) => {
                calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
            },
    })
    wordyTool.color!(target, p, { frame }, null)
    return calls
}

describe('wordyTool', () => {
    it('is registered after squaddle', () => {
        expect(tools.map((t) => t.id).slice(0, 4)).toEqual(['grid', 'swirly', 'squaddle', 'wordy'])
    })

    it('every font parses', () => {
        for (const f of OUTLINE_FONTS) expect(getFont(f.value).unitsPerEm).toBeGreaterThan(0)
        expect(() => getFont('nope')).toThrow('Unknown font: nope')
    })

    it('color: background, then a stroke path and a fill path per copy', () => {
        const p = defaults({ shapes: 2 })
        const calls = record(p)
        expect(calls[0].kind).toBe('rect')
        const paths = calls.slice(1)
        expect(paths).toHaveLength(6)
        expect(paths.every((c) => c.kind === 'path')).toBe(true)
        paths.forEach((c, i) => {
            expect(c.args[1]).toBe(true)
            const isStroke = i % 2 === 0
            expect('stroke' in c.style).toBe(isStroke)
            expect('fill' in c.style).toBe(!isStroke)
        })
        expect(paths[1].style).toEqual({ fill: '#ff00c8', fillOpacity: 1 })
        expect(paths[0].style).toEqual({
            stroke: '#ff0000',
            strokeOpacity: 0.75,
            strokeWidth: 0.1 * (100 / 25),
        })

        // a later copy follows the ramp at its t (fill scale 0.2 does not touch the color)
        const fillRamp = colorRamp([p.fillStart, p.fillMid, p.fillEnd] as string[], p.colorSpace as string)
        const strokeRamp = colorRamp([p.strokeStart, p.strokeMid, p.strokeEnd] as string[], p.colorSpace as string)
        expect(paths[5].style.fill).toBe(fillRamp(1))
        expect(paths[3].style.fill).toBe(fillRamp(0.5))
        expect(paths[4].style.stroke).toBe(strokeRamp(1))
        expect(paths[2].style.stroke).toBe(strokeRamp(0.5))
        expect(paths[5].style.fill).not.toBe(paths[1].style.fill)
    })

    it('color: alpha scale applies per copy', () => {
        const calls = record(
            defaults({ shapes: 2, fillAlpha: 0.8, fillAlphaScale: 1, strokeAlpha: 0.6, strokeAlphaScale: -1 })
        )
        const paths = calls.slice(1)
        expect(paths[1].style.fillOpacity).toBeCloseTo(0.8 * seesaw(1, 0), 9)
        expect(paths[5].style.fillOpacity).toBeCloseTo(0.8 * seesaw(1, 1), 9)
        expect(paths[4].style.strokeOpacity).toBeCloseTo(0.6 * seesaw(-1, 1), 9)
    })

    it('color: font size follows seesaw, so a later copy is scaled', () => {
        const calls = record(defaults({ shapes: 2, fontScale: 0.5, rotation: 0 }))
        const width = (c: Call) => {
            const xs = (c.args[0] as number[][]).flatMap((l) => l.filter((_, i) => i % 2 === 0))
            return Math.max(...xs) - Math.min(...xs)
        }
        const paths = calls.slice(1)
        expect(width(paths[0])).toBeCloseTo(width(paths[4]) * 2, 1)
    })

    it('line art: outline mode gives closed contours per copy', () => {
        const art = wordyTool.lineArt(defaults({ shapes: 2 }), { frame }, null)
        expect(art.length).toBeGreaterThan(0)
        for (const { pen, points } of art) {
            expect(pen).toBe(1)
            expect(points.slice(0, 2)).toEqual(points.slice(-2))
        }
    })

    it('line art: Hershey Sans gives open strokes', () => {
        const art = wordyTool.lineArt(defaults({ shapes: 2, lineFont: 'futural' }), { frame }, null)
        expect(art.length).toBeGreaterThan(0)
        expect(art.some(({ points }) => points[0] !== points.at(-2) || points[1] !== points.at(-1))).toBe(true)
        expect(art.every(({ points }) => points.every(Number.isFinite))).toBe(true)
    })

    it('line art: Fill hides the lines that later copies cover', async () => {
        const length = (g: { points: number[] }[]) => g.reduce((s, l) => s + polylineLength(l.points), 0)
        const p = defaults({ shapes: 20, fill: true })
        const data = await wordyTool.prepare!(p, { frame })
        expect(hidden(data)).not.toBeNull()
        const filled = wordyTool.lineArt(p, { frame }, data)
        const plain = wordyTool.lineArt(p, { frame }, null)
        expect(length(filled)).toBeGreaterThan(0)
        expect(length(filled)).toBeLessThan(length(plain) * 0.8)
        expect(filled.every(({ pen, points }) => pen === 1 && points.every(Number.isFinite))).toBe(true)
    })

    it('Fill is skipped without fill or with a Hershey font: the data holds all lines', async () => {
        for (const p of [defaults({ fill: false }), defaults({ fill: true, lineFont: 'futural' })]) {
            const data = await wordyTool.prepare!(p, { frame })
            const plain = wordyTool.lineArt(p, { frame }, null)
            const lines = hidden(data) as { lines: PackedParts; count: number }
            // shapes + 1 copies
            expect(lines.count).toBe((p.shapes as number) + 1)
            expect(unpackPieces(lines.lines).map((l) => l.points)).toEqual(plain.map((l) => l.points))
            expect(wordyTool.lineArt(p, { frame }, data)).toEqual(plain)
        }
    })

    it('blank text gives nothing and a hint', () => {
        const p = defaults({ text: '   ' })
        expect(wordyTool.lineArt(p, { frame }, null)).toEqual([])
        expect(wordyTool.messages!(p, null)).toEqual(['Type some text to draw.'])
        expect(record(p).slice(1)).toEqual([])
    })

    it('names characters the font cannot draw', () => {
        const p = defaults({ text: 'Hi😀' })
        expect(wordyTool.messages!(p, null)).toEqual(['Not in this font: 😀'])
        const h = defaults({ text: 'Hé😀', lineFont: 'futural' })
        expect(wordyTool.messages!(h, null)).toEqual([
            'Not in this font: 😀',
            'Line art with Hershey fonts draws only basic Latin; skipped: é😀',
        ])
        const only = defaults({ text: 'Hé', lineFont: 'futural' })
        expect(wordyTool.messages!(only, null)).toEqual([
            'Line art with Hershey fonts draws only basic Latin; skipped: é',
        ])
    })

    it('extreme params stay finite', () => {
        for (const over of [{ shapes: 2 }, { shapes: 300, fontScale: 1 }, { fontScale: -1 }, { fontSize: 0.1 }]) {
            const art = wordyTool.lineArt(defaults(over), { frame }, null)
            expect(art.every(({ points }) => points.every(Number.isFinite))).toBe(true)
        }
    })

    it('y-wobble-freq defaults to 0.5, the value the homepage range input clamps its 0 to', () => {
        expect(defaultParams(wordyTool.params).yWobbleFreq).toBe(0.5)
        expect(sanitizeParams(wordyTool.params, { yWobbleFreq: 0 }).yWobbleFreq).toBe(0.5)
    })

    it('multi pens: the first half of the copies is pen 2, the second half pen 5', () => {
        for (const lineFont of ['outline', 'futural'] as const) {
            const base = { lineFont, shapes: 4, text: 'I' }
            const p = defaults({ ...base, fill: false, ...({ penMode: 'multi', pens: [2, 5] } as any) })
            const out = wordyTool.lineArt(p, { frame }, null)
            const pens = out.map((l) => l.pen)
            expect(pens).toEqual([...pens].sort())
            expect(out[0].pen).toBe(2)
            expect(out.at(-1)!.pen).toBe(5)
            expect(new Set(pens)).toEqual(new Set([2, 5]))
        }
    })

    it('multi pens with Fill: pens follow the copies', async () => {
        const p = defaults({
            shapes: 4,
            text: 'I',
            lineFont: 'outline',
            fill: true,
            ...({ penMode: 'multi', pens: [2, 5] } as any),
        })
        const out = wordyTool.lineArt(p, { frame }, await wordyTool.prepare!(p, { frame }))
        expect(new Set(out.map((l) => l.pen))).toEqual(new Set([2, 5]))
    })
})

describe('wordyCopiesNode and wordySheet', () => {
    const copyKeys = [
        'text',
        'font',
        'fontSize',
        'fontScale',
        'lineFont',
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
        'wobble',
    ]

    it('the copies node has the 17 copy keys of the sheet, with the same spec objects', () => {
        expect(Object.keys(wordyCopiesNode.params)).toEqual(copyKeys)
        for (const key of copyKeys) {
            expect(wordyCopiesNode.params[key as keyof typeof wordyCopiesNode.params]).toBe(
                wordySheet[key as keyof typeof wordySheet]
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
        const shared = ringsChain('wordy-copies')
            .slice(1)
            .map((step) => getNodeType(step.type)!.params as unknown as Specs)
        let checked = 0
        for (const [key, spec] of Object.entries(wordySheet as unknown as Specs)) {
            if (copyKeys.includes(key)) continue
            const own = shared.find((params) => Object.hasOwn(params, key))
            expect(own, key).toBeDefined()
            for (const field of fields) expect(own![key][field], `${key}.${field}`).toEqual(spec[field])
            checked++
        }
        expect(checked).toBe(16)
    })
})

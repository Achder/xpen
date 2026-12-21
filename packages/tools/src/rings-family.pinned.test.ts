import { createHash } from 'node:crypto'
import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamSpec, ParamValue, Tool } from './define'
import { draftPrepare } from './draft'
import { defaultParams, visibleParams } from './params'
import { squaddleTool, swirlyTool, wordyTool } from './registry'
import { hashOf } from './test-variants'
import { HERSHEY_FONTS } from './wordy/hershey'

/**
 * Hashes of today's behaviour of Swirly, Squaddle and Wordy, recorded before their cores were split into smaller
 * nodes. They use the compiled tools of the registry, so they hold before and after the split. A changed hash means
 * the plot output, the colour calls or the panel changed.
 *
 * To regenerate (never, unless a change is intended): run
 * `PINNED_PRINT=1 mise exec -- pnpm --filter @xpen/tools exec vitest run rings-family.pinned`, then paste the
 * printed objects over `PINNED` and `KEYS`.
 */
const PINNED: Record<string, string> = {
    'swirly lineArt default': '741b037771e6b6db',
    'swirly lineArt no fill': '19918e10166e030f',
    'swirly lineArt multi pens 2,5': '3ce596aa59bc1207',
    'swirly lineArt multi pen 3 no fill': '51cc1afae2d0c2fa',
    'swirly lineArt border, place': '12fa6645c2ce243c',
    'swirly lineArt stride 0.05': 'de4835ac1b12bee4',
    'swirly lineArt freq -5 radiusMin 0': '9d1cf5b88717456c',
    'swirly lineArt null data': '19918e10166e030f',
    'swirly colour default prepared': 'ed307738ebc5d805',
    'swirly colour default null': 'ed307738ebc5d805',
    'swirly colour changed prepared': '002598a943310a01',
    'swirly colour changed null': '002598a943310a01',
    'swirly specs': '4aa64c99174b8aea',
    'swirly visible single lineArt': '95224980274c31cd',
    'swirly visible single color': 'c80c74a2a04d2893',
    'swirly visible multi lineArt': '96a81240932083b9',
    'swirly visible multi color': '175742444a98c56b',
    'squaddle lineArt default': '78e9ae8f6edd0eab',
    'squaddle lineArt no fill': '56966550515dc12a',
    'squaddle lineArt multi pens 2,5': '8ebeec4f7a666049',
    'squaddle lineArt multi pen 3 no fill': 'be21b472eccc9024',
    'squaddle lineArt border, place': 'c177637dd3743405',
    'squaddle lineArt shapes 2': 'e4f400af8e962e80',
    'squaddle lineArt radiusWobble -1 shapes 300': '993759187e464435',
    'squaddle lineArt null data': '56966550515dc12a',
    'squaddle colour default prepared': 'f11af0815cffea9a',
    'squaddle colour default null': 'f11af0815cffea9a',
    'squaddle colour changed prepared': '2946f3b8dd36d6bf',
    'squaddle colour changed null': '2946f3b8dd36d6bf',
    'squaddle specs': '7b84bfff6bd35f75',
    'squaddle visible single lineArt': '9cf3c7a9ac103052',
    'squaddle visible single color': '03d408ae24521eeb',
    'squaddle visible multi lineArt': 'bee0f92bf9b8e812',
    'squaddle visible multi color': 'f0b7cf64d9a0f531',
    'wordy lineArt default': '0eeb789dafe6fff0',
    'wordy lineArt no fill': 'b126dff6c91c4438',
    'wordy lineArt multi pens 2,5': '35cb8b358415026d',
    'wordy lineArt multi pen 3 no fill': 'fa5dd7abfffbf900',
    'wordy lineArt border, place': '7f3e319e38a7edbc',
    'wordy lineArt hershey fill': '6470a366e52fcf92',
    'wordy lineArt hershey multi': 'f1c8dd0867735aca',
    'wordy lineArt empty text': 'e3b0c44298fc1c14',
    'wordy lineArt emoji text': '1c6bea98e1fa7839',
    'wordy lineArt fontScale 1 wobble 1 shapes 60': '35a6fe9d1fb25a7a',
    'wordy lineArt null data': 'b126dff6c91c4438',
    'wordy colour default prepared': 'b1c5fe5fdb2d6eea',
    'wordy colour default null': 'b1c5fe5fdb2d6eea',
    'wordy colour alpha scale prepared': '6c4506ea4d5a1cad',
    'wordy colour alpha scale null': '6c4506ea4d5a1cad',
    'wordy specs': '0c21198fc0abb76b',
    'wordy visible single lineArt': '132a0579c29f1906',
    'wordy visible single color': '905bfaffca2f4877',
    'wordy visible multi lineArt': '646899ee5f131dc0',
    'wordy visible multi color': '85cd1db4dace5d66',
    'wordy visible hershey single lineArt': 'ec99cbffd0aed580',
    'wordy visible hershey single color': '905bfaffca2f4877',
    'wordy visible hershey multi lineArt': '914bef33da555593',
    'wordy visible hershey multi color': '85cd1db4dace5d66',
    'squaddle draft coarse': 'b5bea41b6c623f7c',
    'squaddle draft lineArt': 'ff0c52b458cd4657',
    'swirly draft coarse': 'b5bea41b6c623f7c',
    'swirly draft lineArt': '83f74c6169333413',
}

/** The flat param keys in order. Swirly and Squaddle later get `fillAlphaScale` and `strokeAlphaScale` (not listed). */
const KEYS: Record<string, string[]> = {
    swirly: [
        'stride',
        'rotation',
        'fill',
        'radiusX',
        'radiusY',
        'radiusMin',
        'freq',
        'offsetX',
        'offsetY',
        'fillStart',
        'fillMid',
        'fillEnd',
        'fillAlpha',
        'strokeStart',
        'strokeMid',
        'strokeEnd',
        'strokeAlpha',
        'strokeWidth',
        'bgAngle',
        'bgStart',
        'bgEnd',
        'colorSpace',
        'pens',
        'placeRotation',
        'placeScale',
        'placeX',
        'placeY',
        'penMode',
        'pen',
        'borderPen',
        'border',
        'borderInset',
        'borderColor',
    ],
    squaddle: [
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
        'fillStart',
        'fillMid',
        'fillEnd',
        'fillAlpha',
        'strokeStart',
        'strokeMid',
        'strokeEnd',
        'strokeAlpha',
        'strokeWidth',
        'bgAngle',
        'bgStart',
        'bgEnd',
        'colorSpace',
        'pens',
        'placeRotation',
        'placeScale',
        'placeX',
        'placeY',
        'penMode',
        'pen',
        'borderPen',
        'border',
        'borderInset',
        'borderColor',
    ],
    wordy: [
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
        'fillStart',
        'fillMid',
        'fillEnd',
        'fillAlpha',
        'fillAlphaScale',
        'strokeStart',
        'strokeMid',
        'strokeEnd',
        'strokeWidth',
        'strokeAlpha',
        'strokeAlphaScale',
        'bgAngle',
        'bgStart',
        'bgEnd',
        'colorSpace',
        'pens',
        'placeRotation',
        'placeScale',
        'placeX',
        'placeY',
        'penMode',
        'pen',
        'borderPen',
        'border',
        'borderInset',
        'borderColor',
    ],
}

const print = Boolean(process.env.PINNED_PRINT)
const printed: Record<string, string> = {}
const printedKeys: Record<string, string[]> = {}

function sha(text: string): string {
    return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

function check(name: string, hash: string) {
    printed[name] = hash
    if (!print) expect(hash).toBe(PINNED[name])
}

type Values = Record<string, ParamValue>
interface Case {
    name: string
    over: Values
    frame?: { w: number; h: number }
}

const tools: Record<string, Tool<any, any>> = { swirly: swirlyTool, squaddle: squaddleTool, wordy: wordyTool }
const hershey = HERSHEY_FONTS[0].value

const COMMON: Case[] = [
    { name: 'no fill', over: { fill: false } },
    { name: 'multi pens 2,5', over: { penMode: 'multi', pens: [2, 5] } },
    { name: 'multi pen 3 no fill', over: { penMode: 'multi', pens: [3], fill: false } },
    {
        name: 'border, place',
        over: { border: true, borderInset: 5, placeRotation: 30, placeScale: 150, placeX: 10 },
        frame: { w: 180, h: 267 },
    },
]
const LINE_ART: Record<string, Case[]> = {
    swirly: [
        { name: 'stride 0.05', over: { stride: 0.05 } },
        { name: 'freq -5 radiusMin 0', over: { freq: -5, radiusMin: 0 } },
    ],
    squaddle: [
        { name: 'shapes 2', over: { shapes: 2 } },
        { name: 'radiusWobble -1 shapes 300', over: { radiusWobble: -1, shapes: 300 } },
    ],
    wordy: [
        { name: 'hershey fill', over: { lineFont: hershey } },
        { name: 'hershey multi', over: { lineFont: hershey, penMode: 'multi' } },
        { name: 'empty text', over: { text: '' } },
        { name: 'emoji text', over: { text: 'Hi😀' } },
        { name: 'fontScale 1 wobble 1 shapes 60', over: { fontScale: 1, wobble: 1, shapes: 60 } },
    ],
}

function valuesOf(id: string, over: Values): Values {
    return { ...defaultParams(tools[id].params), ...over }
}

describe.each(Object.keys(tools))('%s pinned', (id) => {
    const tool = tools[id]
    const cases = [{ name: 'default', over: {} }, ...COMMON, ...LINE_ART[id]] as Case[]
    const extra = ['fillAlphaScale', 'strokeAlphaScale'].filter((k) => !KEYS[id].includes(k))

    it.each(cases)('line art: $name', { timeout: 30_000 }, async ({ name, over, frame = { w: 100, h: 150 } }) => {
        const p = valuesOf(id, over)
        const data = await tool.prepare!(p, { frame })
        check(`${id} lineArt ${name}`, hashOf(tool.lineArt(p, { frame }, data)))
    })

    it('line art: no prepared data, fill on', () => {
        const frame = { w: 100, h: 150 }
        const p = valuesOf(id, {})
        check(`${id} lineArt null data`, hashOf(tool.lineArt(p, { frame }, null)))
    })

    const colours: Case[] = [
        { name: 'default', over: {} },
        id === 'wordy'
            ? { name: 'alpha scale', over: { fillAlphaScale: 0.5, strokeAlphaScale: -0.5 } }
            : { name: 'changed', over: { fillAlpha: 0.5, strokeWidth: 0.35, colorSpace: 'hwb', bgAngle: 90 } },
    ]
    it.each(colours)('colour: $name, prepared and null', async ({ name, over }) => {
        const frame = { w: 100, h: 150 }
        const p = valuesOf(id, over)
        const data = await tool.prepare!(p, { frame })
        const record = (d: unknown) => {
            const calls: unknown[] = []
            const target = new Proxy({} as VectorTarget, {
                get:
                    (_, method: string) =>
                    (...args: unknown[]) =>
                        calls.push([method, args.slice(0, -1), args.at(-1)]),
            })
            tool.color!(target, p, { frame }, d)
            // typed arrays and arrays give the same JSON; key order of the styles is kept
            return sha(JSON.stringify(calls, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as any) : v)))
        }
        check(`${id} colour ${name} prepared`, record(data))
        check(`${id} colour ${name} null`, record(null))
    })

    it('schema', () => {
        const keys = Object.keys(tool.params)
        printedKeys[id] = keys.filter((k) => id === 'wordy' || !/AlphaScale$/.test(k))
        if (print) return
        expect(keys.filter((k) => !extra.includes(k))).toEqual(KEYS[id])
        expect(keys.filter((k) => extra.includes(k)).length).toBeLessThanOrEqual(extra.length)
    })

    it('schema specs', () => {
        const rows = (printedKeys[id] ?? KEYS[id]).map((key) => {
            const s = tool.params[key] as ParamSpec & Record<string, unknown>
            return [
                key,
                s.kind,
                s.label,
                s.section,
                s.default,
                s.min,
                s.max,
                s.step,
                s.reset,
                s.only,
                s.hint,
                s.unit,
                s.control,
                s.visual,
                s.tint,
                s.pair,
                s.options,
                s.maxLength,
            ]
        })
        check(`${id} specs`, sha(JSON.stringify(rows)))
    })

    const shown: Case[] = [
        { name: 'single', over: { penMode: 'single' } },
        { name: 'multi', over: { penMode: 'multi' } },
        ...(id === 'wordy'
            ? [
                  { name: 'hershey single', over: { lineFont: hershey, penMode: 'single' } },
                  { name: 'hershey multi', over: { lineFont: hershey, penMode: 'multi' } },
              ]
            : []),
    ]
    it.each(shown.flatMap((c) => (['lineArt', 'color'] as const).map((mode) => ({ ...c, mode }))))(
        'visible: $name $mode',
        ({ name, over, mode }) => {
            const list = visibleParams(tool.params, valuesOf(id, over), mode).filter((k) => !extra.includes(k))
            check(`${id} visible ${name} ${mode}`, sha(JSON.stringify(list)))
        }
    )
})

describe('draft', () => {
    it.each(['squaddle', 'swirly'])('%s default', async (id) => {
        const tool = tools[id]
        const frame = { w: 100, h: 150 }
        const p = valuesOf(id, {})
        const draft = draftPrepare(() => tool.prepare!(p, { frame }))
        const data = await draft.value
        check(`${id} draft coarse`, sha(String(draft.coarse)))
        check(`${id} draft lineArt`, hashOf(tool.lineArt(p, { frame }, data)))
    })
})

describe('tool fields and messages', () => {
    const fields = (t: Tool<any, any>) => ({
        prepareDeps: [...(t.prepareDeps ?? [])].sort(),
        worker: t.worker,
        prepareUsesFrame: t.prepareUsesFrame,
        gpuPreview: t.gpuPreview,
        clipToFrame: t.clipToFrame,
    })

    it('swirly fields', () => {
        expect(fields(swirlyTool)).toEqual({
            prepareDeps: [
                'border',
                'borderInset',
                'fill',
                'freq',
                'offsetX',
                'offsetY',
                'radiusMin',
                'radiusX',
                'radiusY',
                'rotation',
                'stride',
            ],
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
        })
    })
    it('squaddle fields', () => {
        expect(fields(squaddleTool)).toEqual({
            prepareDeps: [
                'border',
                'borderInset',
                'fill',
                'radiusFreq',
                'radiusWobble',
                'radiusX',
                'radiusY',
                'rotation',
                'shapes',
                'xAmplitude',
                'xStride',
                'xWobbleFreq',
                'xWobblePhase',
                'yAmplitude',
                'yStride',
                'yWobbleFreq',
                'yWobblePhase',
            ],
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
        })
    })
    it('wordy fields', () => {
        expect(fields(wordyTool)).toEqual({
            prepareDeps: [
                'border',
                'borderInset',
                'fill',
                'font',
                'fontScale',
                'fontSize',
                'lineFont',
                'rotation',
                'shapes',
                'text',
                'wobble',
                'xAmplitude',
                'xStride',
                'xWobbleFreq',
                'xWobblePhase',
                'yAmplitude',
                'yStride',
                'yWobbleFreq',
                'yWobblePhase',
            ],
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
        })
    })

    it('wordy messages', () => {
        const msg = (over: Values) => wordyTool.messages!(valuesOf('wordy', over) as any, null)
        expect(msg({ text: '' })).toEqual(['Type some text to draw.'])
        expect(msg({ text: 'Hi😀' })).toEqual(['Not in this font: 😀'])
        expect(msg({ text: 'Hé😀', lineFont: hershey })).toEqual([
            'Not in this font: 😀',
            'Line art with Hershey fonts draws only basic Latin; skipped: é😀',
        ])
    })
})

it('prints', () => {
    if (!print) return
    console.log(JSON.stringify(printed, null, 4))
    console.log(JSON.stringify(printedKeys, null, 4))
    console.log(JSON.stringify({ s: Object.keys(printed).length }))
})

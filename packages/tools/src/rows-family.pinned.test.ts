import { describe, expect, it } from 'vitest'
import type { ParamValue, Tool } from './define'
import { draftPrepare } from './draft'
import { defaultParams, visibleParams } from './params'
import { displaceTool, wavesTool } from './registry'
import { hashOf, recordColor, sha, specRow, variantsOf } from './test-variants'

/**
 * Hashes of today's behaviour of Waves and Displace, recorded before their cores were split into chains of smaller
 * nodes. They use the compiled tools of the registry and never look into the prepared data (its shape changes with
 * the split): always `prepare` -> `lineArt` / `color`. A changed hash means the plot output, the colour calls or the
 * panel changed.
 *
 * To regenerate (never, unless a change is intended): run
 * `PINNED_PRINT=1 mise exec -- pnpm --filter @xpen/tools exec vitest run rows-family.pinned --silent=false`, then paste
 * the printed objects over `PINNED` and `KEYS`.
 */
const PINNED: Record<string, string> = {
    'waves lineArt default': '19e624f34b1f007e',
    'waves lineArt no fill': '7e1b14a846f7ac65',
    'waves lineArt no fill connect': 'c13c1b574e0cd318',
    'waves lineArt fill connect': '19e624f34b1f007e',
    'waves lineArt multi 2,5 fill': 'f9095b4817fd91b3',
    'waves lineArt multi 2,5 no fill': '99ca5095f3c39330',
    'waves lineArt multi 2,5 no fill connect': '7c6626fe0ed86f42',
    'waves lineArt multi 3 no fill connect': 'c94e317b7a242d30',
    'waves lineArt multi 1,2,3,4 rows 5 no fill connect': '5200ed675c1266bd',
    'waves lineArt rows 1': 'eb72ba54fd0b5ee7',
    'waves lineArt rows 2': '9579f68ee20469b4',
    'waves lineArt rows 120 detail 600': '8ec656b4fdaff05f',
    'waves lineArt shape triangle': '8cf903e1739bb534',
    'waves lineArt shape square': 'dcea310e6f7fef2b',
    'waves lineArt shape saw': 'bf987691eb3469f1',
    'waves lineArt shape hills': '55337d8cc29ff9aa',
    'waves lineArt harmonic': '2ee2169f2d622bf9',
    'waves lineArt strong morph': '5921439a8cebcdfc',
    'waves lineArt freq 40 morph 3': 'f585feb7babf3a52',
    'waves lineArt morph -1': 'b79d306056f84682',
    'waves lineArt margins tilt fan': 'cf387e84e21be915',
    'waves lineArt taper focus': '7e10baca750394cb',
    'waves lineArt border place fill': '3a269b506462186d',
    'waves lineArt border place no fill connect': 'c226d813002aa0cb',
    'waves colour default': '7519a40d12bd459b',
    'waves colour no fill': '7519a40d12bd459b',
    'waves colour changed': 'e6a04f1026bb367b',
    'waves colour strokeAlpha 0': '68d657b424fd83fb',
    'waves colour strokeWidth 0': '68d657b424fd83fb',
    'waves colour fillAlpha 0': 'b28f6f2a6ee3449b',
    'waves colour rows 1': '286d8c965488f246',
    'waves colour multi': '7519a40d12bd459b',
    'waves colour big frame': 'a5c02b57595d875e',
    'waves draft default coarse': 'b5bea41b6c623f7c',
    'waves draft default lineArt': 'cac6d0b019f32baa',
    'waves draft default colour': '0032da3430f818a3',
    'waves draft no fill coarse': 'b5bea41b6c623f7c',
    'waves draft no fill lineArt': '459740d0a023ef96',
    'waves draft no fill colour': '0032da3430f818a3',
    'waves specs': 'e34cabab2fcbfad6',
    'waves visible single fill true focus 0 lineArt': 'eac26bae6b2a95e3',
    'waves visible single fill true focus 0 color': '5e958d09bf119a39',
    'waves visible single fill true focus 0.5 lineArt': '3f0ab057d542ea55',
    'waves visible single fill true focus 0.5 color': 'ee1ef17d92eb057f',
    'waves visible single fill false focus 0 lineArt': '1b31f7fcca69a1c0',
    'waves visible single fill false focus 0 color': '5e958d09bf119a39',
    'waves visible single fill false focus 0.5 lineArt': 'c9d60476aabe4e69',
    'waves visible single fill false focus 0.5 color': 'ee1ef17d92eb057f',
    'waves visible multi fill true focus 0 lineArt': 'd9690b279c94a5a5',
    'waves visible multi fill true focus 0 color': 'bdb1c2cead6b6994',
    'waves visible multi fill true focus 0.5 lineArt': '586a99e1debcd2db',
    'waves visible multi fill true focus 0.5 color': 'ff65f3d58967acd7',
    'waves visible multi fill false focus 0 lineArt': '7592dc1a28db6cd7',
    'waves visible multi fill false focus 0 color': 'bdb1c2cead6b6994',
    'waves visible multi fill false focus 0.5 lineArt': '7efe72ea2a8fd63d',
    'waves visible multi fill false focus 0.5 color': 'ff65f3d58967acd7',
    'displace lineArt default': '51d63b6a411a891e',
    'displace lineArt no fill': '960c01bfed3aa256',
    'displace lineArt not flat': 'd2b6bc845296e649',
    'displace lineArt no fill not flat': '07f9368842df5032',
    'displace lineArt multi 2,5': 'd585b2ec9dd096cb',
    'displace lineArt multi 3 no fill': '3376766556878f29',
    'displace lineArt multi 1,2,1': '39e1a9957e64d468',
    'displace lineArt border place': '69da39781e6d5d8e',
    'displace lineArt rows 2 detail 20 octaves 1': '02cfd3bb5e1b0f95',
    'displace lineArt rows 120 detail 600 octaves 8': '3a67d9f1788ab977',
    'displace lineArt style smooth': '3c0f91c979a0f0fa',
    'displace lineArt style billow': '150d4fe1e1b51a1e',
    'displace lineArt style stepped': '864df6a4980c96ac',
    'displace lineArt coverage 0': 'b706cfd4971f5b7e',
    'displace lineArt coverage 0 not flat': 'e3b0c44298fc1c14',
    'displace lineArt coverage 1': '8b52248c3c0ad107',
    'displace lineArt amplitude -30 scale 0.2': '7d07aacf0ecefbb5',
    'displace lineArt warp 0': '4892bda5e527fd53',
    'displace lineArt margins': 'ae75f2301576e8b1',
    'displace lineArt frame 267x180': '09d4f65c6ad39d4c',
    'displace colour default': '26dc0c79d0af3d49',
    'displace colour no fill': '26dc0c79d0af3d49',
    'displace colour not flat': '25f8cc7d649ad20c',
    'displace colour strokeAlpha 0': 'd51f90642cb8acb5',
    'displace colour strokeWidth 0': 'd51f90642cb8acb5',
    'displace colour hwb changed': 'cfa855a6a4f1d28a',
    'displace colour upper case fill': 'f78d6d70410d323e',
    'displace colour border place': 'b89d58a3b38c0208',
    'displace draft default coarse': 'b5bea41b6c623f7c',
    'displace draft default lineArt': '75c695d84dab0d7c',
    'displace draft default colour': '4cf3c04a05e864fb',
    'displace draft no fill coarse': 'b5bea41b6c623f7c',
    'displace draft no fill lineArt': 'b046291b8468ba0f',
    'displace draft no fill colour': '4cf3c04a05e864fb',
    'displace specs': '9d1356ff832fe17c',
    'displace visible single fill true coverage 1 lineArt': '2e41ab4a711e81d7',
    'displace visible single fill true coverage 1 color': '2a8ce079f4ddf937',
    'displace visible single fill true coverage 0.5 lineArt': '3dac1c58b2f1eaf6',
    'displace visible single fill true coverage 0.5 color': 'ee5b7b6387e05291',
    'displace visible single fill false coverage 1 lineArt': '2e41ab4a711e81d7',
    'displace visible single fill false coverage 1 color': '2a8ce079f4ddf937',
    'displace visible single fill false coverage 0.5 lineArt': '3dac1c58b2f1eaf6',
    'displace visible single fill false coverage 0.5 color': 'ee5b7b6387e05291',
    'displace visible multi fill true coverage 1 lineArt': '63c16a10df928b20',
    'displace visible multi fill true coverage 1 color': '72ec46901aa00718',
    'displace visible multi fill true coverage 0.5 lineArt': '2884b6717c18a74b',
    'displace visible multi fill true coverage 0.5 color': '0ea5bd6812f3c32b',
    'displace visible multi fill false coverage 1 lineArt': '63c16a10df928b20',
    'displace visible multi fill false coverage 1 color': '72ec46901aa00718',
    'displace visible multi fill false coverage 0.5 lineArt': '2884b6717c18a74b',
    'displace visible multi fill false coverage 0.5 color': '0ea5bd6812f3c32b',
    'waves canvas default': '4389aa0259f401a2',
    'waves canvas frequency 0': '4f53cda18c2baa0c',
    'waves canvas border place': '49438692c8ce4395',
}

const KEYS: Record<string, string[]> = {
    waves: [
        'rows',
        'detail',
        'marginX',
        'marginY',
        'fill',
        'connect',
        'shape',
        'amplitude',
        'frequency',
        'phase',
        'harmonicAmp',
        'harmonicRatio',
        'harmonicPhaseStep',
        'phaseStep',
        'freqMorph',
        'ampMorph',
        'swell',
        'tilt',
        'fan',
        'noiseAmp',
        'noiseScale',
        'noiseMorph',
        'seed',
        'taper',
        'focus',
        'focusCenter',
        'strokeStart',
        'strokeMid',
        'strokeEnd',
        'strokeAlpha',
        'strokeWidth',
        'fillStart',
        'fillEnd',
        'fillAlpha',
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
    displace: [
        'rows',
        'detail',
        'marginX',
        'marginY',
        'amplitude',
        'fill',
        'flat',
        'style',
        'scale',
        'octaves',
        'warp',
        'seed',
        'coverage',
        'areaScale',
        'softness',
        'background',
        'fillColor',
        'strokeStart',
        'strokeEnd',
        'strokeAlpha',
        'strokeWidth',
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

/** `prepareDeps` sorted: 27 keys of Waves, 17 of Displace. */
const DEPS: Record<string, string[]> = {
    waves: [
        'ampMorph',
        'amplitude',
        'border',
        'borderInset',
        'detail',
        'fan',
        'fill',
        'focus',
        'focusCenter',
        'freqMorph',
        'frequency',
        'harmonicAmp',
        'harmonicPhaseStep',
        'harmonicRatio',
        'marginX',
        'marginY',
        'noiseAmp',
        'noiseMorph',
        'noiseScale',
        'phase',
        'phaseStep',
        'rows',
        'seed',
        'shape',
        'swell',
        'taper',
        'tilt',
    ],
    displace: [
        'amplitude',
        'areaScale',
        'border',
        'borderInset',
        'coverage',
        'detail',
        'fill',
        'flat',
        'marginX',
        'marginY',
        'octaves',
        'rows',
        'scale',
        'seed',
        'softness',
        'style',
        'warp',
    ],
}

const print = Boolean(process.env.PINNED_PRINT)
const printed: Record<string, string> = {}
const printedKeys: Record<string, string[]> = {}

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

const tools: Record<string, Tool<any, any>> = { waves: wavesTool, displace: displaceTool }
const BIG = { w: 180, h: 267 }
const PLACE = { border: true, borderInset: 5, placeRotation: 30, placeScale: 150, placeX: 10 }

function valuesOf(id: string, over: Values): Values {
    return { ...defaultParams(tools[id].params), ...over }
}

const LINE_ART: Record<string, Case[]> = {
    waves: [
        { name: 'default', over: {} },
        { name: 'no fill', over: { fill: false } },
        { name: 'no fill connect', over: { fill: false, connect: true } },
        { name: 'fill connect', over: { fill: true, connect: true } },
        { name: 'multi 2,5 fill', over: { penMode: 'multi', pens: [2, 5] } },
        { name: 'multi 2,5 no fill', over: { penMode: 'multi', pens: [2, 5], fill: false } },
        { name: 'multi 2,5 no fill connect', over: { penMode: 'multi', pens: [2, 5], fill: false, connect: true } },
        { name: 'multi 3 no fill connect', over: { penMode: 'multi', pens: [3], fill: false, connect: true } },
        {
            name: 'multi 1,2,3,4 rows 5 no fill connect',
            over: { penMode: 'multi', pens: [1, 2, 3, 4], rows: 5, fill: false, connect: true },
        },
        { name: 'rows 1', over: { rows: 1 } },
        { name: 'rows 2', over: { rows: 2 } },
        { name: 'rows 120 detail 600', over: { rows: 120, detail: 600 }, frame: BIG },
        { name: 'shape triangle', over: { shape: 'triangle' } },
        { name: 'shape square', over: { shape: 'square' } },
        { name: 'shape saw', over: { shape: 'saw' } },
        { name: 'shape hills', over: { shape: 'hills' } },
        { name: 'harmonic', over: { rows: 23, harmonicAmp: 0.5, shape: 'saw' } },
        {
            name: 'strong morph',
            over: { amplitude: 5, frequency: 2, noiseAmp: 2.5, noiseMorph: 0.12, harmonicPhaseStep: -9 },
        },
        { name: 'freq 40 morph 3', over: { amplitude: 20, frequency: 40, freqMorph: 3, ampMorph: 3 } },
        { name: 'morph -1', over: { freqMorph: -1, ampMorph: -1 } },
        { name: 'margins tilt fan', over: { marginX: 0.4, marginY: 0.4, tilt: 1, fan: -1 } },
        { name: 'taper focus', over: { taper: 1, focus: 1, focusCenter: 0 } },
        { name: 'border place fill', over: PLACE, frame: BIG },
        { name: 'border place no fill connect', over: { ...PLACE, fill: false, connect: true }, frame: BIG },
    ],
    displace: [
        { name: 'default', over: {} },
        { name: 'no fill', over: { fill: false } },
        { name: 'not flat', over: { flat: false } },
        { name: 'no fill not flat', over: { fill: false, flat: false } },
        { name: 'multi 2,5', over: { penMode: 'multi', pens: [2, 5] } },
        { name: 'multi 3 no fill', over: { penMode: 'multi', pens: [3], fill: false } },
        { name: 'multi 1,2,1', over: { penMode: 'multi', pens: [1, 2, 1] } },
        { name: 'border place', over: PLACE, frame: BIG },
        { name: 'rows 2 detail 20 octaves 1', over: { rows: 2, detail: 20, octaves: 1 } },
        { name: 'rows 120 detail 600 octaves 8', over: { rows: 120, detail: 600, octaves: 8 }, frame: BIG },
        { name: 'style smooth', over: { style: 'smooth' } },
        { name: 'style billow', over: { style: 'billow' } },
        { name: 'style stepped', over: { style: 'stepped' } },
        { name: 'coverage 0', over: { coverage: 0 } },
        { name: 'coverage 0 not flat', over: { coverage: 0, flat: false } },
        { name: 'coverage 1', over: { coverage: 1 } },
        { name: 'amplitude -30 scale 0.2', over: { amplitude: -30, scale: 0.2 } },
        { name: 'warp 0', over: { warp: 0 } },
        { name: 'margins', over: { marginX: 0.4, marginY: 0.4 } },
        { name: 'frame 267x180', over: {}, frame: { w: 267, h: 180 } },
    ],
}

const COLOUR: Record<string, Case[]> = {
    waves: [
        { name: 'default', over: {} },
        { name: 'no fill', over: { fill: false } },
        { name: 'changed', over: { fillAlpha: 0.5, strokeWidth: 0.35, colorSpace: 'hwb', bgAngle: 0 } },
        { name: 'strokeAlpha 0', over: { strokeAlpha: 0 } },
        { name: 'strokeWidth 0', over: { strokeWidth: 0 } },
        { name: 'fillAlpha 0', over: { fillAlpha: 0 } },
        { name: 'rows 1', over: { rows: 1 } },
        { name: 'multi', over: { penMode: 'multi', pens: [2, 5] } },
        { name: 'big frame', over: {}, frame: BIG },
    ],
    displace: [
        { name: 'default', over: {} },
        { name: 'no fill', over: { fill: false } },
        { name: 'not flat', over: { flat: false } },
        { name: 'strokeAlpha 0', over: { strokeAlpha: 0 } },
        { name: 'strokeWidth 0', over: { strokeWidth: 0 } },
        {
            name: 'hwb changed',
            over: { colorSpace: 'hwb', strokeStart: '#112233', strokeEnd: '#44AA66', background: '#101820' },
        },
        { name: 'upper case fill', over: { fillColor: '#FFAA00' } },
        { name: 'border place', over: PLACE, frame: BIG },
    ],
}

const GESTURES: Case[] = [
    { name: 'default', over: {} },
    { name: 'frequency 0', over: { frequency: 0 } },
    { name: 'border place', over: PLACE, frame: BIG },
]

describe.each(Object.keys(tools))('%s pinned', (id) => {
    const tool = tools[id]

    it.each(LINE_ART[id])(
        'line art: $name',
        { timeout: 30_000 },
        async ({ name, over, frame = { w: 100, h: 150 } }) => {
            const p = valuesOf(id, over)
            const data = await tool.prepare!(p, { frame })
            check(`${id} lineArt ${name}`, hashOf(tool.lineArt(p, { frame }, data)))
        }
    )

    it.each(COLOUR[id])('colour: $name', async ({ name, over, frame = { w: 100, h: 150 } }) => {
        const p = valuesOf(id, over)
        const data = await tool.prepare!(p, { frame })
        check(`${id} colour ${name}`, recordColor(tool, p, { frame }, data))
    })

    it.each([
        { name: 'default', over: {} },
        { name: 'no fill', over: { fill: false } },
    ] as Case[])('draft: $name', async ({ name, over }) => {
        const frame = { w: 100, h: 150 }
        const p = valuesOf(id, over)
        const draft = draftPrepare(() => tool.prepare!(p, { frame }))
        const data = await draft.value
        check(`${id} draft ${name} coarse`, sha(String(draft.coarse)))
        check(`${id} draft ${name} lineArt`, hashOf(tool.lineArt(p, { frame }, data)))
        check(`${id} draft ${name} colour`, recordColor(tool, p, { frame }, data))
    })

    it('schema', () => {
        printedKeys[id] = Object.keys(tool.params)
        if (!print) expect(printedKeys[id]).toEqual(KEYS[id])
    })

    it('schema specs', () => {
        const rows = Object.keys(tool.params).map((key) => specRow(key, tool.params[key]))
        check(`${id} specs`, sha(JSON.stringify(rows)))
    })

    const shown: Case[] = []
    for (const penMode of ['single', 'multi']) {
        for (const fill of [true, false]) {
            const [key, low, high] = id === 'waves' ? ['focus', 0, 0.5] : ['coverage', 1, 0.5]
            for (const v of [low, high]) {
                shown.push({ name: `${penMode} fill ${fill} ${key} ${v}`, over: { penMode, fill, [key]: v } })
            }
        }
    }
    it.each(shown.flatMap((c) => (['lineArt', 'color'] as const).map((mode) => ({ ...c, mode }))))(
        'visible: $name $mode',
        ({ name, over, mode }) => {
            const list = visibleParams(tool.params, valuesOf(id, over), mode)
            check(`${id} visible ${name} ${mode}`, sha(JSON.stringify(list)))
        }
    )
})

describe('gestures of Waves', () => {
    it.each(GESTURES)('$name', ({ name, over, frame = { w: 100, h: 150 } }) => {
        const p = valuesOf('waves', over)
        check(`waves canvas ${name}`, sha(JSON.stringify(wavesTool.canvas!(p, frame, undefined))))
    })
})

describe('tool fields', () => {
    const fields = (t: Tool<any, any>) => ({
        prepareDeps: [...(t.prepareDeps ?? [])].sort(),
        worker: t.worker,
        prepareUsesFrame: t.prepareUsesFrame,
        gpuPreview: t.gpuPreview,
        clipToFrame: t.clipToFrame,
    })
    it.each(Object.keys(tools))('%s fields', (id) => {
        const f = fields(tools[id])
        printedKeys[`${id} prepareDeps`] = f.prepareDeps
        if (print) return
        expect(f.prepareDeps).toEqual(DEPS[id])
        expect(f.prepareDeps).toHaveLength(id === 'waves' ? 27 : 17)
        expect({ ...f, prepareDeps: undefined }).toEqual({
            prepareDeps: undefined,
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
        })
    })
})

it('prints', () => {
    if (!print) return
    console.log(JSON.stringify(printed, null, 4))
    console.log(JSON.stringify(printedKeys, null, 4))
    console.log(JSON.stringify({ s: Object.keys(printed).length }))
})

// Medians of 5 runs of `prepare` + `lineArt` for the dense variant, Fill on and off, at 180x267. Prints, no assertion.
it.skipIf(!process.env.ROWS_TIMING)('timing', { timeout: 120_000 }, async () => {
    const frame = BIG
    for (const id of Object.keys(tools)) {
        const tool = tools[id]
        const dense = variantsOf(tool).find((v) => v.name === 'dense')!.params
        for (const fill of [true, false]) {
            const p = { ...dense, fill }
            const times: number[] = []
            for (let i = 0; i < 5; i++) {
                const start = performance.now()
                tool.lineArt(p, { frame }, await tool.prepare!(p, { frame }))
                times.push(performance.now() - start)
            }
            times.sort((a, b) => a - b)
            console.log(`ROWS_TIMING ${id} dense fill ${fill}: ${times[2].toFixed(0)} ms`)
        }
    }
})

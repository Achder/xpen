import { describe, expect, it } from 'vitest'
import type { VectorTarget } from '@xpen/vector/types'
import type { ParamValue, Tool } from './define'
import { draftPrepare } from './draft'
import { defaultParams, visibleParams } from './params'
import { gridTool, ribbonTool } from './registry'
import { hashOf, recordColor, sha, specRow } from './test-variants'

/**
 * Hashes of today's behaviour of Grid and Ribbon (id `river`), recorded before their cores were split into chains of
 * smaller nodes. They use the compiled tools of the registry and never look into the prepared data (its shape changes
 * with the split): always `prepare` -> `lineArt` / `color`. A changed hash means the plot output (pens and line order
 * included), the colour calls or the panel changed.
 *
 * To regenerate (never, unless a change is intended): run
 * `PINNED_PRINT=1 mise exec -- pnpm --filter @xpen/tools exec vitest run grid-ribbon.pinned --silent=false`, then
 * paste the printed objects over `PINNED`, `KEYS` and `DEPS`.
 */
const PINNED: Record<string, string> = {
    'grid lineArt default': '081aedbe5bad4f7c',
    'grid lineArt default no fill': '16488dddb88daa55',
    'grid lineArt columns one pen': '3c722edc6f7a20aa',
    'grid lineArt columns one pen no fill': 'e414ccf7d24bf1bb',
    'grid lineArt columns multi 2,2': '4f9f2db258e32b3c',
    'grid lineArt columns multi 2,2 no fill': '3bd980fbad14db2c',
    'grid lineArt columns multi 2,3': '52b40bb97e55ea52',
    'grid lineArt columns multi 2,3 no fill': '53bdf48713347a83',
    'grid lineArt columns one pen 180x267': '5bcfb4db123a9540',
    'grid lineArt columns one pen 180x267 no fill': '27acab95e59dcad8',
    'grid lineArt columns multi 2,2 180x267': 'a3e1c87251ed042e',
    'grid lineArt columns multi 2,2 180x267 no fill': '5a93d3fbd06aa246',
    'grid lineArt columns multi 2,3 180x267': 'e75ed9144a5b4f1e',
    'grid lineArt columns multi 2,3 180x267 no fill': 'dcce931c189218fd',
    'grid lineArt only columns': '44165427340d5162',
    'grid lineArt only columns no fill': '1d80e6843fb22790',
    'grid lineArt only columns multi 2,3': '6fc3a8166a1bda51',
    'grid lineArt only columns multi 2,3 no fill': 'd19b06cd8d9e51d5',
    'grid lineArt xShapes 1': '0e04c703931bfd7a',
    'grid lineArt xShapes 1 no fill': '179f85fc350d3b99',
    'grid lineArt yShapes 1': 'fc0637057c4b4cfa',
    'grid lineArt yShapes 1 no fill': 'fc0637057c4b4cfa',
    'grid lineArt xShapes 1 yShapes 1': 'e3b0c44298fc1c14',
    'grid lineArt xShapes 1 yShapes 1 no fill': 'e3b0c44298fc1c14',
    'grid lineArt flat 10x12': '372fa2018cfb3a97',
    'grid lineArt flat 10x12 no fill': '1865b268125a9ce7',
    'grid lineArt flat 10x12 multi 2,3': 'b94ef82b8f4e4eab',
    'grid lineArt flat 10x12 multi 2,3 no fill': 'a2ad98fa02480d5e',
    'grid lineArt moved': '6b8aa13e7299aca8',
    'grid lineArt moved no fill': '945b7739526716f0',
    'grid lineArt noise changed': '27b66f07b9cb02cb',
    'grid lineArt noise changed no fill': 'e475230b7b24a497',
    'grid lineArt widths 0': 'e3b0c44298fc1c14',
    'grid lineArt widths 0 no fill': 'e3b0c44298fc1c14',
    'grid lineArt frame 180x267': '344b9a86364538af',
    'grid lineArt frame 180x267 no fill': '5222a6af0a65b98c',
    'grid lineArt frame 267x180': '4fcc15338c4c4118',
    'grid lineArt frame 267x180 no fill': '0c7e4fbe63bde839',
    'grid lineArt border place': 'dd6310ac010b0fca',
    'grid lineArt border place no fill': '2edb003beae3a575',
    'grid colour default': 'f40428ce427741f9',
    'grid colour no fill': 'f40428ce427741f9',
    'grid colour columns': '1f289dc661f6ba66',
    'grid colour columns no fill': '1f289dc661f6ba66',
    'grid colour only columns': '93aa02b8d14bf620',
    'grid colour widths 0': 'aa3a8eda858e35db',
    'grid colour upper case': '44a8d03625eaa45d',
    'grid colour colours changed': '8abc4d815d80b0d7',
    'grid colour angles changed': 'e00b84e592c414a9',
    'grid colour xShapes 1': '0b1bc3c24d25b3be',
    'grid colour yShapes 1': '3c8caa0021521256',
    'grid colour flat 10x12': 'ce2857cd414e2aff',
    'grid colour moved': '5f372598ea5a8d6f',
    'grid colour multi': '1f289dc661f6ba66',
    'grid colour big frame': 'ad628642a2cf6c4f',
    'grid colour border place': '82538c8a28997185',
    'grid draft default coarse': 'b5bea41b6c623f7c',
    'grid draft default lineArt': 'e2cae2d5c00d5b44',
    'grid draft default colour': '63ab6447114a186d',
    'grid draft default no fill coarse': 'b5bea41b6c623f7c',
    'grid draft default no fill lineArt': 'c23db48b9ec3019c',
    'grid draft default no fill colour': '63ab6447114a186d',
    'grid draft columns coarse': 'b5bea41b6c623f7c',
    'grid draft columns lineArt': '8eebb394383fddfc',
    'grid draft columns colour': 'f9feb72dad954b5c',
    'grid draft columns no fill coarse': 'b5bea41b6c623f7c',
    'grid draft columns no fill lineArt': '24f2cfe632f3e865',
    'grid draft columns no fill colour': 'f9feb72dad954b5c',
    'grid draft still coarse': 'b5bea41b6c623f7c',
    'grid draft still lineArt': '1ce30a86f644178d',
    'grid draft still colour': '3c1b3f52c51a30ec',
    'grid draft still no fill coarse': 'b5bea41b6c623f7c',
    'grid draft still no fill lineArt': '276fa43309e48288',
    'grid draft still no fill colour': '3c1b3f52c51a30ec',
    'grid specs': '08750531bb6e2ee4',
    'grid visible penMode single xStrokeWidth 0 yStrokeWidth 0 lineArt': '1d2934c8af707047',
    'grid visible penMode single xStrokeWidth 0 yStrokeWidth 0 color': '12a66f7fe6a76e85',
    'grid visible penMode single xStrokeWidth 0 yStrokeWidth 0.2 lineArt': '1d2934c8af707047',
    'grid visible penMode single xStrokeWidth 0 yStrokeWidth 0.2 color': '12a66f7fe6a76e85',
    'grid visible penMode single xStrokeWidth 0.2 yStrokeWidth 0 lineArt': '1d2934c8af707047',
    'grid visible penMode single xStrokeWidth 0.2 yStrokeWidth 0 color': '12a66f7fe6a76e85',
    'grid visible penMode single xStrokeWidth 0.2 yStrokeWidth 0.2 lineArt': '1d2934c8af707047',
    'grid visible penMode single xStrokeWidth 0.2 yStrokeWidth 0.2 color': '12a66f7fe6a76e85',
    'grid visible penMode multi xStrokeWidth 0 yStrokeWidth 0 lineArt': '960b40ae2e7844f8',
    'grid visible penMode multi xStrokeWidth 0 yStrokeWidth 0 color': 'b74e16082d70038d',
    'grid visible penMode multi xStrokeWidth 0 yStrokeWidth 0.2 lineArt': '395e02c301d35ffc',
    'grid visible penMode multi xStrokeWidth 0 yStrokeWidth 0.2 color': '953abe23a84a14a6',
    'grid visible penMode multi xStrokeWidth 0.2 yStrokeWidth 0 lineArt': 'bab09d56ccc7dd0b',
    'grid visible penMode multi xStrokeWidth 0.2 yStrokeWidth 0 color': '551065ea934754e3',
    'grid visible penMode multi xStrokeWidth 0.2 yStrokeWidth 0.2 lineArt': '9b9f1d38f83905ac',
    'grid visible penMode multi xStrokeWidth 0.2 yStrokeWidth 0.2 color': '199d196dac1f121d',
    'river lineArt default': '7a569d681ae73cb3',
    'river lineArt default 180x267': '72285f3a0524d23f',
    'river lineArt few': 'e648ca91953ea9bb',
    'river lineArt few multi 2,5': '36de6db951e12521',
    'river lineArt few multi 3': 'b9db9b8ea7a84642',
    'river lineArt few multi 1,2,1': '7d36bbc2c9689297',
    'river lineArt generations 2': 'b96aef2144be2b29',
    'river lineArt generations 2 multi 1,2,3,4': 'b8154d74827e3bd2',
    'river lineArt few front upper': '7e78afb2eddde750',
    'river lineArt few ribbons 1': '7b719acd654d14a0',
    'river lineArt few ribbons 3': '079e82ebc4a27c89',
    'river lineArt few ribbons 6': '1d1c70db4fa2d647',
    'river lineArt few seed 0.77': 'ae8c48ed7c9025ec',
    'river lineArt few grow 0': 'bbd9e34358340d8e',
    'river lineArt few grow 1': '0e6dcac2f422cc6e',
    'river lineArt few lean -1': 'c130ab0c6b708092',
    'river lineArt few lean 1': 'd7a5ab45b9e71571',
    'river lineArt few variation 0': '0e853eccab1e2229',
    'river lineArt few variation 2': 'b5822f724f04240d',
    'river lineArt few sides 0': 'f76594180b17cf0c',
    'river lineArt few sides 2': 'b429325c8c81acce',
    'river lineArt few curl 0.2': '37c70422af344e49',
    'river lineArt few curl 1.5': '24ab77196df27ba2',
    'river lineArt few size 30': '0f92d999fe90b720',
    'river lineArt few size 600': '357db3333f377705',
    'river lineArt few width 1': 'ff1a3fe18a3efd9f',
    'river lineArt few width 12': '07ae3e59ddc39312',
    'river lineArt few step 0.1': 'aecbb7f889f882bc',
    'river lineArt few step 10': '6cac7a6fb6b08163',
    'river lineArt few shift 60': 'c2e8d406664e6f8a',
    'river lineArt few wobble 60': '0a8dc2cce90edab5',
    'river lineArt few shift 60 angle -30': '371d1ff1c65bdb8e',
    'river lineArt few shift 60 ease 0.7': '4a461e5ff04ac11a',
    'river lineArt few wobble 60 bends 8': '64adb94d1c98a62a',
    'river lineArt few all offsets': 'f9dfde6a8ed9d3bd',
    'river lineArt few border place': '67b4f817a4e0a154',
    'river lineArt few 267x180 multi 2,5': '1a1d2cfac4fe1991',
    'river colour default': '4c7d7b9754dd445e',
    'river colour few': '895b9721ad4e55d8',
    'river colour few front upper': '1ad92b2355aefdad',
    'river colour few upper case': 'cb57e7114f92ed2e',
    'river colour few strokeWidth 0.05': 'cdc295782f2cdcba',
    'river colour few strokeWidth 1': '8c064a2924ca4a1d',
    'river colour few multi 2,5': '895b9721ad4e55d8',
    'river colour generations 2': '93a9889849279285',
    'river colour few ribbons 1': '011f3bf70f004f28',
    'river colour few ribbons 6': '1fd8bd3b8e9ab6a6',
    'river colour few big frame': '1a02b211d00d5966',
    'river colour few border place': '7df0d98c7ad2bc22',
    'river draft default coarse': 'b5bea41b6c623f7c',
    'river draft default lineArt': '97430a65dbcf4c49',
    'river draft default colour': 'f4fe3eef8fb5a20a',
    'river draft few multi 2,5 coarse': 'b5bea41b6c623f7c',
    'river draft few multi 2,5 lineArt': '3be78c3e9ea26977',
    'river draft few multi 2,5 colour': '59b81db8ab302b4b',
    'river specs': '28f44454747672f5',
    'river visible penMode single lineArt': '4a74c691bd29e225',
    'river visible penMode single color': '7ecc61502175d247',
    'river visible penMode multi lineArt': '0aa5c96489675afa',
    'river visible penMode multi color': '504c702bf8d5c9e8',
    'grid canvas default': '070ee9f7a067cfe5',
    'grid canvas moved': '0d5a4811cc6bf686',
    'grid canvas border place': 'eb874e28f72e5c5f',
    'grid messages default': '4f53cda18c2baa0c',
    'grid messages only columns': '4f53cda18c2baa0c',
    'grid messages widths 0': 'af362d92c9d5bdf3',
}

const KEYS: Record<string, string[]> = {
    grid: [
        'noiseFreq',
        'time',
        'octaves',
        'lacunarity',
        'gain',
        'seed',
        'xShapes',
        'yShapes',
        'xAmp',
        'yAmp',
        'xOffset',
        'yOffset',
        'scale',
        'fill',
        'xStrokeWidth',
        'yStrokeWidth',
        'gridAngle',
        'gridStart',
        'gridEnd',
        'bgAngle',
        'bgStart',
        'bgEnd',
        'rowPen',
        'columnPen',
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
    river: [
        'width',
        'ribbons',
        'seed',
        'size',
        'curl',
        'lean',
        'variation',
        'sides',
        'generations',
        'step',
        'front',
        'grow',
        'shift',
        'shiftAngle',
        'shiftEase',
        'wobble',
        'wobbleBends',
        'background',
        'lineColor',
        'strokeWidth',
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

/** The compiled `prepareDeps` of each tool, sorted. */
const DEPS: Record<string, string[]> = {
    grid: [
        'border',
        'borderInset',
        'fill',
        'gain',
        'lacunarity',
        'noiseFreq',
        'octaves',
        'scale',
        'seed',
        'time',
        'xAmp',
        'xOffset',
        'xShapes',
        'xStrokeWidth',
        'yAmp',
        'yOffset',
        'yShapes',
        'yStrokeWidth',
    ],
    river: [
        'border',
        'borderInset',
        'curl',
        'front',
        'generations',
        'grow',
        'lean',
        'ribbons',
        'seed',
        'shift',
        'shiftAngle',
        'shiftEase',
        'sides',
        'size',
        'step',
        'variation',
        'width',
        'wobble',
        'wobbleBends',
    ],
}

const print = Boolean(process.env.PINNED_PRINT)
const printed: Record<string, string> = {}
const printedKeys: Record<string, string[]> = {}
const printedDeps: Record<string, string[]> = {}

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

const tools: Record<string, Tool<any, any>> = { grid: gridTool, river: ribbonTool }
const SMALL = { w: 100, h: 150 }
const BIG = { w: 180, h: 267 }
const WIDE = { w: 267, h: 180 }
const PLACE = { border: true, borderInset: 5, placeRotation: 30, placeScale: 150, placeX: 10 }

/** Grid draws rows only by default. */
const COLUMNS = { yStrokeWidth: 0.2 }
const ONLY_COLUMNS = { xStrokeWidth: 0, yStrokeWidth: 0.2 }
const NO_WIDTH = { xStrokeWidth: 0, yStrokeWidth: 0 }
/** Rows and columns on their own pens, or on one pen (not pen 1). */
const TWO_PENS = { penMode: 'multi', rowPen: 2, columnPen: 3 }
const EQUAL_PENS = { penMode: 'multi', rowPen: 2, columnPen: 2 }
const STILL = { xAmp: 0, yAmp: 0 }
const FLAT = { ...STILL, ...COLUMNS, xShapes: 10, yShapes: 12 }
const MOVED = { xOffset: 0.2, yOffset: -0.1, scale: 1.3, xAmp: -0.5, yAmp: 0.3 }
const NOISE = { noiseFreq: 1.7, time: 0.3, octaves: 4, lacunarity: 1.6, gain: 0.6, seed: 0.77 }

/** Ribbon with few courses: its `prepare` is slow with the default 60. */
const FEW = { generations: 12 }
const pens = (list: number[]): Values => ({ penMode: 'multi', pens: list })

function valuesOf(id: string, over: Values): Values {
    return { ...defaultParams(tools[id].params), ...over }
}

/** Every combination of the values of each key, as cases named by their values. */
function product(axes: Record<string, ParamValue[]>): Case[] {
    let out: Values[] = [{}]
    for (const [key, values] of Object.entries(axes)) out = out.flatMap((o) => values.map((v) => ({ ...o, [key]: v })))
    return out.map((over) => ({ name: Object.entries(over).flat().join(' '), over }))
}

/** Each case with Fill on and off. */
function filledOrNot(cases: Case[]): Case[] {
    return cases.flatMap((c) => [c, { ...c, name: `${c.name} no fill`, over: { ...c.over, fill: false } }])
}

/** Ribbon cases that change one param each, with few courses. */
function few(changes: Record<string, ParamValue[]>): Case[] {
    return Object.entries(changes).flatMap(([key, values]) =>
        values.map((v) => ({ name: `few ${key} ${v}`, over: { ...FEW, [key]: v } }))
    )
}

const LINE_ART: Record<string, Case[]> = {
    grid: filledOrNot([
        { name: 'default', over: {} },
        // rows and columns on one pen: with Fill off they stay separate lines, with Fill on their pieces are joined
        { name: 'columns one pen', over: COLUMNS },
        { name: 'columns multi 2,2', over: { ...COLUMNS, ...EQUAL_PENS } },
        { name: 'columns multi 2,3', over: { ...COLUMNS, ...TWO_PENS } },
        { name: 'columns one pen 180x267', over: COLUMNS, frame: BIG },
        { name: 'columns multi 2,2 180x267', over: { ...COLUMNS, ...EQUAL_PENS }, frame: BIG },
        { name: 'columns multi 2,3 180x267', over: { ...COLUMNS, ...TWO_PENS }, frame: BIG },
        { name: 'only columns', over: ONLY_COLUMNS },
        { name: 'only columns multi 2,3', over: { ...ONLY_COLUMNS, ...TWO_PENS } },
        { name: 'xShapes 1', over: { ...COLUMNS, xShapes: 1 } },
        { name: 'yShapes 1', over: { ...COLUMNS, yShapes: 1 } },
        { name: 'xShapes 1 yShapes 1', over: { ...COLUMNS, xShapes: 1, yShapes: 1 } },
        { name: 'flat 10x12', over: FLAT },
        { name: 'flat 10x12 multi 2,3', over: { ...FLAT, ...TWO_PENS } },
        { name: 'moved', over: { ...MOVED, ...COLUMNS } },
        { name: 'noise changed', over: { ...NOISE, ...COLUMNS } },
        { name: 'widths 0', over: NO_WIDTH },
        { name: 'frame 180x267', over: {}, frame: BIG },
        { name: 'frame 267x180', over: COLUMNS, frame: WIDE },
        { name: 'border place', over: { ...PLACE, ...COLUMNS }, frame: BIG },
    ]),
    river: [
        { name: 'default', over: {} },
        { name: 'default 180x267', over: {}, frame: BIG },
        { name: 'few', over: FEW },
        { name: 'few multi 2,5', over: { ...FEW, ...pens([2, 5]) } },
        { name: 'few multi 3', over: { ...FEW, ...pens([3]) } },
        { name: 'few multi 1,2,1', over: { ...FEW, ...pens([1, 2, 1]) } },
        { name: 'generations 2', over: { generations: 2 } },
        { name: 'generations 2 multi 1,2,3,4', over: { generations: 2, ...pens([1, 2, 3, 4]) } },
        ...few({
            front: ['upper'],
            ribbons: [1, 3, 6],
            seed: [0.77],
            grow: [0, 1],
            lean: [-1, 1],
            variation: [0, 2],
            sides: [0, 2],
            curl: [0.2, 1.5],
            size: [30, 600],
            width: [1, 12],
            step: [0.1, 10],
            shift: [60],
            wobble: [60],
        }),
        // the direction, ease and bends do nothing while Shift and Wobble are 0
        { name: 'few shift 60 angle -30', over: { ...FEW, shift: 60, shiftAngle: -30 } },
        { name: 'few shift 60 ease 0.7', over: { ...FEW, shift: 60, shiftEase: 0.7 } },
        { name: 'few wobble 60 bends 8', over: { ...FEW, wobble: 60, wobbleBends: 8 } },
        {
            name: 'few all offsets',
            over: { ...FEW, shift: 60, shiftAngle: -30, shiftEase: -0.7, wobble: 40, wobbleBends: 8 },
        },
        { name: 'few border place', over: { ...FEW, ...PLACE }, frame: BIG },
        { name: 'few 267x180 multi 2,5', over: { ...FEW, ...pens([2, 5]) }, frame: WIDE },
    ],
}

const COLOUR: Record<string, Case[]> = {
    grid: [
        { name: 'default', over: {} },
        { name: 'no fill', over: { fill: false } },
        { name: 'columns', over: COLUMNS },
        { name: 'columns no fill', over: { ...COLUMNS, fill: false } },
        { name: 'only columns', over: ONLY_COLUMNS },
        { name: 'widths 0', over: NO_WIDTH },
        {
            name: 'upper case',
            over: { gridStart: '#A6FF00', gridEnd: '#00FFE1', bgStart: '#3D0000', bgEnd: '#1B0029' },
        },
        {
            name: 'colours changed',
            over: { gridStart: '#102030', gridEnd: '#a06020', bgStart: '#ffffff', bgEnd: '#d0e0f0' },
        },
        { name: 'angles changed', over: { gridAngle: 30, bgAngle: 0 } },
        { name: 'xShapes 1', over: { ...COLUMNS, xShapes: 1 } },
        { name: 'yShapes 1', over: { ...COLUMNS, yShapes: 1 } },
        { name: 'flat 10x12', over: FLAT },
        { name: 'moved', over: { ...MOVED, ...COLUMNS } },
        { name: 'multi', over: { ...COLUMNS, ...TWO_PENS } },
        { name: 'big frame', over: COLUMNS, frame: BIG },
        { name: 'border place', over: { ...PLACE, ...COLUMNS }, frame: BIG },
    ],
    river: [
        { name: 'default', over: {} },
        { name: 'few', over: FEW },
        { name: 'few front upper', over: { ...FEW, front: 'upper' } },
        { name: 'few upper case', over: { ...FEW, background: '#F7EAB8', lineColor: '#2A2B2C' } },
        { name: 'few strokeWidth 0.05', over: { ...FEW, strokeWidth: 0.05 } },
        { name: 'few strokeWidth 1', over: { ...FEW, strokeWidth: 1 } },
        { name: 'few multi 2,5', over: { ...FEW, ...pens([2, 5]) } },
        { name: 'generations 2', over: { generations: 2 } },
        { name: 'few ribbons 1', over: { ...FEW, ribbons: 1 } },
        { name: 'few ribbons 6', over: { ...FEW, ribbons: 6 } },
        { name: 'few big frame', over: FEW, frame: BIG },
        { name: 'few border place', over: { ...FEW, ...PLACE }, frame: BIG },
    ],
}

const DRAFT: Record<string, Case[]> = {
    grid: filledOrNot([
        { name: 'default', over: {} },
        { name: 'columns', over: COLUMNS },
        // reach 0: a draft with no noise octave
        { name: 'still', over: { ...STILL, ...COLUMNS } },
    ]),
    river: [
        { name: 'default', over: {} },
        { name: 'few multi 2,5', over: { ...FEW, ...pens([2, 5]) } },
    ],
}

/** The values that the `visibleWhen` rules read, in every combination with both pen modes. */
const SHOWN: Record<string, Case[]> = {
    grid: product({ penMode: ['single', 'multi'], xStrokeWidth: [0, 0.2], yStrokeWidth: [0, 0.2] }),
    river: product({ penMode: ['single', 'multi'] }),
}

describe.each(Object.keys(tools))('%s pinned', (id) => {
    const tool = tools[id]

    it.each(LINE_ART[id])('line art: $name', { timeout: 30_000 }, async ({ name, over, frame = SMALL }) => {
        const p = valuesOf(id, over)
        const data = await tool.prepare!(p, { frame })
        check(`${id} lineArt ${name}`, hashOf(tool.lineArt(p, { frame }, data)))
    })

    it.each(COLOUR[id])('colour: $name', { timeout: 30_000 }, async ({ name, over, frame = SMALL }) => {
        const p = valuesOf(id, over)
        const data = await tool.prepare!(p, { frame })
        check(`${id} colour ${name}`, recordColor(tool, p, { frame }, data))
    })

    it.each(DRAFT[id])('draft: $name', { timeout: 30_000 }, async ({ name, over }) => {
        const frame = SMALL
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

    it.each(SHOWN[id].flatMap((c) => (['lineArt', 'color'] as const).map((mode) => ({ ...c, mode }))))(
        'visible: $name $mode',
        ({ name, over, mode }) => {
            const list = visibleParams(tool.params, valuesOf(id, over), mode)
            check(`${id} visible ${name} ${mode}`, sha(JSON.stringify(list)))
        }
    )

    it('fields', () => {
        printedDeps[id] = [...(tool.prepareDeps ?? [])].sort()
        if (!print) expect(printedDeps[id]).toEqual(DEPS[id])
        expect({
            worker: tool.worker,
            prepareUsesFrame: tool.prepareUsesFrame,
            gpuPreview: tool.gpuPreview,
            clipToFrame: tool.clipToFrame,
            canvas: Boolean(tool.canvas),
            messages: Boolean(tool.messages),
        }).toEqual({
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
            canvas: id === 'grid',
            messages: id === 'grid',
        })
    })
})

describe('grid only', () => {
    it.each([
        { name: 'default', over: {} },
        { name: 'moved', over: MOVED },
        { name: 'border place', over: PLACE, frame: BIG },
    ] as Case[])('gestures: $name', ({ name, over, frame = SMALL }) => {
        check(`grid canvas ${name}`, sha(JSON.stringify(gridTool.canvas!(valuesOf('grid', over), frame, undefined))))
    })

    it.each([
        { name: 'default', over: {} },
        { name: 'only columns', over: ONLY_COLUMNS },
        { name: 'widths 0', over: NO_WIDTH },
    ] as Case[])('messages: $name', async ({ name, over }) => {
        const p = valuesOf('grid', over)
        const data = await gridTool.prepare!(p, { frame: SMALL })
        check(`grid messages ${name}`, sha(JSON.stringify(gridTool.messages!(p, data))))
    })
})

it('prints', () => {
    if (!print) return
    console.log(JSON.stringify(printed, null, 4))
    console.log(JSON.stringify(printedKeys, null, 4))
    console.log(JSON.stringify(printedDeps, null, 4))
})

/**
 * Medians of 5 runs at 180x267, after one run that does not count (it fills Grid's noise cache): `prepare` +
 * `lineArt`, and `color` on data prepared once, drawn on a target that only counts calls. Prints, no assertion.
 */
it.skipIf(!process.env.GRID_RIBBON_TIMING)('timing', { timeout: 300_000 }, async () => {
    const frame = BIG
    let calls = 0
    const target = new Proxy({} as VectorTarget, { get: () => () => calls++ })
    const median = async (run: () => unknown) => {
        const times: number[] = []
        for (let i = 0; i < 6; i++) {
            const start = performance.now()
            await run()
            if (i > 0) times.push(performance.now() - start)
        }
        return times.sort((a, b) => a - b)[2].toFixed(2)
    }
    const cases: { id: string; label: string; over: Values }[] = [
        { id: 'grid', label: 'default fill true', over: {} },
        { id: 'grid', label: 'default fill false', over: { fill: false } },
        { id: 'grid', label: 'columns fill true', over: COLUMNS },
        { id: 'grid', label: 'columns fill false', over: { ...COLUMNS, fill: false } },
        { id: 'river', label: 'default', over: {} },
    ]
    for (const { id, label, over } of cases) {
        const tool = tools[id]
        const p = valuesOf(id, over)
        const art = await median(async () => tool.lineArt(p, { frame }, await tool.prepare!(p, { frame })))
        const data = await tool.prepare!(p, { frame })
        const colour = await median(() => tool.color!(target, p, { frame }, data))
        console.log(`GRID_RIBBON_TIMING ${id} ${label} prepare+lineArt: ${art} ms`)
        console.log(`GRID_RIBBON_TIMING ${id} ${label} color: ${colour} ms`)
    }
})

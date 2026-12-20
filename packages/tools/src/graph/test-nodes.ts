import { mapPoints } from '@xpen/vector/geometry'
import type { Tool } from '../define'
import { isDraft } from '../draft'
import { defaultParams } from '../params'
import { compileGraph } from './compile'
import { coreNode } from './core'
import { getNodeType } from './nodes'
import { defineNode, type CompiledTool, type Graph, type NodeLookup } from './types'

const num = (label: string, d = 0) =>
    ({ kind: 'number', label, min: -100, max: 100, step: 1, default: d, hint: label }) as const
const art = [{ key: 'art', label: 'Art', type: 'art' }] as const

/** The `seed` of every `src.prepare` call, in order. */
export const prepared: string[] = []

/** The frame diagonal, `n` times as wide, on pen 2. `prepare` reads `seed` and the frame. */
export const src = defineNode({
    type: 'src',
    name: 'Source',
    category: 'source',
    inputs: [],
    output: 'art',
    params: {
        n: num('N', 1),
        seed: num('Seed'),
        tone: { kind: 'color', label: 'Tone', only: 'color', default: '#000000', hint: 'Tone' },
        alpha: { ...num('Alpha'), tint: ['tone'] },
        multiOnly: {
            kind: 'toggle',
            label: 'Multi',
            default: false,
            hint: 'Multi',
            visibleWhen: (p) => p.penMode === 'multi',
        },
    },
    worker: true,
    gpuPreview: true,
    prepareDeps: ['seed'],
    prepareUsesFrame: true,
    prepare: (p, { frame }) => (prepared.push(String(p.seed)), { seed: p.seed, w: frame.w, draft: isDraft() }),
    lineArt: (p, { frame }) => [{ pen: 2, points: [0, 0, frame.w * p.n, frame.h] }],
    color: (target, p, { frame }) => target.rect(0, 0, frame.w, frame.h, { fill: p.tone }),
    canvas: () => [{ kind: 'scale', label: 'N', key: 'n' }],
    messages: (p) => (p.n === 0 ? ['empty'] : []),
    dynamicOptions: () => ({ n: [{ value: 'a', label: 'A' }] }),
})

/** Like `src`, with an async prepare, no color, `worker: false`, `clipToFrame: false`. */
export const lazy = defineNode({
    type: 'lazy',
    name: 'Lazy',
    category: 'source',
    inputs: [],
    output: 'art',
    params: {},
    worker: false,
    clipToFrame: false,
    prepare: async () => ({ draft: isDraft() }),
    lineArt: () => [],
})

/** Shrinks the frame of its input by `inset` and moves the art back. */
export const inset = defineNode({
    type: 'inset',
    name: 'Inset',
    category: 'modify',
    inputs: art,
    output: 'art',
    params: { inset: num('Inset') },
    fixedInCopies: true,
    inputFrameDeps: ['inset'],
    inputFrame: (p, f) => ({ w: f.w - 2 * p.inset, h: f.h - 2 * p.inset }),
    lineArt: (p, _c, i) => mapPoints(i.art, (x, y) => [x + p.inset, y + p.inset]),
    clipRect: (p, f) => (p.inset > 0 ? { x: p.inset, y: p.inset, w: f.w - 2 * p.inset, h: f.h - 2 * p.inset } : null),
    mapGestures: (_p, _f, gs) => gs.map((g) => ({ ...g, label: g.label + '+' })),
})

export const join = defineNode({
    type: 'join',
    name: 'Join',
    category: 'modify',
    output: 'art',
    params: {},
    inputs: [
        { key: 'back', label: 'Back', type: 'art' },
        { key: 'front', label: 'Front', type: 'art' },
    ],
    lineArt: (_p, _c, i) => [...i.back, ...i.front],
})

export const boom = defineNode({
    type: 'boom',
    name: 'Boom',
    category: 'source',
    inputs: [],
    output: 'art',
    params: { b: num('B') },
    lineArt: () => {
        throw new Error('boom')
    },
})

export const out = defineNode({
    type: 'out',
    name: 'Out',
    category: 'output',
    inputs: art,
    output: null,
    params: {
        penMode: {
            kind: 'select',
            label: 'Mode',
            default: 'single',
            hint: 'Mode',
            options: [
                { value: 'single', label: 'Single' },
                { value: 'multi', label: 'Multi' },
            ],
        },
        pen: { kind: 'pen', label: 'Pen', default: 1, hint: 'Pen' },
    },
    lineArt: (p, _c, i) => (p.penMode === 'single' ? i.art.map((l) => ({ ...l, pen: p.pen })) : i.art),
})

export const testTypes: NodeLookup = (t) => [src, lazy, inset, join, boom, out].find((n) => n.type === t)

/** A graph from `[id, type]` pairs and `[from, to, input]` wires, with default values. */
export function graphOf(nodes: [string, string][], wires: [string, string, string][]): Graph {
    return {
        version: 1,
        nodes: nodes.map(([id, type]) => ({ id, type, x: 0, y: 0, params: defaultParams(testTypes(type)!.params) })),
        wires: wires.map(([from, to, input]) => ({ from, to, input })),
        exposed: [],
    }
}

/**
 * `core` as a compiled chain `core → place → border → plot` (only the `mods` asked for), with the params in the order
 * the studio tools have them: the tool's, the position's, then the pen and border params.
 */
export function chainTool(
    core: Tool<any, any>,
    mods: readonly ('place' | 'border')[] = ['place', 'border']
): CompiledTool {
    const types = { core: core.id, place: 'position', plot: 'plot', border: 'border' }
    const has = (id: keyof typeof types) => id === 'core' || id === 'plot' || mods.includes(id)
    const nodes = (['core', 'place', 'plot', 'border'] as const).filter(has).map((id) => ({ id, type: types[id] }))
    const wired = (['core', 'place', 'border', 'plot'] as const).filter(has)
    const node = coreNode(core)
    return compileGraph(
        { nodes, wires: wired.slice(1).map((to, i) => ({ from: wired[i], to, input: 'art' })) },
        (t) => (t === core.id ? node : getNodeType(t)),
        { id: core.id, name: core.name }
    )
}

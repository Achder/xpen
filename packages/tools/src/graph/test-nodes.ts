import { mapPoints } from '@xpen/vector/geometry'
import type { VectorTarget } from '@xpen/vector/types'
import { expect } from 'vitest'
import type { Tool } from '../define'
import { draftPrepare, isDraft } from '../draft'
import { octavesNode, rowNoiseNode } from '../nodes/patterns'
import { defaultParams } from '../params'
import { compileGraph } from './compile'
import { sheetSize, ZERO_FIELD, type Field, type Points } from './field'
import { getNodeType } from './nodes'
import { defineNode, type CompiledTool, type Graph, type NodeLookup, type NodeType } from './types'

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

const shapes = [{ key: 'shapes', label: 'Shapes', type: 'shapes' }] as const

/** The number of `dots.lineArt` calls. */
export const dotsCalls = { n: 0 }

/** `n` shapes, a dot each; colour: a square for each shape, in `tone`. */
export const dots = defineNode({
    type: 'dots',
    name: 'Dots',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: {
        n: num('N', 3),
        tone: { kind: 'color', label: 'Tone', only: 'color', default: '#000000', hint: 'Tone' },
    },
    lineArt: (p) => {
        dotsCalls.n++
        const lines = Array.from({ length: p.n }, (_, i) => ({ part: i, points: [i, 0] }))
        return { count: p.n, lines, hides: true }
    },
    paints: (p) => ({
        strokeUnit: 1,
        shapes: Array.from({ length: p.n }, (_, i) => ({
            t: i,
            paint: (target: VectorTarget) => target.rect(i, 0, 1, 1, { fill: p.tone }),
        })),
    }),
})

/** Heavy: `prepare` counts the shapes of its input. With data, the line art is one more shape than it saw. */
export const hide = defineNode({
    type: 'hide',
    name: 'Hide',
    category: 'modify',
    inputs: shapes,
    output: 'shapes',
    params: {},
    worker: true,
    prepareUsesFrame: true,
    prepare: (_p, { frame }, inputs) => ({ seen: inputs.shapes.count, w: frame.w }),
    lineArt: (_p, _c, inputs, data) =>
        data
            ? { count: data.seen + 1, lines: [{ part: 0, points: [data.w, data.seen] }], hides: false }
            : inputs.shapes,
})

/** `hide` with an async `prepare`. */
export const slow = defineNode({
    ...hide,
    type: 'slow',
    name: 'Slow',
    output: 'shapes',
    prepare: async (_p, { frame }, inputs) => ({ seen: inputs.shapes.count, w: frame.w }),
})

/** Shapes as art: each line on pen 1; colour: each shape painted red with the opacity `t`. */
export const ink = defineNode({
    type: 'ink',
    name: 'Ink',
    category: 'modify',
    inputs: shapes,
    output: 'art',
    params: {},
    lineArt: (_p, _c, inputs) => inputs.shapes.lines.map((l) => ({ pen: 1, points: l.points })),
    color: (target, _p, _c, inputs) => {
        const stroke = { stroke: '#000000', strokeOpacity: 1, strokeWidth: inputs.shapes.strokeUnit }
        for (const s of inputs.shapes.shapes) s.paint(target, { fill: '#ff0000', fillOpacity: s.t }, stroke)
    },
})

/** The last argument of `prepare` for a node that a test calls without a graph: no cache keys, no work limits. */
export const noRun = { keyOf: () => '', spend: () => {}, spendHiding: () => {} }

/**
 * Checks that a draft refuses the patterns that the full result refuses, and no other. `run` prepares about 800,000
 * points with the pattern; with `small` it moves them so little that a draft leaves out every octave.
 */
export function expectRefusedTogether(run: (pattern: Field, small: boolean) => unknown) {
    const ctx = { frame: { w: 1, h: 1 } }
    const octaves = (field: Field, count: number, gain: number) =>
        octavesNode.lineArt({ octaves: count, lacunarity: 2, gain }, ctx, { field }, undefined)
    const rowNoise = rowNoiseNode.lineArt({ noiseScale: 3, noiseMorph: 0.08, seed: 0.4 }, ctx, {}, undefined)
    // the cost only: the values are not calculated
    const free = (field: Field): Field => ({ ...field, sample: ZERO_FIELD.sample })
    const twice = (count: number, gain: number) => free(octaves(octaves(rowNoise, count, gain), count, gain))
    for (const mode of [draftPrepare, (fn: () => unknown) => fn()]) {
        expect(() => mode(() => run(twice(8, 1), false))).toThrow('too much calculation')
        expect(() => mode(() => run(twice(16, 0.5), true))).toThrow('too much calculation')
        expect(() => mode(() => run(free(octaves(rowNoise, 16, 0.5)), true))).not.toThrow()
    }
}

const pointsIn = { key: 'points', label: 'Points', type: 'points' } as const

/** The value `level` at every place. */
export const flatField = defineNode({
    type: 'flat-field',
    name: 'Flat Field',
    category: 'pattern',
    inputs: [],
    output: 'field',
    params: { level: num('Level', 1) },
    lineArt: (p) => ({ cost: () => 1, sample: (at, _ctx, out) => void out.fill(p.level, 0, at.x.length) }),
})

/** x and y of every point, row by row. */
export function allPoints(points: Points): Float64Array {
    const width = 2 * points.columns
    const out = new Float64Array(points.rows * width)
    for (let y = 0; y < points.rows; y++) points.readRow(y, out.subarray(y * width, (y + 1) * width))
    return out
}

/** One row of `columns` points, 10 apart, at y = `top`. */
export const rowPoints = defineNode({
    type: 'row-points',
    name: 'Row Points',
    category: 'points',
    inputs: [],
    output: 'points',
    params: { columns: num('Columns', 2), top: num('Top', 5) },
    lineArt: (p) => {
        const x = Float64Array.from({ length: p.columns }, (_, i) => i / p.columns)
        return {
            rows: 1,
            columns: p.columns,
            readRow: (_y, out) => out.forEach((_, i) => (out[i] = i % 2 === 0 ? 5 * i : p.top)),
            home: { x, y: new Float64Array(x.length), z: new Float64Array(x.length), rows: 1 },
        }
    },
})

/** One line through all points. */
export const pointsLines = defineNode({
    type: 'points-lines',
    name: 'Points Lines',
    category: 'modify',
    inputs: [pointsIn],
    output: 'shapes',
    params: {},
    lineArt: (_p, _c, inputs) => ({
        count: 1,
        lines: [{ part: 0, points: [...allPoints(inputs.points)] }],
        hides: false,
    }),
    paints: (_p, _c, inputs) => ({
        strokeUnit: 1,
        shapes: [{ t: 0, paint: (target) => target.path([allPoints(inputs.points)], false, {}) }],
    }),
})

/** One line through all points, each moved down by the field at its home. */
export const lift = defineNode({
    type: 'lift',
    name: 'Lift',
    category: 'modify',
    inputs: [{ key: 'height', label: 'Height', type: 'field' }, pointsIn],
    output: 'shapes',
    params: {},
    lineArt: (_p, { frame }, { points, height }) => {
        const by = new Float64Array(points.rows * points.columns)
        const at = { ...points.home, ...sheetSize(frame), frame }
        height.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance: 0 }, by)
        const moved = Array.from(allPoints(points), (v, i) => (i % 2 === 0 ? v : v + by[(i - 1) / 2]))
        return { count: 1, lines: [{ part: 0, points: moved }], hides: false }
    },
})

const twoFields = [
    { key: 'a', label: 'A', type: 'field' },
    { key: 'b', label: 'B', type: 'field' },
] as const

/** A field of two fields; only the wiring matters. */
export const both = defineNode({
    type: 'both',
    name: 'Both',
    category: 'pattern',
    inputs: twoFields,
    output: 'field',
    params: {},
    lineArt: (_p, _c, inputs) => inputs.a,
})

/** Heavy: its data is the key of each input. */
export const keyed = defineNode({
    type: 'keyed',
    name: 'Keyed',
    category: 'modify',
    inputs: twoFields,
    output: 'art',
    params: {},
    prepare: (_p, _c, _inputs, { keyOf }) => ({ a: keyOf('a'), b: keyOf('b') }),
    lineArt: () => [],
})

const shapeNodes = [dots, hide, slow, ink]
const typedNodes = [flatField, rowPoints, pointsLines, lift, both, keyed]
export const testTypes: NodeLookup = (t) =>
    [src, lazy, inset, join, boom, out, ...shapeNodes, ...typedNodes].find((n) => n.type === t)

/** A graph from `[id, type]` pairs and `[from, to, input]` wires, with default values. */
export function graphOf(nodes: [string, string][], wires: [string, string, string][]): Graph {
    return {
        version: 1,
        nodes: nodes.map(([id, type]) => ({ id, type, x: 0, y: 0, params: defaultParams(testTypes(type)!.params) })),
        wires: wires.map(([from, to, input]) => ({ from, to, input })),
        exposed: [],
    }
}

/** An existing tool as one source node: it draws what the tool draws, with the same values, frame and data. */
export function coreNode(tool: Tool<any, any>): NodeType<any, any> {
    const { lineArt, color } = tool
    return {
        type: tool.id,
        name: tool.name,
        category: 'source',
        inputs: [],
        output: 'art',
        params: tool.params,
        worker: tool.worker,
        prepareDeps: tool.prepareDeps,
        prepareUsesFrame: tool.prepareUsesFrame,
        clipToFrame: tool.clipToFrame,
        gpuPreview: tool.gpuPreview,
        prepare: tool.prepare,
        canvas: tool.canvas,
        messages: tool.messages,
        dynamicOptions: tool.dynamicOptions,
        lineArt: (p, ctx, _inputs, data) => lineArt(p, ctx, data),
        color: color && ((target, p, ctx, _inputs, data) => color(target, p, ctx, data)),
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

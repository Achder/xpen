import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { citySheet } from '../city/city'
import type { ParamSchema } from '../define'
import { displaceSheet } from '../displace/displace'
import { fabricSheet } from '../fabric/fabric'
import { gridSheet } from '../grid/grid'
import { knotSheet } from '../knot/knot'
import { defaultParams } from '../params'
import { squaddleSheet } from '../squaddle/squaddle'
import { swirlySheet } from '../swirly/swirly'
import { orbSheet } from '../orb/orb'
import { ribbonSheet } from '../ribbon/ribbon'
import { toolFor } from '../registry'
import { getTemplate, splitTemplate } from '../templates'
import { hashOf, recordColor, sharedSpecMismatches } from '../test-variants'
import { textSheet } from '../text/text'
import { twistSheet } from '../twist/twist'
import { wavesSheet } from '../waves/waves'
import { wordySheet } from '../wordy/wordy'
import { compileGraph } from './compile'
import { addSubGraph } from './edit'
import { MAX_NODES, sanitizeGraph, structureKey, structureOf } from './graph'
import { groupPath, nodesIn } from './groups'
import { MAX_SOCKETS } from './limits'
import { getNodeType, nodeTypes } from './nodes'
import { missingNodeTypes, panelSchema } from './panel'
import { coreSplits, expandSplits, expandSubGraphs, gridChain, ringsChain, subGraphs, type SplitStep } from './splits'
import { graphOf, testTypes } from './test-nodes'
import { defineNode, type Graph, type NodeLookup, type SpecOverride, type Template } from './types'
import { toolOf, valuesOf } from './values'

/** Shapes through, with one param: a chain node that owns a key of the old node. */
const shade = defineNode({
    type: 'shade',
    name: 'Shade',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: { shade: { kind: 'number', label: 'Shade', min: 0, max: 10, step: 1, default: 1, hint: 'Shade' } },
    lineArt: (_p, _c, inputs) => inputs.shapes,
})
const types: NodeLookup = (t) => (t === 'shade' ? shade : testTypes(t))
/** The old type `old` becomes `dots` → `hide` → `shade` → `ink`. */
const chain: SplitStep[] = [
    { suffix: '', type: 'dots', input: '' },
    { suffix: 'hide', type: 'hide', input: 'shapes' },
    { suffix: 'shade', type: 'shade', input: 'shapes' },
    { suffix: 'ink', type: 'ink', input: 'shapes' },
]
const table = new Map([['old', chain]])
const expand = (raw: unknown) => expandSplits(raw, table, types)
const clean = (raw: unknown) => sanitizeGraph(expand(raw), types)

/** Stored by an older build: `core` (old) → `n1` → place → border → plot; `core.tone` and `plot.pen` unpinned. */
const stored = () => ({
    version: 1,
    nodes: [
        { id: 'core', type: 'old', x: 0, y: 0, label: 'Rings', params: { n: 5, tone: '#ff0000', shade: 7, gone: 1 } },
        { id: 'place', type: 'inset', x: 220, y: 0, params: { inset: 2 } },
        { id: 'plot', type: 'out', x: 660, y: 0, params: { penMode: 'multi', pen: 3 } },
        { id: 'border', type: 'inset', x: 440, y: 0, params: { inset: 1 } },
        { id: 'n1', type: 'inset', x: 110, y: 200, params: { inset: 4 } } as Record<string, unknown>,
    ],
    wires: [
        { from: 'core', to: 'n1', input: 'art' },
        { from: 'n1', to: 'place', input: 'art' },
        { from: 'place', to: 'border', input: 'art' },
        { from: 'border', to: 'plot', input: 'art' },
    ],
    exposed: ['core.n', 'core.shade', 'place.inset', 'plot.penMode', 'border.inset', 'n1.inset'] as unknown[],
})
const wire = (from: string, to: string, input: string) => ({ from, to, input })
/** `stored()` expanded and sanitized. */
const expanded = {
    version: 1,
    nodes: [
        { id: 'core', type: 'dots', x: 0, y: 0, label: 'Rings', params: { n: 5, tone: '#ff0000' } },
        { id: 'core-hide', type: 'hide', x: 220, y: 0, params: {} },
        { id: 'core-shade', type: 'shade', x: 440, y: 0, params: { shade: 7 } },
        { id: 'core-ink', type: 'ink', x: 660, y: 0, params: {} },
        { id: 'place', type: 'inset', x: 880, y: 0, params: { inset: 2 } },
        { id: 'plot', type: 'out', x: 1320, y: 0, params: { penMode: 'multi', pen: 3 } },
        { id: 'border', type: 'inset', x: 1100, y: 0, params: { inset: 1 } },
        { id: 'n1', type: 'inset', x: 770, y: 200, params: { inset: 4 } },
    ],
    wires: [
        wire('core', 'core-hide', 'shapes'),
        wire('core-hide', 'core-shade', 'shapes'),
        wire('core-shade', 'core-ink', 'shapes'),
        wire('core-ink', 'n1', 'art'),
        wire('n1', 'place', 'art'),
        wire('place', 'border', 'art'),
        wire('border', 'plot', 'art'),
    ],
    exposed: ['core.n', 'core-shade.shade', 'place.inset', 'plot.penMode', 'border.inset', 'n1.inset'],
}
/** Runs `fn` with `old` in the split table of the build. */
const withSplit = (fn: () => void) => {
    coreSplits.set('old', chain)
    try {
        fn()
    } finally {
        coreSplits.delete('old')
    }
}

describe('expandSplits', () => {
    it('replaces a split node by its chain: ids, order, values, pins, wires, label and positions', () => {
        expect(clean(stored())).toEqual(expanded)
    })
    it('runs at the start of sanitizeGraph with the split table of the build', () => {
        expect(sanitizeGraph(stored(), types)).toBeNull()
        withSplit(() => expect(sanitizeGraph(stored(), types)).toEqual(expanded))
    })
    it('gives two split nodes two chains whose ids do not collide', () => {
        const raw = {
            nodes: [
                { id: 'core', type: 'old', x: 0, y: 0, params: { n: 2 } },
                { id: 'n1', type: 'old', x: 100, y: 300, params: { n: 4 } },
                { id: 'j', type: 'join', x: 220, y: 0, params: {} },
                { id: 'plot', type: 'out', x: 440, y: 0, params: {} },
            ],
            wires: [wire('core', 'j', 'back'), wire('n1', 'j', 'front'), wire('j', 'plot', 'art')],
            exposed: ['core.n', 'n1.n'],
        }
        const g = clean(raw)!
        const ids = ['core', 'core-hide', 'core-shade', 'core-ink', 'n1', 'n1-hide', 'n1-shade', 'n1-ink', 'j', 'plot']
        expect(g.nodes.map((n) => n.id)).toEqual(ids)
        expect(g.nodes.map((n) => n.x)).toEqual([0, 220, 440, 660, 760, 980, 1200, 1420, 1540, 1760])
        expect(g.wires).toContainEqual(wire('core-ink', 'j', 'back'))
        expect(g.wires).toContainEqual(wire('n1-ink', 'j', 'front'))
        expect(g.wires).toContainEqual(wire('n1-shade', 'n1-ink', 'shapes'))
        expect(g.wires).toHaveLength(9)
        expect(g.exposed).toEqual(['core.n', 'n1.n'])
        expect(g.nodes[4].params.n).toBe(4)
    })
    it('returns input that is not a stored graph as it is', () => {
        for (const raw of [null, 5, 'x', [stored()], { nodes: 3 }, { nodes: { 0: stored().nodes[0] } }]) {
            expect(expand(raw)).toBe(raw)
        }
    })
    it('returns a graph with no split type as the same object', () => {
        const g = graphOf([['o', 'out']], [])
        expect(expand(g)).toBe(g)
        for (const type of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
            const raw = { ...stored(), nodes: stored().nodes.map((n, i) => (i === 0 ? { ...n, type } : n)) }
            expect(expand(raw)).toBe(raw)
        }
    })
    it('reads own properties only', () => {
        const inherited = { ...stored(), nodes: [Object.create(stored().nodes[0]), ...stored().nodes.slice(1)] }
        expect(expand(inherited)).toBe(inherited)
        const raw = stored()
        raw.nodes[0].params = Object.create({ n: 9 })
        expect(clean(raw)!.nodes[0].params.n).toBe(3)
    })
    it('skips a node that is not a record, and the graph stays invalid', () => {
        const raw = { ...stored(), nodes: [...stored().nodes, null] }
        expect(() => expand(raw)).not.toThrow()
        expect(clean(raw)).toBeNull()
    })
    it('takes no values from params that are an array', () => {
        const raw = stored()
        raw.nodes[0].params = [5, 7] as never
        const g = clean(raw)!
        expect(g.nodes[0].params).toEqual({ n: 3, tone: '#000000' })
        expect(g.nodes[2].params).toEqual({ shade: 1 })
    })
    it('ignores a __proto__ key in params', () => {
        const raw = stored()
        raw.nodes[0].params = JSON.parse('{"__proto__": {"shade": 9}, "n": 6}')
        const g = clean(raw)!
        expect(g.nodes[0].params).toEqual({ n: 6, tone: '#000000' })
        expect(g.nodes[2].params).toEqual({ shade: 1 })
        expect(({} as Record<string, unknown>).shade).toBeUndefined()
    })
    it('makes a graph invalid, without throwing, when a new id is too long', () => {
        const raw = stored()
        raw.nodes[0].id = 'a'.repeat(32)
        expect(() => expand(raw)).not.toThrow()
        expect(clean(raw)).toBeNull()
    })
    it('makes a graph invalid when a new id is taken', () => {
        const raw = stored()
        raw.nodes[4].id = 'core-hide'
        expect(clean(raw)).toBeNull()
    })
    it('leaves a graph of more than MAX_NODES nodes invalid, also when the chains make it too big', () => {
        const extra = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, type: 'src', params: {} }))
        const big = { ...stored(), nodes: [...stored().nodes, ...extra(295)] }
        expect(expand(big)).toBe(big)
        expect(clean(big)).toBeNull()
        const full = { ...stored(), nodes: [...stored().nodes, ...extra(MAX_NODES - 5)] }
        expect(clean(full)).toBeNull()
        expect(clean({ ...full, nodes: full.nodes.slice(0, MAX_NODES - 3) })).not.toBeNull()
    })
    it('gives a stored value of a key that two chain nodes have to the first of them only', () => {
        const twice: SplitStep[] = [
            { suffix: '', type: 'dots', input: '' },
            { suffix: 's1', type: 'shade', input: 'shapes' },
            { suffix: 's2', type: 'shade', input: 'shapes' },
            { suffix: 'ink', type: 'ink', input: 'shapes' },
        ]
        const raw = { ...stored(), exposed: ['core.shade'] }
        const g = sanitizeGraph(expandSplits(raw, new Map([['old', twice]]), types), types)!
        expect(g.nodes.slice(0, 4).map((n) => [n.id, n.params])).toEqual([
            ['core', { n: 5, tone: '#ff0000' }],
            ['core-s1', { shade: 7 }],
            ['core-s2', { shade: 1 }],
            ['core-ink', {}],
        ])
        expect(g.exposed).toEqual(['core-s1.shade'])
    })
    it('maps a pin of a key that no chain node has to nothing', () => {
        const raw = stored()
        raw.exposed.push('core.gone', 7, '.n', 'core')
        expect(clean(raw)!.exposed).toEqual(expanded.exposed)
    })
})

describe('ringsChain', () => {
    it('is the source, hidden lines, spread pens, ramp colours and background, each wired to the one before', () => {
        const steps = ringsChain('swirly-src')
        expect(steps.map((s) => s.suffix)).toEqual(['', 'hidden', 'pens', 'colours', 'bg'])
        expect(steps.map((s) => s.type)).toEqual([
            'swirly-src',
            'hidden-lines',
            'spread-pens',
            'ramp-colours',
            'background',
        ])
        for (const step of steps.slice(1)) {
            expect(getNodeType(step.type)!.inputs.map((i) => i.key)).toContain(step.input)
        }
    })
})

describe('sharedSpecMismatches', () => {
    const own = shade.params.shade
    const visible = { visibleWhen: () => true }
    it('checks the keys the source lacks; a default, reset, hint or a visibleWhen of the sheet only may differ', () => {
        const sheet = { n: { ...own, label: 'Source' }, shade: { ...own, default: 3, hint: 'Other', ...visible } }
        expect(sharedSpecMismatches(sheet as ParamSchema, chain, types)).toEqual({ checked: 1, mismatches: [] })
    })

    it('names a field that differs and a key that no chain node has', () => {
        const sheet = { shade: { ...own, label: 'Other' }, gone: own }
        expect(sharedSpecMismatches(sheet as ParamSchema, chain, types)).toEqual({
            checked: 1,
            mismatches: ['shade.label', 'gone'],
        })
    })
})

describe('missingNodeTypes', () => {
    it('does not list a split type', () => {
        const raw = {
            nodes: [
                { id: 'core', type: 'old' },
                { id: 'n1', type: 'future' },
            ],
        }
        expect(missingNodeTypes(raw)).toEqual(['old', 'future'])
        withSplit(() => expect(missingNodeTypes(raw)).toEqual(['future']))
    })
})

describe('splitTemplate', () => {
    /** A one-node core, registered only for these tests. */
    const source = defineNode({
        type: 'test-core',
        name: 'Test Core',
        category: 'source',
        inputs: [],
        output: 'art',
        params: {
            title: { kind: 'text', label: 'Title', default: 'Title', maxLength: 20, hint: 'Title' },
            width: { kind: 'number', label: 'Width', min: 0, max: 5, step: 1, default: 1, reset: 1, hint: 'Width' },
            skew: { kind: 'number', label: 'Skew', min: -9, max: 9, step: 1, default: 0, reset: 0, hint: 'Skew' },
            background: { kind: 'color', label: 'Background', only: 'color', default: '#f4efe4', hint: 'Paper' },
        },
        lineArt: () => [],
        color: () => {},
    })
    beforeAll(() => void nodeTypes.set(source.type, source))
    afterAll(() => void nodeTypes.delete(source.type))
    const own = source.params as ParamSchema
    const background = getNodeType('plain-background')!.params as ParamSchema
    const testChain: SplitStep[] = [
        { suffix: '', type: source.type, input: '' },
        { suffix: 'bg', type: 'plain-background', input: 'art' },
    ]
    /** The source's own order is title, width, skew, background. Plain Background has it too: the source, first, owns it. */
    const sheet: ParamSchema = {
        background: { ...own.background, default: '#123456', hint: 'Sheet end' } as ParamSchema[string],
        width: { ...own.width, default: 2, reset: 3, hint: 'Sheet width' } as ParamSchema[string],
        skew: own.skew,
    }
    const t = () => splitTemplate('t', 'T', testChain, sheet)
    /** Compiled as the registry compiles a built-in template. */
    const compiled = (template: Template) => {
        const specs: Record<string, SpecOverride> = {}
        for (const n of template.graph.nodes) {
            for (const [key, value] of Object.entries(n.params)) {
                const ref = `${n.id}.${key}`
                specs[ref] = { default: value, ...(template.specs?.[ref] ?? {}) }
            }
        }
        return compileGraph(structureOf(template.graph), getNodeType, { specs, order: template.order })
    }
    const keysOf = (id: string, type: string) => Object.keys(getNodeType(type)!.params).map((k) => `${id}.${k}`)

    it('is the chain then place, border and plot, with the values of the sheet on the nodes that own its keys', () => {
        const { graph } = t()
        expect(graph.nodes.map((n) => [n.id, n.type, n.x, n.y])).toEqual([
            ['core', source.type, 0, 0],
            ['core-bg', 'plain-background', 220, 0],
            ['place', 'position', 440, 0],
            ['plot', 'plot', 880, 0],
            ['border', 'border', 660, 0],
        ])
        expect(graph.wires).toEqual([
            wire('core', 'core-bg', 'art'),
            wire('core-bg', 'place', 'art'),
            wire('place', 'border', 'art'),
            wire('border', 'plot', 'art'),
        ])
        expect(graph.nodes[0].params).toEqual({ ...defaultParams(own), background: '#123456', width: 2 })
        expect(graph.nodes[1].params.background).toBe((background.background as { default: string }).default)
        expect(sanitizeGraph(graph)).toEqual(graph)
    })
    it('exposes the sheet keys of the chain and every param of the other nodes', () => {
        expect(t().graph.exposed).toEqual([
            'core.width',
            'core.skew',
            'core.background',
            ...keysOf('place', 'position'),
            ...keysOf('plot', 'plot'),
            ...keysOf('border', 'border'),
        ])
    })
    it('orders the params as the sheet and takes its resets and hints, not its defaults', () => {
        expect(t().order).toEqual(['core.background', 'core.width', 'core.skew'])
        const skew = own.skew as { reset?: number; hint?: string }
        expect(t().specs).toStrictEqual({
            'core.background': { hint: 'Sheet end' },
            'core.width': { reset: 3, hint: 'Sheet width' },
            'core.skew': { reset: skew.reset, hint: skew.hint },
        })
    })
    it('compiles to a tool with the sheet keys first, in sheet order, with their defaults, resets and hints', () => {
        const tool = compiled(t())
        expect(Object.keys(tool.params).slice(0, 3)).toEqual(['background', 'width', 'skew'])
        expect(tool.params.background).toMatchObject({ default: '#123456', hint: 'Sheet end' })
        expect(tool.params.width).toMatchObject({ default: 2, reset: 3, hint: 'Sheet width' })
        expect(tool.params.skew).toEqual(own.skew)
        expect(tool.params['core-bg.background']).toMatchObject({
            default: (background.background as { default: string }).default,
        })
    })
    it('throws when a sheet key has no node in the chain', () => {
        expect(() => splitTemplate('t', 'T', testChain, { ...sheet, nope: own.width })).toThrow(/nope/)
    })
    it('is what the old template graph of the core type expands to', () => {
        const old = splitTemplate('t', 'T', [{ suffix: '', type: source.type, input: '' }], source.params).graph
        const got = sanitizeGraph(expandSplits(old, new Map([[source.type, testChain]])))!
        const want = splitTemplate('t', 'T', testChain, own).graph
        expect(structureKey(structureOf(got))).toBe(structureKey(structureOf(want)))
        expect(got.wires).toEqual(want.wires)
        expect(got.exposed).toEqual(want.exposed)
        expect(got.nodes.map((n) => [n.x, n.y])).toEqual(want.nodes.map((n) => [n.x, n.y]))
        expect(got.nodes[0].params).toEqual(want.nodes[0].params)
    })
})

describe('a graph of a built-in tool as the plan-2 build stored it', () => {
    /** The tool, the sheet of its old core node, and the keys the split chain added that the old node did not have. */
    const cases = [
        ['swirly', swirlySheet, ['fillAlphaScale', 'strokeAlphaScale']],
        ['squaddle', squaddleSheet, ['fillAlphaScale', 'strokeAlphaScale']],
        ['wordy', wordySheet, []],
        ['waves', wavesSheet, []],
        ['displace', displaceSheet, []],
        ['twist', twistSheet, []],
        ['orb', orbSheet, []],
        ['knot', knotSheet, []],
        ['fabric', fabricSheet, []],
        ['grid', gridSheet, []],
        ['river', ribbonSheet, []],
        ['text', textSheet, []],
        ['city', citySheet, []],
    ] as const
    /** The tools whose old graph has no Position. */
    const unplaced = new Set(['text', 'city'])
    /**
     * The old graph of a built-in tool (core, Position, Border, Plot): `core` with the values of `core`, pinning what
     * the template pins.
     */
    function oldGraph(id: string, core: Record<string, unknown>) {
        const defaults = (type: string) => defaultParams(getNodeType(type)!.params)
        const placed = !unplaced.has(id)
        const x = placed ? 440 : 220
        return {
            version: 1,
            nodes: [
                { id: 'core', type: id, x: 0, y: 0, params: core },
                ...(placed ? [{ id: 'place', type: 'position', x: 220, y: 0, params: defaults('position') }] : []),
                { id: 'plot', type: 'plot', x: x + 220, y: 0, params: defaults('plot') },
                { id: 'border', type: 'border', x, y: 0, params: defaults('border') },
            ],
            wires: [
                ...(placed
                    ? [wire('core', 'place', 'art'), wire('place', 'border', 'art')]
                    : [wire('core', 'border', 'art')]),
                wire('border', 'plot', 'art'),
            ],
            // the old core node had every key the chain nodes of the template pin
            exposed: getTemplate(id)!.graph.exposed.map((ref) => {
                const [node, key] = ref.split('.')
                const old = getTemplate(id)!.specs?.[ref]?.key ?? key
                return node === 'core' || node.startsWith('core-') ? `core.${old}` : ref
            }),
        }
    }

    it.each(cases)('loads %s as the graph of its template', (id, sheet, added) => {
        const template = getTemplate(id)!
        const core: Record<string, unknown> = defaultParams(sheet as ParamSchema)
        for (const key of added) delete core[key]
        const old = oldGraph(id, core)
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        expect(g.nodes).toEqual(template.graph.nodes)
        expect(g.wires).toEqual(template.graph.wires)
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed))
        expect(g.groups).toEqual(template.graph.groups)
        expect(toolOf(g).id).toBe(id)
    })

    it('loads a Waves graph with Connect Rows and Fill on, changed values and two pins removed', () => {
        const template = getTemplate('waves')!
        const changed = { connect: true, fill: true, rows: 33, shape: 'saw', strokeEnd: '#123456', bgAngle: 45 }
        const core = { ...defaultParams(wavesSheet), ...changed, pens: [2, 3] }
        const old = oldGraph('waves', core)
        old.exposed = old.exposed.filter((ref) => ref !== 'core.connect' && ref !== 'core.rows')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ fill: true, rows: 33, shape: 'saw' })
        expect(params('core-connect')).toEqual({ connect: true })
        expect(params('core-pens')).toEqual({ pens: [2, 3] })
        expect(params('core-colours').strokeEnd).toBe('#123456')
        expect(params('core-bg').bgAngle).toBe(45)
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core-connect.connect', 'core.rows']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('waves')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, pens: [2, 3] })
    })

    it('loads a Displace graph with Flat Lines off, changed values and two pins removed', () => {
        const template = getTemplate('displace')!
        const changed = { flat: false, rows: 33, style: 'billow', strokeStart: '#123456', background: '#123456' }
        const core = { ...defaultParams(displaceSheet), ...changed, pens: [2, 3] }
        const old = oldGraph('displace', core)
        old.exposed = old.exposed.filter((ref) => ref !== 'core.flat' && ref !== 'core.background')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ flat: false, rows: 33 })
        expect(params('core-hills')).toMatchObject({ style: 'billow' })
        expect(params('core-fill')).toEqual({})
        expect(params('core-join')).toEqual({})
        expect(params('core-pens')).toEqual({ pens: [2, 3] })
        expect(params('core-colours').strokeStart).toBe('#123456')
        expect(params('core-bg')).toEqual({ background: '#123456' })
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.flat', 'core-bg.background']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('displace')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, pens: [2, 3] })
    })

    it('loads a Twist graph with a negative Tilt, multi pens, changed values and two pins removed', () => {
        const template = getTemplate('twist')!
        const changed = { tilt: -0.3, fill: true, count: 33, shape: 'star', fillEnd: '#123456', bgAngle: 45 }
        const core = { ...defaultParams(twistSheet), ...changed, pens: [2, 3] }
        const old = oldGraph('twist', core)
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.tilt' && ref !== 'core.fillStart')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ tilt: -0.3, fill: true, count: 33, shape: 'star' })
        expect(params('core-hidden')).toEqual({})
        expect(params('core-pens')).toEqual({ pens: [2, 3] })
        expect(params('core-colours').fillEnd).toBe('#123456')
        expect(params('core-bg').bgAngle).toBe(45)
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.tilt', 'core-colours.fillStart']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('twist')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, pens: [2, 3], penMode: 'multi' })
    })

    it('loads an Orb graph with mixed depth order, multi pens, changed values and two pins removed', () => {
        const template = getTemplate('orb')!
        const changed = { slices: 160, tilt: 1, dents: 0.06, grain: 12, fill: true, front: '#123456', bgAngle: 45 }
        const core = { ...defaultParams(orbSheet), ...changed, pens: [2, 3] }
        const old = oldGraph('orb', core)
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.tilt' && ref !== 'core.back')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ slices: 160, tilt: 1, dents: 0.06, fill: true })
        expect(params('core-freq')).toEqual({ frequency: 12 })
        expect(g.groups).toEqual(template.graph.groups)
        expect(params('core-hidden')).toEqual({})
        expect(params('core-pens')).toEqual({ pens: [2, 3] })
        expect(params('core-colours').front).toBe('#123456')
        expect(params('core-bg').bgAngle).toBe(45)
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.tilt', 'core-colours.back']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('orb')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, pens: [2, 3], penMode: 'multi' })
    })

    it('a stored orb-slices graph loads as the graph of the template', () => {
        const template = getTemplate('orb')!.graph
        const changed = { slices: 40, tilt: 60, dents: 0.05, fill: true, seed: 0.21, twist: 90 }
        const { seed, ...ball } = changed
        const values: Record<string, Record<string, unknown>> = { core: ball, 'core-bumps': { seed } }
        const moved = ['core-bumps', 'core-freq']
        const unpinned = ['core.slices', 'core-bumps.seed']
        const pins = template.exposed.filter((ref) => !unpinned.includes(ref))
        const number = { id: 'n1', type: 'number', x: 0, y: 200, params: { value: 20 } }
        const slices = {
            version: 1,
            nodes: [
                ...template.nodes
                    .filter((n) => !moved.includes(n.id))
                    .map(({ group: _, ...n }) => {
                        if (n.id !== 'core') return n
                        const params = { ...defaultParams(orbSheet), ...changed }
                        return { id: 'core', type: 'orb-slices', x: 0, y: 0, params }
                    }),
                number,
            ],
            wires: [...template.wires.filter((w) => !moved.includes(w.from)), wire('n1', 'core', 'grain')],
            exposed: pins.map((ref) => ref.replace('core-freq.frequency', 'core.grain')),
        }
        const one = oldGraph('orb', { ...defaultParams(orbSheet), ...changed })
        const old = {
            ...one,
            nodes: [...one.nodes, number],
            wires: [...one.wires, wire('n1', 'core', 'grain')],
            exposed: one.exposed.filter((ref) => ref !== 'core.slices' && ref !== 'core.seed'),
        }
        const key = (w: { from: string; to: string; input: string }) => `${w.from} ${w.to}.${w.input}`
        for (const stored of [slices, old]) {
            const g = sanitizeGraph(stored, getNodeType, template)!
            expect(g.nodes.slice(0, -1)).toEqual(
                template.nodes.map((n) => {
                    const next = { ...n, params: { ...n.params, ...values[n.id] } }
                    return n.id === 'core-freq' ? { ...next, sockets: ['frequency'] } : next
                })
            )
            const wires = [...template.wires, wire('n1', 'core-freq', 'frequency')]
            expect(g.wires.map(key).sort()).toEqual(wires.map(key).sort())
            expect(new Set(g.exposed)).toEqual(new Set(pins))
            expect(g.groups).toEqual(template.groups)
            // the range of Grain holds for the number too
            expect(toolOf(g).resolve(valuesOf(g)).grain).toBe(12)
        }
        expect(template.groups).toMatchObject([{ id: 'core-group', name: 'Orb Slices', outputs: ['core'] }])
    })

    it('loads a Knot graph with grid lines, multi pens, changed values and two pins removed', () => {
        const template = getTemplate('knot')!
        const changed = { lines: 'grid', gridStep: 3, fill: false, rings: 120, ringPen: 2, lengthPen: 3, fog: 0.8 }
        const core = { ...defaultParams(knotSheet), ...changed, bgStart: '#123456' }
        const old = oldGraph('knot', core)
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.lines' && ref !== 'core.lengthPen')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ lines: 'grid', gridStep: 3, fill: false, rings: 120 })
        expect(params('core-hidden')).toEqual({})
        expect(params('core-pens')).toEqual({ ringPen: 2, lengthPen: 3 })
        expect(params('core-join')).toEqual({})
        expect(params('core-colours')).toMatchObject({ fog: 0.8, bgStart: '#123456' })
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.lines', 'core-pens.lengthPen']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('knot')
        expect(valuesOf(g)).toEqual({
            ...valuesOf(template.graph),
            ...changed,
            bgStart: '#123456',
            penMode: 'multi',
        })
    })

    it('loads a Fabric graph with columns, multi pens, changed values and two pins removed', () => {
        const template = getTemplate('fabric')!
        const changed = { lines: 'columns', fill: false, rows: 60, sheen: 0.2, rowPen: 2, columnPen: 3, mid: '#123456' }
        const core = { ...defaultParams(fabricSheet), ...changed, bgStart: '#654321' }
        const old = oldGraph('fabric', core)
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.lines' && ref !== 'core.columnPen')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ lines: 'columns', fill: false, rows: 60, sheen: 0.2 })
        expect(params('core-hidden')).toEqual({})
        expect(params('core-pens')).toEqual({ rowPen: 2, columnPen: 3 })
        expect(params('core-join')).toEqual({})
        expect(params('core-colours')).toMatchObject({ mid: '#123456' })
        expect(g.groups).toEqual(template.graph.groups)
        expect(params('core-bg')).toMatchObject({ bgStart: '#654321' })
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.lines', 'core-pens.columnPen']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('fabric')
        expect(valuesOf(g)).toEqual({
            ...valuesOf(template.graph),
            ...changed,
            bgStart: '#654321',
            penMode: 'multi',
        })
    })

    it('a stored fabric-sheet graph loads as the graph of the template', () => {
        const template = getTemplate('fabric')!.graph
        const changed = { rows: 33, tilt: -20, sheen: 0.2, folds: 5, seed: 0.21, slide: 0.1, noise: 0.7, warp: 0.9 }
        const { rows, tilt, sheen, folds, seed, slide, noise, warp } = changed
        const values: Record<string, Record<string, unknown>> = {
            core: { rows, tilt, sheen },
            'core-folds': { folds, seed, slide },
            'core-ripples': { noise },
            'core-bend': { warp },
        }
        const moved = Object.keys(values).slice(1)
        const unpinned = ['core.rows', 'core-folds.seed']
        const pins = template.exposed.filter((ref) => !unpinned.includes(ref))
        const number = { id: 'n1', type: 'number', x: 0, y: 200, params: { value: 9 } }
        const sheet = {
            version: 1,
            nodes: [
                ...template.nodes
                    .filter((n) => !moved.includes(n.id))
                    .map(({ group: _, ...n }) => {
                        if (n.id !== 'core') return n
                        const params = { ...defaultParams(fabricSheet), ...changed }
                        return { id: 'core', type: 'fabric-sheet', x: 0, y: 0, params }
                    }),
                number,
            ],
            wires: [...template.wires.filter((w) => !moved.includes(w.from)), wire('n1', 'core', 'foldScale')],
            exposed: pins.map((ref) => ref.replace(/^core-(folds|ripples|bend)\./, 'core.')),
        }
        const one = oldGraph('fabric', { ...defaultParams(fabricSheet), ...changed })
        const old = {
            ...one,
            nodes: [...one.nodes, number],
            wires: [...one.wires, wire('n1', 'core', 'foldScale')],
            exposed: one.exposed.filter((ref) => ref !== 'core.rows' && ref !== 'core.seed'),
        }
        const key = (w: { from: string; to: string; input: string }) => `${w.from} ${w.to}.${w.input}`
        for (const stored of [sheet, old]) {
            const g = sanitizeGraph(stored, getNodeType, template)!
            expect(g.nodes.slice(0, -1)).toEqual(
                template.nodes.map((n) => {
                    const next = { ...n, params: { ...n.params, ...values[n.id] } }
                    return n.id === 'core-folds' ? { ...next, sockets: ['foldScale'] } : next
                })
            )
            const wires = [...template.wires, wire('n1', 'core-folds', 'foldScale')]
            expect(g.wires.map(key).sort()).toEqual(wires.map(key).sort())
            expect(new Set(g.exposed)).toEqual(new Set(pins))
            expect(g.groups).toEqual(template.groups)
            // the range of Fold Size holds for the number too
            expect(toolOf(g).resolve(valuesOf(g)).foldScale).toBe(1.5)
        }
        expect(template.groups).toMatchObject([{ id: 'core-group', name: 'Fabric Sheet', outputs: ['core'] }])
    })

    it('loads a Grid graph with columns, multi pens, changed values and two pins removed', () => {
        const template = getTemplate('grid')!
        const changed = { yStrokeWidth: 0.2, fill: false, xShapes: 60, rowPen: 2, columnPen: 3, gridEnd: '#123456' }
        const core = { ...defaultParams(gridSheet), ...changed, bgStart: '#654321' }
        const old = oldGraph('grid', core)
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.octaves' && ref !== 'core.columnPen')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toEqual({ xStrokeWidth: 0.159, yStrokeWidth: 0.2, fill: false })
        expect(params('core-points')).toEqual({ columns: 60, rows: 371, xOffset: 0, yOffset: 0 })
        expect(params('core-freq')).toEqual({ frequency: 0.78821 })
        expect(params('core-displace')).toEqual({ xAmount: 0.848, yAmount: 0.698 })
        expect(params('core-hidden')).toEqual({})
        expect(params('core-pens')).toEqual({ rowPen: 2, columnPen: 3 })
        expect(params('core-join')).toEqual({})
        expect(params('core-colours')).toMatchObject({ gridEnd: '#123456', bgStart: '#654321' })
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        expect(g.groups).toEqual(template.graph.groups)
        const unpinned = ['core-octaves.octaves', 'core-pens.columnPen']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('grid')
        expect(valuesOf(g)).toEqual({
            ...valuesOf(template.graph),
            ...changed,
            bgStart: '#654321',
            penMode: 'multi',
        })
    })

    it('loads a Ribbon graph with In Front upper, multi pens, a changed line color and two pins removed', () => {
        const template = getTemplate('river')!
        const changed = { front: 'upper', lineColor: '#123456', generations: 33 }
        const core = { ...defaultParams(ribbonSheet), ...changed, pens: [2, 5] }
        const old = oldGraph('river', core)
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.front' && ref !== 'core.strokeWidth')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ front: 'upper', generations: 33 })
        expect(params('core-pens')).toEqual({ pens: [2, 5] })
        expect(params('core-colours')).toMatchObject({ lineColor: '#123456' })
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual(template.graph.nodes.map((n) => [n.id, n.type]))
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.front', 'core-colours.strokeWidth']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('river')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, pens: [2, 5], penMode: 'multi' })
    })

    it('a stored ribbon-bands graph loads as the graph of the template', () => {
        const template = getTemplate('river')!.graph
        const changed = { width: 8, front: 'upper', generations: 33, seed: 0.21, wobble: 40 }
        const { seed, ...lines } = changed
        const values: Record<string, Record<string, unknown>> = { core: lines, 'core-drift': { seed } }
        const unpinned = ['core.size', 'core-drift.seed']
        const pins = template.exposed.filter((ref) => !unpinned.includes(ref))
        const numbers = [
            { id: 'n1', type: 'number', x: 0, y: 200, params: { value: 9 } },
            { id: 'n2', type: 'number', x: 0, y: 300, params: { value: 0.25 } },
        ]
        const numberWires = [wire('n1', 'core', 'variation'), wire('n2', 'core', 'seed')]
        const bands = {
            version: 1,
            nodes: [
                ...template.nodes
                    .filter((n) => n.id !== 'core-drift')
                    .map(({ group: _, ...n }) => {
                        if (n.id !== 'core') return n
                        const params = { ...defaultParams(ribbonSheet), ...changed }
                        return { id: 'core', type: 'ribbon-bands', x: 0, y: 0, params }
                    }),
                ...numbers,
            ],
            wires: [...template.wires.filter((w) => w.from !== 'core-drift'), ...numberWires],
            exposed: pins,
        }
        const one = oldGraph('river', { ...defaultParams(ribbonSheet), ...changed })
        const old = {
            ...one,
            nodes: [...one.nodes, ...numbers],
            wires: [...one.wires, ...numberWires],
            exposed: one.exposed.filter((ref) => ref !== 'core.size' && ref !== 'core.seed'),
        }
        const sockets: Record<string, string[]> = { core: ['variation'], 'core-drift': ['seed'] }
        const key = (w: { from: string; to: string; input: string }) => `${w.from} ${w.to}.${w.input}`
        for (const stored of [bands, old]) {
            const g = sanitizeGraph(stored, getNodeType, template)!
            expect(g.nodes.slice(0, -2)).toEqual(
                template.nodes.map((n) => {
                    const next = { ...n, params: { ...n.params, ...values[n.id] } }
                    return sockets[n.id] ? { ...next, sockets: sockets[n.id] } : next
                })
            )
            const wires = [...template.wires, wire('n1', 'core', 'variation'), wire('n2', 'core-drift', 'seed')]
            expect(g.wires.map(key).sort()).toEqual(wires.map(key).sort())
            expect(new Set(g.exposed)).toEqual(new Set(pins))
            expect(g.groups).toEqual(template.groups)
            // the range of Variation holds for the number too
            expect(toolOf(g).resolve(valuesOf(g))).toMatchObject({ variation: 2, seed: 0.25 })
        }
        expect(template.groups).toMatchObject([{ id: 'core-group', name: 'Ribbon Bands', outputs: ['core'] }])
    })

    it('Review Focus 1: loads a Text graph with cross hatch, a shadow, five pens and two pins removed', () => {
        const template = getTemplate('text')!
        const pens = { headingPen: 2, hatchPen: 3, shadowPen: 4, bodyPen: 5, decorationPen: 6 }
        const colours = { background: '#123456', headingColor: '#654321', strokeWidth: 0.5 }
        const changed = { heading: 'Hi\nyou', shadow: 3, headingStyle: 'cross', hatchSpacing: 1.2, ...pens, ...colours }
        const old = oldGraph('text', { ...defaultParams(textSheet), ...changed })
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.hatchAngle' && ref !== 'core.bodyPen')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject({ heading: 'Hi\nyou', shadow: 3 })
        expect(params('core-hatch')).toEqual({ headingStyle: 'cross', hatchSpacing: 1.2, hatchAngle: 45 })
        expect(params('core-pens')).toEqual(pens)
        expect(params('core-colours')).toMatchObject(colours)
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual([
            ['core', 'text-blocks'],
            ['core-hatch', 'hatch'],
            ['core-pens', 'text-pens'],
            ['core-colours', 'text-colours'],
            ['plot', 'plot'],
            ['border', 'border'],
        ])
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core-hatch.hatchAngle', 'core-pens.bodyPen']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('text')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, penMode: 'multi' })
    })

    it('Review Focus 1: loads a City graph with an address, a rotation, four pens and two pins removed', () => {
        const template = getTemplate('city')!
        const pens = { contourPen: 2, streetPen: 3, streetHatchPen: 4, buildingPen: 5 }
        const colours = { contourColor: '#123456', streetColor: '#654321', strokeWidth: 0.5 }
        const view = { address: 'Main Street 1', rotation: 30, streetClasses: ['path', 'rail'] }
        const changed = { ...view, ...pens, ...colours, background: '#abcdef' }
        const old = oldGraph('city', { ...defaultParams(citySheet), ...changed })
        const plot = old.nodes.find((n) => n.id === 'plot')!
        plot.params = { ...plot.params, penMode: 'multi' }
        old.exposed = old.exposed.filter((ref) => ref !== 'core.zoom' && ref !== 'core.buildingPen')
        const g = sanitizeGraph(old, getNodeType, template.graph)!
        const params = (id: string) => g.nodes.find((n) => n.id === id)!.params
        expect(params('core')).toMatchObject(view)
        expect(params('core-pens')).toEqual(pens)
        expect(params('core-colours')).toMatchObject(colours)
        expect(params('core-bg')).toEqual({ background: '#abcdef' })
        expect(params('plot').penMode).toBe('multi')
        expect(g.nodes.map((n) => [n.id, n.type])).toEqual([
            ['core', 'city-map'],
            ['core-pens', 'city-pens'],
            ['core-colours', 'city-colours'],
            ['core-bg', 'plain-background'],
            ['plot', 'plot'],
            ['border', 'border'],
        ])
        expect(g.wires).toEqual(template.graph.wires)
        const unpinned = ['core.zoom', 'core-pens.buildingPen']
        expect(new Set(g.exposed)).toEqual(new Set(template.graph.exposed.filter((ref) => !unpinned.includes(ref))))
        expect(toolOf(g).id).toBe('city')
        expect(valuesOf(g)).toEqual({ ...valuesOf(template.graph), ...changed, penMode: 'multi' })
    })
})

describe('a graph with the Wave Rows node of an older build', () => {
    it('a stored wave-rows graph loads as the graph of the template', () => {
        const template = getTemplate('waves')!.graph
        const changed = { rows: 33, noiseAmp: 2.5, noiseScale: 7, seed: 0.77 }
        const noise = template.nodes.find((n) => n.id === 'core-noise')!
        const unpinned = ['core.rows', 'core-noise.seed']
        const pins = template.exposed.filter((ref) => !unpinned.includes(ref))
        const number = { id: 'n1', type: 'number', x: 0, y: 200, params: { value: 4 } }
        const old = {
            version: 1,
            nodes: [
                ...template.nodes
                    .filter((n) => n !== noise)
                    .map(({ group: _, ...n }) => {
                        if (n.id !== 'core') return n
                        const params = { ...noise.params, ...n.params, ...changed }
                        return { id: 'core', type: 'wave-rows', x: 0, y: 0, params, sockets: ['noiseScale'] }
                    }),
                number,
            ],
            wires: [...template.wires.filter((w) => w.from !== 'core-noise'), wire('n1', 'core', 'noiseScale')],
            exposed: pins.map((ref) => ref.replace('core-noise.', 'core.')),
        }
        const g = sanitizeGraph(old, getNodeType, template)!
        const { rows, noiseAmp, noiseScale, seed } = changed
        const want = template.nodes.map((n) => {
            if (n.id === 'core') return { ...n, params: { ...n.params, rows, noiseAmp } }
            if (n !== noise) return n
            return { ...n, params: { ...n.params, noiseScale, seed }, sockets: ['noiseScale'] }
        })
        expect(g.nodes.slice(0, -1)).toEqual(want)
        const key = (w: { to: string; input: string }) => `${w.to}.${w.input}`
        const wires = [...template.wires, wire('n1', 'core-noise', 'noiseScale')]
        expect(new Map(g.wires.map((w) => [key(w), w.from]))).toEqual(new Map(wires.map((w) => [key(w), w.from])))
        expect(new Set(g.exposed)).toEqual(new Set(pins))
        const inputs = [{ node: 'core-noise', input: 'noiseScale' }]
        expect(template.groups).toMatchObject([{ id: 'core-group', name: 'Wave Rows', outputs: ['core'] }])
        expect(g.groups).toEqual([{ ...template.groups![0], inputs }])
        const tool = toolOf(g)
        expect(tool.resolve(valuesOf(g)).noiseScale).toBe(4)
    })
})

describe('a graph with the Displaced Rows node of an older build', () => {
    it('a stored displaced-rows graph loads as the graph of the template', () => {
        const template = getTemplate('displace')!.graph
        const changed = { rows: 33, scale: 7.25, style: 'billow', octaves: 3, seed: 0.21, warp: 1.5, softness: 0.4 }
        const { rows, scale, style, octaves, seed, warp, softness } = changed
        const values: Record<string, Record<string, unknown>> = {
            core: { rows, softness },
            'core-hills': { style, octaves, seed },
            'core-warp': { warp },
            'core-freq': { frequency: scale },
        }
        const moved = ['core-hills', 'core-warp', 'core-freq']
        const unpinned = ['core.rows', 'core-hills.seed']
        const pins = template.exposed.filter((ref) => !unpinned.includes(ref))
        const old = {
            version: 1,
            nodes: [
                ...template.nodes
                    .filter((n) => !moved.includes(n.id))
                    .map(({ group: _, ...n }) => {
                        if (n.id !== 'core') return n
                        const params = { ...n.params, ...changed }
                        return { id: 'core', type: 'displaced-rows', x: 0, y: 0, params, sockets: ['scale'] }
                    }),
                { id: 'n1', type: 'number', x: 0, y: 200, params: { value: 45 } },
            ],
            wires: [...template.wires.filter((w) => !moved.includes(w.from)), wire('n1', 'core', 'scale')],
            exposed: pins.map((ref) =>
                ref.replace('core-freq.frequency', 'core.scale').replace(/^core-(hills|warp)\./, 'core.')
            ),
        }
        const g = sanitizeGraph(old, getNodeType, template)!
        const want = template.nodes.map((n) => {
            const next = { ...n, params: { ...n.params, ...values[n.id] } }
            return n.id === 'core-freq' ? { ...next, sockets: ['frequency'] } : next
        })
        expect(g.nodes.slice(0, -1)).toEqual(want)
        const key = (w: { from: string; to: string; input: string }) => `${w.from} ${w.to}.${w.input}`
        const wires = [...template.wires, wire('n1', 'core-freq', 'frequency')]
        expect(g.wires.map(key).sort()).toEqual(wires.map(key).sort())
        expect(new Set(g.exposed)).toEqual(new Set(pins))
        const inputs = [{ node: 'core-freq', input: 'frequency' }]
        expect(template.groups).toMatchObject([{ id: 'core-group', name: 'Displaced Rows', outputs: ['core'] }])
        expect(g.groups).toEqual([{ ...template.groups![0], inputs }])
        // the range of Scale holds for the number too
        expect(toolOf(g).resolve(valuesOf(g)).scale).toBe(30)
    })
})

describe('the node order of a sub graph', () => {
    it.each([
        ['wave-rows', 'Rows', 'Noise'],
        ['displaced-rows', 'Lines', 'Noise'],
        ['fabric-sheet', 'Flow', 'Light'],
        ['orb-slices', 'Sphere', 'Texture'],
    ])('a new %s group shows the section %s before %s', (type, first, second) => {
        const g = addSubGraph(getTemplate('swirly')!.graph, type, { x: 0, y: 300 })
        const sections = Object.values(panelSchema(g, null)).map((spec) => spec.section ?? '')
        const at = (section: string) => sections.findIndex((s) => s.startsWith(`${section} · `))
        expect(at(first)).toBeGreaterThanOrEqual(0)
        expect(at(second)).toBeGreaterThan(at(first))
    })

    it.each(['waves', 'displace', 'fabric'])(
        'a stored %s graph with the pattern nodes first opens as before',
        async (id) => {
            const template = getTemplate(id)!.graph
            const core = template.nodes.find((n) => n.id === 'core')!
            const inner = template.nodes.filter((n) => n.group === 'core-group' && n !== core)
            const rest = template.nodes.filter((n) => n !== core && !inner.includes(n))
            const merge = { id: 'n1', type: 'merge', x: 0, y: 300, params: {} }
            const frame = { w: 100, h: 150 }
            const result = async (g: Graph) => {
                const tool = toolOf(g)
                const values = { ...valuesOf(g), rows: 20, detail: 50 }
                const data = await tool.prepare!(values, { frame })
                return {
                    specs: Object.entries(tool.params as ParamSchema).map(([key, { visibleWhen: _, ...spec }]) => [
                        key,
                        spec,
                    ]),
                    art: hashOf(tool.lineArt(values, { frame }, data)),
                    color: recordColor(tool, values, { frame }, data),
                }
            }
            const old = sanitizeGraph({ ...template, nodes: [...inner, core, ...rest] }, getNodeType, template)!
            expect(toolOf(old)).toBe(toolOf(template))
            expect(valuesOf(old)).toEqual(valuesOf(template))
            expect(Object.entries(panelSchema(old, null))).toEqual(Object.entries(panelSchema(template, null)))
            // also with one more node: the graph is then no built-in tool, but has the sheet of the template
            for (const more of [[], [merge]]) {
                const old = sanitizeGraph(
                    { ...template, nodes: [...inner, core, ...rest, ...more] },
                    getNodeType,
                    template
                )!
                expect(old.nodes[0]).toEqual(inner[0])
                expect(await result(old)).toEqual(await result({ ...template, nodes: [...template.nodes, ...more] }))
            }
        }
    )
})

describe('the values of a node of an old type', () => {
    const load = (type: string, params: unknown, id: string) =>
        sanitizeGraph({
            nodes: [
                { id: 'n1', type, x: 0, y: 0, params },
                { id: 'plot', type: 'plot', x: 0, y: 0, params: {} },
            ],
        })!.nodes.find((n) => n.id === id)!.params.frequency

    it.each([
        ['displaced-rows', 'scale', 0.2, 30, 4],
        ['warped-grid', 'noiseFreq', 0.1, 3, 0.78821],
    ])('%s: %s has the range and the default of the old node', (type, key, min, max, def) => {
        const of = (params: unknown) => load(type, params, 'n1-freq')
        expect([of({ [key]: 0 }), of({ [key]: 45 }), of({ [key]: 1.25 })]).toEqual([min, max, 1.25])
        for (const bad of ['7', NaN, null]) expect(of({ [key]: bad })).toBe(def)
        for (const none of [{}, undefined, [], Object.create({ [key]: 2 })]) expect(of(none)).toBe(def)
    })
})

describe('a graph with the Warped Grid node of an older build', () => {
    const WARPED = Object.keys(subGraphs.get('warped-grid')!.keys)
    const sheet = defaultParams(gridSheet)
    type Stored = Record<string, any>
    /** The Grid template as the builds before the atoms had it; `over`: values of Warped Grid. */
    function warpedGraph(over: Stored = {}): Stored {
        const ids = ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours', 'place', 'border', 'plot']
        const warped = { ...Object.fromEntries(WARPED.map((k) => [k, sheet[k]])), ...over }
        const nodes: Stored[] = [...gridChain.map((s) => s.type), 'position', 'border', 'plot'].map((type, i) => ({
            id: ids[i],
            type,
            x: 220 * i,
            y: 0,
            params: i === 0 ? warped : defaultParams(getNodeType(type)!.params),
        }))
        // Plot comes before Border
        nodes.push(...nodes.splice(6, 1))
        return {
            version: 1,
            nodes,
            wires: ids.slice(1).map((to, i) => wire(ids[i], to, i < 4 ? 'shapes' : 'art')),
            exposed: nodes.flatMap((n) => Object.keys(n.params).map((key) => `${n.id}.${key}`)),
        }
    }
    const template = () => getTemplate('grid')!.graph
    const atomIds = ['core', 'core-noise', 'core-octaves', 'core-freq', 'core-points', 'core-displace', 'core-scale']

    it('a stored warped-grid graph loads as the same graph as the template', () => {
        const g = sanitizeGraph(warpedGraph())!
        expect({ ...g, exposed: new Set(g.exposed) }).toEqual({ ...template(), exposed: new Set(template().exposed) })
        expect(g.groups).toEqual([{ id: 'core-group', name: 'Warped Grid', x: 0, y: 0, inputs: [], outputs: ['core'] }])
        expect(nodesIn(g, 'core-group').sort()).toEqual([...atomIds].sort())
        expect(toolOf(g).id).toBe('grid')
    })

    it('Review Focus 3: loads edited old graphs', async () => {
        const old = warpedGraph({ xShapes: 20, yShapes: 30, yStrokeWidth: 0.2 })
        const second = { ...old.nodes[0].params, seed: 0.77, scale: 0.4, fill: false }
        const node = (id: string, type: string, params = {}) => ({ id, type, x: 0, y: 300, params })
        // Warped Grid also goes straight into n3, and the second one into n2; both are behind the art
        old.nodes.push(node('n1', 'warped-grid', second), node('n2', 'grid-colours'), node('n3', 'grid-colours'))
        old.nodes.push(node('n4', 'merge'), node('n5', 'merge'))
        old.wires = [
            ...old.wires.filter((w: { from: string }) => w.from !== 'core-colours'),
            wire('n1', 'n2', 'shapes'),
            wire('core', 'n3', 'shapes'),
            wire('n2', 'n4', 'back'),
            wire('n3', 'n4', 'front'),
            wire('n4', 'n5', 'back'),
            wire('core-colours', 'n5', 'front'),
            wire('n5', 'place', 'art'),
        ]
        old.exposed = [...old.exposed.filter((e: string) => e !== 'core.octaves'), 'n1.xShapes']
        const g = sanitizeGraph(old, getNodeType, template())!

        expect(g.groups!.map((x) => [x.id, x.name])).toEqual([
            ['core-group', 'Warped Grid'],
            ['n1-group', 'Warped Grid 2'],
        ])
        expect(g.exposed).not.toContain('core-octaves.octaves')
        const sections = new Set(Object.values(panelSchema(g, null)).map((spec) => spec.section))
        expect([...sections].filter((x) => x?.includes('Warped'))).toEqual([
            'Noise · Warped Grid',
            'Grid · Warped Grid',
            'Stroke · Warped Grid',
            'Grid · Warped Grid 2',
        ])
        expect(g.exposed).toContain('n1-points.columns')
        expect(g.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-hidden', 'n3'])
        const tool = toolOf(g)
        const frame = { w: 100, h: 150 }
        const data = await tool.prepare!(valuesOf(g), { frame })
        // Recorded on 7b7b71b from the same stored graph, with these four lines in a test in packages/tools/src:
        // `mise exec -- pnpm --filter @xpen/tools exec vitest run src/record.test.ts --silent=false`
        expect(hashOf(tool.lineArt(valuesOf(g), { frame }, data))).toBe('697320da2316af91')
        expect(recordColor(tool, valuesOf(g), { frame }, data)).toBe('6dbea0ca62f20a44')
    })

    it('takes the place, the name and the group of the old node, and moves no other node', () => {
        const old = warpedGraph()
        old.groups = [{ id: 'g1', name: 'Mine', x: 10, y: 20, inputs: [], outputs: ['core'] }]
        for (const n of old.nodes.slice(0, 2)) n.group = 'g1'
        Object.assign(old.nodes[0], { x: 40, y: 50, label: 'Hills' })
        const g = sanitizeGraph(old)!
        expect(g.groups).toEqual([
            { id: 'g1', name: 'Mine', x: 10, y: 20, inputs: [], outputs: ['core'] },
            { id: 'core-group', name: 'Hills', x: 40, y: 50, parent: 'g1', inputs: [], outputs: ['core'] },
        ])
        expect(groupPath(g, 'core-group').map((x) => x.id)).toEqual(['g1', 'core-group'])
        const at = (id: string) => g.nodes.find((n) => n.id === id)!
        expect(at('core').label).toBeUndefined()
        expect(at('core-hidden').x).toBe(220)
        expect(at('core-hidden').group).toBe('g1')
        expect(at('core-pens').x).toBe(440)
    })

    it('takes an empty label as no label', () => {
        const old = warpedGraph()
        old.nodes[0].label = ''
        old.nodes.push({ ...old.nodes[0], id: 'n1' })
        expect(sanitizeGraph(old)!.groups!.map((x) => x.name)).toEqual(['Warped Grid', 'Warped Grid 2'])
    })

    it('makes a graph invalid when a new id is taken or too long', () => {
        for (const id of ['core-group', 'core-displace']) {
            const old = warpedGraph()
            old.nodes.push({ id, type: 'merge', x: 0, y: 0, params: {} })
            expect(sanitizeGraph(old), id).toBeNull()
        }
        const grouped = warpedGraph()
        grouped.groups = [{ id: 'core-group', name: 'Mine', x: 0, y: 0, inputs: [], outputs: [] }]
        expect(sanitizeGraph(grouped)).toBeNull()
        const long = warpedGraph()
        long.nodes[0].id = 'a'.repeat(32)
        expect(sanitizeGraph(long)).toBeNull()
    })

    it('makes a graph invalid when the atoms make it too big', () => {
        const old = warpedGraph()
        const fill = (count: number) => ({
            ...old,
            nodes: [
                ...old.nodes,
                ...Array.from({ length: count }, (_, i) => ({ id: `m${i}`, type: 'merge', x: 0, y: 0, params: {} })),
            ],
        })
        // 8 nodes, and 6 more from the atoms
        expect(sanitizeGraph(fill(MAX_NODES - 14))!.nodes).toHaveLength(MAX_NODES)
        expect(sanitizeGraph(fill(MAX_NODES - 13))).toBeNull()
    })

    it('reads own properties only, and returns other input as it is', () => {
        const old = warpedGraph()
        old.nodes[0].params = Object.create({ noiseFreq: 2 })
        old.exposed = ['core.constructor', 'core.__proto__', 'core.noiseFreq', 'core.', 7]
        const g = sanitizeGraph(old)!
        expect(g.nodes.find((n) => n.id === 'core-freq')!.params.frequency).toBe(0.78821)
        expect(g.exposed).toEqual(['core-freq.frequency'])
        for (const raw of [null, 5, [old], { nodes: 3 }, template()]) expect(expandSubGraphs(raw)).toBe(raw)
        for (const type of ['__proto__', 'constructor']) {
            const raw = { ...old, nodes: old.nodes.map((n: Stored, i: number) => (i === 0 ? { ...n, type } : n)) }
            expect(expandSubGraphs(raw)).toBe(raw)
        }
    })

    it('moves a number wire, its socket and its place on a border', () => {
        const old = warpedGraph()
        old.groups = [
            { id: 'g1', name: 'Mine', x: 0, y: 0, inputs: [{ node: 'core', input: 'xAmp' }], outputs: ['core'] },
        ]
        Object.assign(old.nodes[0], { group: 'g1', sockets: ['xAmp'] })
        old.nodes.push({ id: 'n1', type: 'number', x: 0, y: 0, params: {} })
        old.wires.push(wire('n1', 'core', 'xAmp'))
        const g = sanitizeGraph(old)!
        expect(g.wires.filter((w) => w.from === 'n1')).toEqual([wire('n1', 'core-displace', 'xAmount')])
        expect(g.nodes.filter((n) => n.sockets).map((n) => [n.id, n.sockets])).toEqual([['core-displace', ['xAmount']]])
        const border = [{ node: 'core-displace', input: 'xAmount' }]
        expect(g.groups!.map((x) => [x.id, x.inputs])).toEqual([
            ['g1', border],
            ['core-group', border],
        ])
        const tool = toolFor(structureOf(g))
        expect(Object.keys(tool.wired)).toEqual([tool.flatKey('core-displace', 'xAmount')])
    })

    it('keeps a shown socket with no wire', () => {
        const old = warpedGraph()
        old.nodes[0].sockets = ['noiseFreq']
        const g = sanitizeGraph(old)!
        expect(g.nodes.filter((n) => n.sockets).map((n) => [n.id, n.sockets])).toEqual([['core-freq', ['frequency']]])
        expect(g.groups![0].inputs).toEqual([{ node: 'core-freq', input: 'frequency' }])
    })

    it('ignores bad sockets and wires of an old node', () => {
        const plain = sanitizeGraph(warpedGraph())!
        const load = (core: Stored) => {
            const old = warpedGraph()
            old.nodes[0] = core
            old.nodes.push({ id: 'n1', type: 'number', x: 0, y: 0, params: {} })
            old.wires.push(wire('n1', 'core', 'constructor'), wire('n1', 'core', '__proto__'), null)
            old.groups = [{ id: 'g1', name: 'Mine', x: 0, y: 0, inputs: [{ node: 'core', input: '__proto__' }, 5] }, 7]
            const g = sanitizeGraph(old)!
            expect(g.wires).toEqual(plain.wires)
            expect(g.groups!.map((x) => x.id)).toEqual(['g1', 'core-group'])
            expect(g.groups![0].inputs).toEqual([])
            const sockets = g.nodes.flatMap((n) => (n.sockets ?? []).map((input) => ({ node: n.id, input })))
            expect(g.groups![1].inputs).toEqual(sockets)
            return sockets
        }
        const core = warpedGraph().nodes[0]
        const good = [{ node: 'core-displace', input: 'xAmount' }]
        expect(load({ ...core, sockets: ['__proto__', 5, 'constructor', 'nope', 'fill', 'xAmp', 'xAmp'] })).toEqual(
            good
        )
        expect(load({ ...core, sockets: [...Array(MAX_SOCKETS).fill('nope'), 'xAmp'] })).toEqual([])
        expect(load({ ...core, sockets: 'xAmp' })).toEqual([])
        expect(load(Object.assign(Object.create({ sockets: ['xAmp'] }), core))).toEqual([])
    })

    it('missingNodeTypes does not list it', () => {
        expect(missingNodeTypes(warpedGraph())).toEqual([])
    })
})

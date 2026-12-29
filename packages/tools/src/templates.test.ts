import { describe, expect, test } from 'vitest'
import type { ParamSchema } from './define'
import { compileGraph } from './graph/compile'
import { sanitizeGraph, structureOf } from './graph/graph'
import { getNodeType, nodeTypes } from './graph/nodes'
import { getTemplate, splitTemplate, templates } from './templates'
import { defineNode, type CompiledTool, type GraphStructure, type Wire } from './graph/types'
import { getTool, gridTool, toolFor } from './registry'
import { hiddenParams } from './test-variants'
import { orbChain, type SplitStep } from './graph/splits'
import { orbSheet } from './orb/orb'
import { defaultParams, visibleParams } from './params'

test('there is one built-in template for each studio tool, in order', () => {
    expect(templates.map((t) => t.id)).toEqual([
        'grid',
        'swirly',
        'squaddle',
        'wordy',
        'text',
        'waves',
        'knot',
        'displace',
        'city',
        'fabric',
        'orb',
        'twist',
        'river',
        'import',
    ])
})

test.each(templates)('$id: the graph is valid and exposes every param', (t) => {
    expect(sanitizeGraph(t.graph)).toEqual(t.graph)
    const tool = getTool(t.id) as CompiledTool
    const ref = (key: string) => `${tool.owners[key].node}.${tool.owners[key].key}`
    const hidden = hiddenParams[t.id] ?? []
    const keys = Object.keys(tool.params)
    expect(keys.filter((k) => !t.graph.exposed.includes(ref(k)))).toEqual(hidden)
    const shown = keys.filter((k) => !hidden.includes(k))
    expect(t.graph.exposed).toHaveLength(shown.length)
    // `exposed` is in node order, the params in tool order
    expect([...t.graph.exposed].sort()).toEqual(shown.map(ref).sort())
})

test('toolFor gives the built-in tool for a built-in structure', () => {
    expect(toolFor(structureOf(getTemplate('grid')!.graph))).toBe(gridTool)
    expect(gridTool.id).toBe('grid')
})

test('toolFor compiles another structure one time', () => {
    const grid = structureOf(getTemplate('grid')!.graph)
    const withMerge = () => ({ nodes: [...grid.nodes, { id: 'merge', type: 'merge' }], wires: [...grid.wires] })
    const tool = toolFor(withMerge())
    expect(toolFor(withMerge())).toBe(tool)
    expect(tool.id.startsWith('graph:')).toBe(true)
})

/** Each param with its spec without functions (`visibleWhen` is a new closure per compile), in param order. */
const specsOf = (tool: CompiledTool) =>
    Object.entries(tool.params as ParamSchema).map(([key, spec]) => [
        key,
        Object.entries(spec).filter(([, v]) => typeof v !== 'function'),
    ])
/** The structure of a template with the node `id` and its wires removed and `wires` added. */
function without(templateId: string, id: string, wires: Wire[] = []): GraphStructure {
    const s = structureOf(getTemplate(templateId)!.graph)
    return {
        nodes: s.nodes.filter((n) => n.id !== id),
        wires: [...s.wires.filter((w) => w.from !== id && w.to !== id), ...wires],
    }
}

describe.each(['swirly', 'squaddle', 'wordy'])('%s edited: the sheet stays', (id) => {
    const builtIn = getTool(id) as CompiledTool

    test('with an added node: the same params, order and specs, and an id of its own', () => {
        const s = structureOf(getTemplate(id)!.graph)
        const tool = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(Object.keys(tool.params)).toEqual(Object.keys(builtIn.params))
        expect(specsOf(tool)).toEqual(specsOf(builtIn))
        expect(tool.id.startsWith('graph:')).toBe(true)
    })

    test('without the Background node: the other params keep the sheet', () => {
        const tool = toolFor(without(id, 'core-bg', [{ from: 'core-colours', to: 'place', input: 'art' }]))
        const bg = ['bgAngle', 'bgStart', 'bgEnd']
        expect(Object.keys(tool.params)).toEqual(Object.keys(builtIn.params).filter((k) => !bg.includes(k)))
        expect(specsOf(tool)).toEqual(specsOf(builtIn).filter(([k]) => !bg.includes(k as string)))
    })

    test('a node of another type with the id of a template node gets no sheet spec', () => {
        const s = without(id, 'core-bg', [{ from: 'core-colours', to: 'place', input: 'art' }])
        const tool = toolFor({ nodes: [...s.nodes, { id: 'core-bg', type: 'grid-colours' }], wires: s.wires })
        const grid = getNodeType('grid-colours')!.params
        expect(tool.owners.bgStart).toEqual({ node: 'core-bg', key: 'bgStart' })
        expect(builtIn.params.bgStart.default).not.toEqual(grid.bgStart.default)
        expect(tool.params.bgStart.default).toEqual(grid.bgStart.default)
    })

    test('without the core node: no sheet', () => {
        const s = without(id, 'core')
        const tool = toolFor(s)
        expect(Object.keys(tool.params)).toEqual(Object.keys(compileGraph(s).params))
        expect(specsOf(tool)).toEqual(specsOf(compileGraph(s)))
    })
})

test('the core types of the built-in templates are all different', () => {
    const cores = templates.map((t) => t.graph.nodes.find((n) => n.id === 'core')!.type)
    expect(new Set(cores).size).toBe(templates.length)
})

describe('a visibleWhen of a sheet', () => {
    const core = getNodeType('import')!.params as ParamSchema
    const chain: SplitStep[] = [
        { suffix: '', type: 'import', input: '' },
        { suffix: 'bg', type: 'background', input: 'art' },
    ]

    test("splitTemplate copies it: the sheet's rule replaces the node's rule", () => {
        const rule = () => true
        const t = splitTemplate('t', 'T', chain, {
            fit: { ...core.fit, visibleWhen: rule } as ParamSchema[string],
            scalePct: { ...core.scalePct, visibleWhen: rule } as ParamSchema[string],
            rotation: core.rotation,
        })
        expect(core.fit.visibleWhen).toBeUndefined()
        expect(core.scalePct.visibleWhen).toBeDefined()
        expect(t.specs!['core.fit'].visibleWhen).toBe(rule)
        expect(t.specs!['core.scalePct'].visibleWhen).toBe(rule)
        expect(t.specs!['core.rotation']).not.toHaveProperty('visibleWhen')
        // the node shows Scale % only with fit "scale"; the sheet's rule shows it always
        const tool = compileGraph(structureOf(t.graph), getNodeType, { specs: t.specs })
        const values = { ...defaultParams(tool.params), fit: 'contain' }
        expect(visibleParams(tool.params, values, 'lineArt')).toContain('scalePct')
    })

    test('a rule on a param that moves into a sub graph must be the one of its new node', () => {
        const ruled = (visibleWhen: ParamSchema[string]['visibleWhen']) =>
            splitTemplate('orb', 'Orb', orbChain, {
                ...orbSheet,
                grain: { ...orbSheet.grain, visibleWhen } as ParamSchema[string],
            })
        expect(() => ruled(() => true)).toThrow(/grain.*usedWhen/)
        expect(() => ruled(undefined)).not.toThrow()
    })

    test.each(['swirly', 'squaddle', 'wordy'])('%s: no spec of the template has one', (id) => {
        const specs = Object.values(getTemplate(id)!.specs!)
        expect(specs.length).toBeGreaterThan(0)
        expect(specs.filter((s) => Object.hasOwn(s, 'visibleWhen'))).toEqual([])
    })

    test('stays in the tool of an edited graph (one added node)', () => {
        const t = getTemplate('swirly')!
        const ref = 'core-bg.bgStart'
        expect(Object.hasOwn(t.specs!, ref)).toBe(true)
        const before = t.specs![ref]
        const rule = () => false
        t.specs![ref] = { ...before, visibleWhen: rule }
        try {
            const s = structureOf(t.graph)
            const tool = toolFor({ nodes: [...s.nodes, { id: 'm-rule', type: 'merge' }], wires: s.wires })
            const flat = tool.flatKey('core-bg', 'bgStart')
            expect(tool.params[flat].visibleWhen).toBe(rule)
            expect(visibleParams(tool.params, defaultParams(tool.params), 'color')).not.toContain(flat)
        } finally {
            t.specs![ref] = before
        }
    })
})

describe('splitTemplate and Position', () => {
    const chain: SplitStep[] = [{ suffix: '', type: 'test-art', input: '' }]
    const node = defineNode({
        type: 'test-art',
        name: 'Test Art',
        category: 'source',
        inputs: [],
        output: 'art',
        params: { size: { kind: 'number', label: 'Size', hint: 'Size.', min: 0, max: 9, step: 1, default: 1 } },
        lineArt: () => [],
    })
    const graph = (options?: { position?: boolean }) => {
        nodeTypes.set(node.type, node)
        try {
            return splitTemplate('t', 'T', chain, node.params, options).graph
        } finally {
            nodeTypes.delete(node.type)
        }
    }
    const wires = (ids: string[]) => ids.slice(1).map((to, i) => ({ from: ids[i], to, input: 'art' }))

    test('position: false gives core, border and plot only', () => {
        const g = graph({ position: false })
        expect(g.nodes.map((n) => [n.id, n.x])).toEqual([
            ['core', 0],
            ['plot', 440],
            ['border', 220],
        ])
        expect(g.wires).toEqual(wires(['core', 'border', 'plot']))
        expect(g.exposed).toContain('core.size')
        expect(g.exposed.filter((ref) => ref.startsWith('place.'))).toEqual([])
    })

    test('without the option the Position node is there', () => {
        const g = graph()
        expect(g.nodes.map((n) => n.id)).toEqual(['core', 'place', 'plot', 'border'])
        expect(g.wires).toEqual(wires(['core', 'place', 'border', 'plot']))
        expect(graph({})).toEqual(g)
    })

    test.each([
        ['swirly', ['core', 'core-hidden', 'core-pens', 'core-colours', 'core-bg']],
        ['knot', ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours']],
    ])('%s keeps its nodes and wires', (id, ids) => {
        const g = getTemplate(id)!.graph
        expect(g.nodes.map((n) => n.id)).toEqual([...ids, 'place', 'plot', 'border'])
        expect(g.wires.map((w) => [w.from, w.to])).toEqual(
            wires([...ids, 'place', 'border', 'plot']).map((w) => [w.from, w.to])
        )
    })
})

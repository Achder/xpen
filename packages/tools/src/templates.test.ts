import { expect, test } from 'vitest'
import { sanitizeGraph, structureOf } from './graph/graph'
import { getTemplate, templates } from './templates'
import type { CompiledTool } from './graph/types'
import { getTool, gridTool, toolFor } from './registry'
import { hiddenParams } from './test-variants'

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

import { getTemplate, withValue } from '@xpen/tools'
import { beforeEach, expect, test, vi } from 'vitest'
import {
    OLD_CITY_CORE,
    OLD_CITY_PINNED,
    OLD_DISPLACE_CORE,
    OLD_DISPLACE_PINNED,
    OLD_FABRIC_CORE,
    OLD_FABRIC_PINNED,
    OLD_GRID_CORE,
    OLD_GRID_PINNED,
    OLD_KNOT_CORE,
    OLD_KNOT_PINNED,
    OLD_SWIRLY_PINNED,
    oldCoreGraph,
    oldUnplacedGraph,
} from './old-graph.fixture'
import {
    allTemplates,
    findTemplate,
    MAX_USER_TEMPLATES,
    resetTemplatesStore,
    templateName,
    useTemplates,
} from './templates'

const KEY = 'xpen-templates'
const grid = getTemplate('grid')!.graph
const importGraph = getTemplate('import')!.graph

beforeEach(async () => {
    resetTemplatesStore()
    // The reset is written to storage a moment later; wait for it so it does not hide stored data.
    await new Promise((resolve) => setTimeout(resolve))
    localStorage.clear()
})

const names = () => useTemplates.getState().templates.map((t) => t.name)
const storedJson = () => JSON.parse(localStorage.getItem(KEY)!).state.stored as unknown[]

test('templateName trims and refuses empty, over-long and taken names', () => {
    expect(templateName('  Soft waves ', [])).toBe('Soft waves')
    expect(templateName('', [])).toBeNull()
    expect(templateName('   ', [])).toBeNull()
    expect(templateName('x'.repeat(41), [])).toBeNull()
    expect(templateName('x'.repeat(40), [])).toBe('x'.repeat(40))
    expect(templateName('mine', ['Mine'])).toBeNull()
})

test('save gives a user id and lists the templates in name order', () => {
    const b = useTemplates.getState().save('b tool', grid)!
    const a = useTemplates.getState().save('A tool', grid)!
    expect(b.id).toMatch(/^user:[0-9a-f-]{36}$/)
    expect(a.id).not.toBe(b.id)
    expect(names()).toEqual(['A tool', 'b tool'])
    expect(findTemplate(a.id)).toEqual(a)
    expect(findTemplate('grid')).toBe(getTemplate('grid'))
    expect(
        allTemplates(useTemplates.getState().templates)
            .map((t) => t.id)
            .slice(-2)
    ).toEqual([a.id, b.id])
})

test('save refuses a built-in name, a taken name and the template over the limit', () => {
    const { save } = useTemplates.getState()
    expect(save('grid', grid)).toBeNull()
    expect(save('Mine', grid)).not.toBeNull()
    expect(save('MINE', grid)).toBeNull()
    expect(save('', grid)).toBeNull()
    for (let i = 1; i < MAX_USER_TEMPLATES; i++) expect(save(`t${i}`, grid)).not.toBeNull()
    expect(useTemplates.getState().templates).toHaveLength(MAX_USER_TEMPLATES)
    expect(save('one more', grid)).toBeNull()
    expect(useTemplates.getState().templates).toHaveLength(MAX_USER_TEMPLATES)
})

test('a saved graph holds no file', async () => {
    const graph = withValue(importGraph, 'file', { name: 'secret.svg', text: '<svg>secret</svg>' })
    const t = useTemplates.getState().save('With file', graph)!
    expect(JSON.stringify(t)).not.toContain('secret')
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('With file'))
    expect(localStorage.getItem(KEY)).not.toContain('secret')
})

test('rehydrate lists valid entries and keeps the entries it cannot read in storage', async () => {
    const valid = { id: 'user:00000000-0000-4000-8000-000000000001', name: 'Kept', graph: grid, savedAt: 'x' }
    const future = {
        id: 'user:00000000-0000-4000-8000-000000000002',
        name: 'Future',
        graph: { ...grid, nodes: grid.nodes.map((n) => (n.id === 'core' ? { ...n, type: 'future' } : n)) },
        savedAt: 'x',
    }
    const bad = [{ id: '__proto__', name: 'P', graph: grid }, { id: 'user:x', name: 'X', graph: grid }, 'junk']
    localStorage.setItem(KEY, JSON.stringify({ state: { stored: [valid, future, ...bad] }, version: 1 }))
    await useTemplates.persist.rehydrate()
    expect(useTemplates.getState().templates).toEqual([valid])
    useTemplates.getState().save('New', grid)
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('New'))
    expect(storedJson()).toContainEqual(future)
    expect(names()).toEqual(['Kept', 'New'])
})

test('a stored list that is not an array is an empty list; at most the limit is read', async () => {
    localStorage.setItem(KEY, JSON.stringify({ state: { stored: { 0: 'x' } }, version: 1 }))
    await useTemplates.persist.rehydrate()
    expect(useTemplates.getState().stored).toEqual([])
    expect(useTemplates.getState().templates).toEqual([])

    const many = Array.from({ length: MAX_USER_TEMPLATES + 5 }, (_, i) => ({
        id: `user:00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        name: `t${i}`,
        graph: grid,
        savedAt: 'x',
    }))
    localStorage.setItem(KEY, JSON.stringify({ state: { stored: many }, version: 1 }))
    await useTemplates.persist.rehydrate()
    expect(useTemplates.getState().stored).toHaveLength(MAX_USER_TEMPLATES)
    expect(useTemplates.getState().templates).toHaveLength(MAX_USER_TEMPLATES)
})

test('remove deletes the entry', async () => {
    const a = useTemplates.getState().save('A', grid)!
    useTemplates.getState().save('B', grid)
    useTemplates.getState().remove(a.id)
    expect(names()).toEqual(['B'])
    expect(findTemplate(a.id)).toBeUndefined()
    await vi.waitFor(() => expect(storedJson()).toHaveLength(1))
})

test('a stored user template with an old Swirly core and a Merge node loads; the Merge wires come from the last core node', async () => {
    const old = oldCoreGraph('swirly', { stride: 0.8 }, OLD_SWIRLY_PINNED)
    const graph = {
        ...old,
        nodes: [...old.nodes, { id: 'n1', type: 'merge', x: 100, y: 100, params: {} }],
        wires: [
            { from: 'core', to: 'n1', input: 'back' },
            { from: 'core', to: 'n1', input: 'front' },
            { from: 'n1', to: 'place', input: 'art' },
            ...old.wires.slice(1),
        ],
    }
    const entry = { id: 'user:00000000-0000-4000-8000-000000000001', name: 'Mine', graph, savedAt: 'x' }
    localStorage.setItem(KEY, JSON.stringify({ state: { stored: [entry] }, version: 1 }))
    await useTemplates.persist.rehydrate()
    const [t] = useTemplates.getState().templates
    expect(t.graph.nodes).toHaveLength(9)
    const merge = t.graph.wires.filter((w) => w.to === 'n1')
    expect(merge.map((w) => [w.from, w.input]).sort()).toEqual([
        ['core-bg', 'back'],
        ['core-bg', 'front'],
    ])
    expect(t.graph.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-hidden'])
})

test('a stored user template with an old Displace core and a Merge node loads; the Merge wires come from core-bg', async () => {
    const old = oldCoreGraph('displace', { ...OLD_DISPLACE_CORE, flat: false }, OLD_DISPLACE_PINNED)
    const graph = {
        ...old,
        nodes: [...old.nodes, { id: 'n1', type: 'merge', x: 100, y: 100, params: {} }],
        wires: [
            { from: 'core', to: 'n1', input: 'back' },
            { from: 'core', to: 'n1', input: 'front' },
            { from: 'n1', to: 'place', input: 'art' },
            ...old.wires.slice(1),
        ],
    }
    const entry = { id: 'user:00000000-0000-4000-8000-000000000002', name: 'Mine', graph, savedAt: 'x' }
    localStorage.setItem(KEY, JSON.stringify({ state: { stored: [entry] }, version: 1 }))
    await useTemplates.persist.rehydrate()
    const [t] = useTemplates.getState().templates
    expect(t.graph.nodes.map((n) => n.id).sort()).toEqual(
        [
            'core',
            'core-hills',
            'core-warp',
            'core-freq',
            'core-fill',
            'core-hidden',
            'core-pens',
            'core-join',
            'core-colours',
            'core-bg',
            'n1',
            'place',
            'plot',
            'border',
        ].sort()
    )
    expect(t.graph.nodes.find((n) => n.id === 'core')!.type).toBe('lifted-rows')
    expect(t.graph.groups!.map((g) => g.name)).toEqual(['Displaced Rows'])
    expect(t.graph.nodes.find((n) => n.id === 'core')!.params.flat).toBe(false)
    const merge = t.graph.wires.filter((w) => w.to === 'n1')
    expect(merge.map((w) => [w.from, w.input]).sort()).toEqual([
        ['core-bg', 'back'],
        ['core-bg', 'front'],
    ])
    expect(t.graph.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-fill'])
})

/** Stores a user template of one old core node whose art goes into a Merge node, and returns it as loaded. */
async function loadWithMerge(
    coreType: string,
    core: Record<string, unknown>,
    pinned: readonly string[],
    build: typeof oldUnplacedGraph = oldCoreGraph
) {
    const old = build(coreType, core, pinned)
    const graph = {
        ...old,
        nodes: [...old.nodes, { id: 'n1', type: 'merge', x: 100, y: 100, params: {} }],
        wires: [
            { from: 'core', to: 'n1', input: 'back' },
            { from: 'core', to: 'n1', input: 'front' },
            { from: 'n1', to: old.wires[0].to, input: 'art' },
            ...old.wires.slice(1),
        ],
    }
    const entry = { id: 'user:00000000-0000-4000-8000-000000000003', name: 'Mine', graph, savedAt: 'x' }
    localStorage.setItem(KEY, JSON.stringify({ state: { stored: [entry] }, version: 1 }))
    await useTemplates.persist.rehydrate()
    return useTemplates.getState().templates[0]
}

test('a stored user template with an old Fabric core and a Merge node loads; the Merge wires come from core-bg', async () => {
    const t = await loadWithMerge('fabric', { ...OLD_FABRIC_CORE, fill: false, columnPen: 3 }, OLD_FABRIC_PINNED)
    expect(t.graph.nodes.map((n) => n.id).sort()).toEqual(
        [
            'core',
            'core-folds',
            'core-ripples',
            'core-bend',
            'core-hidden',
            'core-pens',
            'core-join',
            'core-colours',
            'core-bg',
            'n1',
            'place',
            'border',
            'plot',
        ].sort()
    )
    expect(t.graph.nodes.find((n) => n.id === 'core')!.type).toBe('cloth')
    expect(t.graph.groups!.map((g) => g.name)).toEqual(['Fabric Sheet'])
    expect(t.graph.nodes.find((n) => n.id === 'core')!.params.fill).toBe(false)
    expect(t.graph.nodes.find((n) => n.id === 'core-pens')!.params.columnPen).toBe(3)
    expect(
        t.graph.wires
            .filter((w) => w.to === 'n1')
            .map((w) => [w.from, w.input])
            .sort()
    ).toEqual([
        ['core-bg', 'back'],
        ['core-bg', 'front'],
    ])
    expect(t.graph.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-hidden'])
})

test('a stored user template with an old Knot core and a Merge node loads; the Merge wires come from core-colours', async () => {
    const t = await loadWithMerge('knot', { ...OLD_KNOT_CORE, lines: 'grid', ringPen: 2 }, OLD_KNOT_PINNED)
    expect(t.graph.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours', 'n1', 'place', 'border', 'plot'].sort()
    )
    expect(t.graph.nodes.find((n) => n.id === 'core')!.type).toBe('knot-tube')
    expect(t.graph.nodes.find((n) => n.id === 'core')!.params.lines).toBe('grid')
    expect(t.graph.nodes.find((n) => n.id === 'core-pens')!.params.ringPen).toBe(2)
    expect(
        t.graph.wires
            .filter((w) => w.to === 'n1')
            .map((w) => [w.from, w.input])
            .sort()
    ).toEqual([
        ['core-colours', 'back'],
        ['core-colours', 'front'],
    ])
    expect(t.graph.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-hidden'])
})

test('a stored user template with an old Grid core and a Merge node loads; the Merge wires come from core-colours', async () => {
    const t = await loadWithMerge('grid', { ...OLD_GRID_CORE, fill: false, columnPen: 3 }, OLD_GRID_PINNED)
    expect(t.graph.nodes.map((n) => n.id).sort()).toEqual([...grid.nodes.map((n) => n.id), 'n1'].sort())
    expect(t.graph.groups).toEqual(grid.groups)
    expect(t.graph.nodes.find((n) => n.id === 'core')!.type).toBe('grid-lines')
    expect(t.graph.nodes.find((n) => n.id === 'core')!.params.fill).toBe(false)
    expect(t.graph.nodes.find((n) => n.id === 'core-pens')!.params.columnPen).toBe(3)
    expect(
        t.graph.wires
            .filter((w) => w.to === 'n1')
            .map((w) => [w.from, w.input])
            .sort()
    ).toEqual([
        ['core-colours', 'back'],
        ['core-colours', 'front'],
    ])
    expect(t.graph.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-hidden'])
})

test('a stored user template with an old City core and a Merge node loads; the Merge wires come from core-bg', async () => {
    const core = { ...OLD_CITY_CORE, address: 'Main Street 1', buildingPen: 5 }
    const t = await loadWithMerge('city', core, OLD_CITY_PINNED, oldUnplacedGraph)
    expect(t.graph.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-pens', 'core-colours', 'core-bg', 'n1', 'border', 'plot'].sort()
    )
    expect(t.graph.nodes.find((n) => n.id === 'core')!.type).toBe('city-map')
    expect(t.graph.nodes.find((n) => n.id === 'core')!.params.address).toBe('Main Street 1')
    expect(t.graph.nodes.find((n) => n.id === 'core-pens')!.params.buildingPen).toBe(5)
    expect(
        t.graph.wires
            .filter((w) => w.to === 'n1')
            .map((w) => [w.from, w.input])
            .sort()
    ).toEqual([
        ['core-bg', 'back'],
        ['core-bg', 'front'],
    ])
    expect(t.graph.wires.filter((w) => w.from === 'core').map((w) => w.to)).toEqual(['core-pens'])
    expect(t.graph.wires.filter((w) => w.from === 'n1').map((w) => w.to)).toEqual(['border'])
})

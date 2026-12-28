import { getTemplate, valuesOf, withValue, type Graph } from '@xpen/tools'
import { beforeEach, expect, test, vi } from 'vitest'
import {
    OLD_KNOT_CORE,
    OLD_KNOT_PINNED,
    OLD_RIBBON_CORE,
    OLD_RIBBON_PINNED,
    OLD_SWIRLY_PINNED,
    OLD_TEXT_CORE,
    OLD_TEXT_PINNED,
    OLD_WAVES_CORE,
    OLD_WAVES_PINNED,
    oldCoreGraph,
    oldUnplacedGraph,
} from './old-graph.fixture'
import { presetName, resetPresetsStore, usePresets } from './presets'
import { useStudio } from './studio'

const grid = getTemplate('grid')!.graph
const gridWith = (xShapes: number) => withValue(grid, 'xShapes', xShapes)

beforeEach(async () => {
    resetPresetsStore()
    // The reset is written to storage a moment later; wait for it so it does not hide stored data.
    await new Promise((resolve) => setTimeout(resolve))
    localStorage.clear()
})

const names = () => (usePresets.getState().presets.grid ?? []).map((p) => p.name)

test('presetName trims and collapses whitespace', () => {
    expect(presetName('  Soft   waves ')).toBe('Soft waves')
})

test('presetName rejects empty and over-long names', () => {
    expect(presetName('')).toBeNull()
    expect(presetName('   ')).toBeNull()
    expect(presetName('x'.repeat(41))).toBeNull()
    expect(presetName('x'.repeat(40))).toBe('x'.repeat(40))
})

test('names are sorted, replaced case-insensitively, and removable', () => {
    const { save, remove } = usePresets.getState()
    save('grid', 'B', gridWith(1))
    save('grid', 'a', gridWith(2))
    expect(names()).toEqual(['a', 'B'])
    save('grid', 'b', gridWith(3))
    expect(usePresets.getState().presets.grid.filter((p) => p.name === 'b')).toHaveLength(1)
    expect(names()).toEqual(['a', 'b'])
    expect(valuesOf(usePresets.getState().presets.grid[1].graph as Graph).xShapes).toBe(3)
    remove('grid', 'a')
    expect(names()).toEqual(['b'])
})

test('hydrating keeps only well-formed entries', async () => {
    localStorage.setItem(
        'xpen-presets',
        JSON.stringify({
            state: { presets: { grid: [{ name: 1 }, { name: 'ok', params: {} }], x: 'junk' } },
            version: 1,
        })
    )
    await usePresets.persist.rehydrate()
    expect(usePresets.getState().presets).toEqual({ grid: [{ name: 'ok', graph: grid }] })
})

test('a stored __proto__ key is dropped and does not set the prototype of the presets', async () => {
    // Written as raw JSON: an object literal with a `__proto__` key would set its prototype instead of a key.
    const entry = '{"name":"X","graph":{}}'
    localStorage.setItem(
        'xpen-presets-2',
        `{"state":{"presets":{"__proto__":[${entry}],"grid":[${entry}]}},"version":2}`
    )
    await usePresets.persist.rehydrate()
    const { presets } = usePresets.getState()
    expect(Object.getPrototypeOf(presets)).toBe(Object.prototype)
    expect(Object.hasOwn(presets, '__proto__')).toBe(false)
    expect(Object.keys(presets)).toEqual(['grid'])
})

test('old presets with flat params load as graphs; presets of unknown tools are dropped', async () => {
    localStorage.setItem(
        'xpen-presets',
        JSON.stringify({
            state: {
                presets: {
                    swirly: [{ name: 'A', params: { stride: 2 }, savedAt: 'x' }],
                    gone: [{ name: 'B', params: {}, savedAt: 'x' }],
                },
            },
            version: 1,
        })
    )
    await usePresets.persist.rehydrate()
    const { presets } = usePresets.getState()
    expect(presets).not.toHaveProperty('gone')
    expect(presets.swirly).toHaveLength(1)
    expect(presets.swirly[0]).not.toHaveProperty('params')
    expect(presets.swirly[0]).toMatchObject({ name: 'A', savedAt: 'x' })
    // The old value is sanitized onto the graph: 2 is above the max of Stride (1).
    expect(valuesOf(presets.swirly[0].graph as Graph).stride).toBe(1)
})

test('a preset with a graph loads as stored', async () => {
    const entry = { name: 'C', graph: { nodes: 'not checked here' }, offset: { copies: [] }, savedAt: 'x' }
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { grid: [entry] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    expect(usePresets.getState().presets).toEqual({ grid: [entry] })
})

test('an older build keeps its stored presets: new presets are written under the new name only', async () => {
    const old = JSON.stringify({
        state: { presets: { grid: [{ name: 'Old', params: {}, savedAt: 'x' }] } },
        version: 1,
    })
    localStorage.setItem('xpen-presets', old)
    await usePresets.persist.rehydrate()
    expect(names()).toEqual(['Old'])
    usePresets.getState().save('grid', 'New', gridWith(2))
    await vi.waitFor(() => expect(localStorage.getItem('xpen-presets-2')).toContain('New'))
    expect(localStorage.getItem('xpen-presets')).toBe(old)
})

test('when both names hold presets, the presets of the new name win', async () => {
    const entry = (name: string) => ({ name, graph: grid, savedAt: 'x' })
    localStorage.setItem('xpen-presets', JSON.stringify({ state: { presets: { grid: [entry('Old')] } }, version: 2 }))
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { grid: [entry('New')] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    expect(names()).toEqual(['New'])
})

const USER_ID = 'user:00000000-0000-4000-8000-000000000001'

test('removeAll deletes every preset of a template', () => {
    const { save, removeAll } = usePresets.getState()
    save('grid', 'A', gridWith(1))
    save('grid', 'B', gridWith(2))
    save('swirly', 'C', getTemplate('swirly')!.graph)
    removeAll('grid')
    expect(usePresets.getState().presets).not.toHaveProperty('grid')
    expect(usePresets.getState().presets.swirly).toHaveLength(1)
})

test('presets of a user template survive a rehydrate', async () => {
    usePresets.getState().save(USER_ID, 'Mine', gridWith(4))
    await vi.waitFor(() => expect(localStorage.getItem('xpen-presets-2')).toContain('Mine'))
    const raw = localStorage.getItem('xpen-presets-2')!
    resetPresetsStore()
    localStorage.setItem('xpen-presets-2', raw)
    await usePresets.persist.rehydrate()
    expect(usePresets.getState().presets[USER_ID].map((p) => p.name)).toEqual(['Mine'])
})

test('a stored preset of the old Swirly core applies to the working graph with its values', async () => {
    const preset = {
        name: 'Old',
        graph: oldCoreGraph('swirly', { stride: 0.8, fillStart: '#123456', pens: [2, 5] }, OLD_SWIRLY_PINNED),
        savedAt: 'x',
    }
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { swirly: [preset] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    const stored = usePresets.getState().presets.swirly[0]
    expect(useStudio.getState().applyPreset('swirly', stored.graph)).toEqual({ applied: true })
    const g = useStudio.getState().graphs.swirly
    expect(g.nodes).toHaveLength(8)
    expect(valuesOf(g)).toMatchObject({ stride: 0.8, fillStart: '#123456', pens: [2, 5] })
})

test('a stored preset of the old Waves core applies to the working graph with its values', async () => {
    const core = { ...OLD_WAVES_CORE, amplitude: 5, connect: true, fillEnd: '#123456', pens: [2, 5], taper: 0.6 }
    const preset = { name: 'Old', graph: oldCoreGraph('waves', core, OLD_WAVES_PINNED), savedAt: 'x' }
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { waves: [preset] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    const stored = usePresets.getState().presets.waves[0]
    expect(useStudio.getState().applyPreset('waves', stored.graph)).toEqual({ applied: true })
    const g = useStudio.getState().graphs.waves
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        [
            'core',
            'core-noise',
            'core-fill',
            'core-hidden',
            'core-pens',
            'core-connect',
            'core-colours',
            'core-bg',
            'place',
            'plot',
            'border',
        ].sort()
    )
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('wave-lines')
    expect(valuesOf(g)).toMatchObject({ amplitude: 5, connect: true, fillEnd: '#123456', pens: [2, 5], taper: 0.6 })
    expect(g.exposed).toContain('core-connect.connect')
    expect(g.exposed).not.toContain('core.taper')
})

test('a stored preset of the old Knot core applies to the working graph with its values', async () => {
    const core = { ...OLD_KNOT_CORE, lines: 'grid', ringPen: 2, fog: 0.6, lightYaw: 10, fill: false, gridStep: 7 }
    const preset = { name: 'Old', graph: oldCoreGraph('knot', core, OLD_KNOT_PINNED), savedAt: 'x' }
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { knot: [preset] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    const stored = usePresets.getState().presets.knot[0]
    expect(useStudio.getState().applyPreset('knot', stored.graph)).toEqual({ applied: true })
    const g = useStudio.getState().graphs.knot
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours', 'place', 'border', 'plot'].sort()
    )
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('knot-tube')
    expect(valuesOf(g)).toMatchObject(core)
    expect(g.exposed).toContain('core-pens.ringPen')
    expect(g.exposed).toContain('core-colours.fog')
    expect(g.exposed).not.toContain('core.gridStep')
})

test('a stored preset of the old Ribbon core applies to the working graph with its values', async () => {
    const core = { ...OLD_RIBBON_CORE, front: 'upper', pens: [2, 5], lineColor: '#123456', strokeWidth: 0.4 }
    const preset = { name: 'Old', graph: oldCoreGraph('river', core, OLD_RIBBON_PINNED), savedAt: 'x' }
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { river: [preset] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    const stored = usePresets.getState().presets.river[0]
    expect(useStudio.getState().applyPreset('river', stored.graph)).toEqual({ applied: true })
    const g = useStudio.getState().graphs.river
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-drift', 'core-pens', 'core-colours', 'place', 'border', 'plot'].sort()
    )
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('ribbon-lines')
    expect(valuesOf(g)).toMatchObject(core)
    expect(g.exposed).toContain('core-pens.pens')
    expect(g.exposed).toContain('core-colours.lineColor')
    expect(g.exposed).not.toContain('core-colours.strokeWidth')
})

test('a stored preset of the old Text core applies to the working graph with its values', async () => {
    const core = { ...OLD_TEXT_CORE, heading: 'Hi', headingStyle: 'cross', shadow: 3, bodyPen: 5, bodyLeading: 2 }
    const preset = { name: 'Old', graph: oldUnplacedGraph('text', core, OLD_TEXT_PINNED), savedAt: 'x' }
    localStorage.setItem('xpen-presets-2', JSON.stringify({ state: { presets: { text: [preset] } }, version: 2 }))
    await usePresets.persist.rehydrate()
    const stored = usePresets.getState().presets.text[0]
    expect(useStudio.getState().applyPreset('text', stored.graph)).toEqual({ applied: true })
    const g = useStudio.getState().graphs.text
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-hatch', 'core-pens', 'core-colours', 'border', 'plot'].sort()
    )
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('text-blocks')
    expect(valuesOf(g)).toMatchObject(core)
    expect(g.exposed).toContain('core-hatch.headingStyle')
    expect(g.exposed).toContain('core-pens.headingPen')
    expect(g.exposed).not.toContain('core-pens.bodyPen')
    expect(g.exposed).not.toContain('core.bodyLeading')
})

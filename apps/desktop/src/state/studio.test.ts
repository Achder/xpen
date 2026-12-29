import {
    defaultParams,
    defineNode,
    getTemplate,
    gridTool,
    importTool,
    modesOf,
    nodeTypes,
    splitTemplate,
    squaddleTool,
    swirlyTool,
    templates,
    toolOf,
    valuesOf,
    withValue,
    type AnyNodeType,
    type Graph,
    type Template,
} from '@xpen/tools'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
    currentGraph,
    currentMode,
    currentParams,
    currentTool,
    editorMaxHeight,
    resetStudioStore,
    useStudio,
} from './studio'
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
    OLD_ORB_CORE,
    OLD_ORB_PINNED,
    OLD_RIBBON_CORE,
    OLD_RIBBON_PINNED,
    OLD_SWIRLY_PINNED,
    OLD_TEXT_CORE,
    OLD_TEXT_PINNED,
    OLD_TWIST_CORE,
    OLD_TWIST_PINNED,
    OLD_WAVES_CORE,
    OLD_WAVES_PINNED,
    oldCoreGraph,
    oldUnplacedGraph,
} from './old-graph.fixture'
import { resetTemplatesStore, useTemplates } from './templates'

/** The name of the stored graphs; an older build keeps its own data under `OLD_KEY`. */
const KEY = 'xpen-studio-2'
const OLD_KEY = 'xpen-studio'

beforeEach(async () => {
    resetStudioStore()
    resetTemplatesStore()
    // The reset is written to storage a moment later; wait for it so it does not hide stored data.
    await new Promise((resolve) => setTimeout(resolve))
    localStorage.clear()
})
afterEach(() => vi.useRealTimers())

const undo = () => useStudio.temporal.getState().undo()
const redo = () => useStudio.temporal.getState().redo()
/** The working graph of a template, and its values. */
const graph = (id: string) => useStudio.getState().graphs[id]
const values = (id: string) => valuesOf(graph(id))
/** The template's graph with other (untrusted) values on its core node, as a stored preset may hold. */
function presetGraph(id: string, core: Record<string, unknown>): unknown {
    const g = getTemplate(id)!.graph
    return { ...g, nodes: g.nodes.map((n) => (n.id === 'core' ? { ...n, params: core } : n)) }
}
/** A source node with the params of a made-up tool, which draws nothing. */
const fakeSource = <const S extends Parameters<typeof defineNode>[0]['params']>(
    type: string,
    name: string,
    params: S
) => defineNode({ type, name, category: 'source', inputs: [], output: 'art', params, lineArt: () => [] })
/** Registers a node type and a template of it while `run` runs. */
async function withTemplate(tool: AnyNodeType, run: () => void | Promise<void>) {
    nodeTypes.set(tool.type, tool)
    templates.push(splitTemplate(tool.type, tool.name, [{ suffix: '', type: tool.type, input: '' }], tool.params))
    try {
        resetStudioStore()
        await run()
    } finally {
        templates.splice(
            templates.findIndex((t) => t.id === tool.type),
            1
        )
        nodeTypes.delete(tool.type)
        resetStudioStore()
    }
}

test('defaults to the grid tool, line art, the reachable layout and grid defaults', () => {
    const s = useStudio.getState()
    expect(s.templateId).toBe('grid')
    expect(s.mode).toBe('lineArt')
    expect(s.layout).toBe('reachable')
    expect(currentParams(s)).toEqual(defaultParams(gridTool.params))
    expect(values('import')).toEqual(defaultParams(importTool.params))
})

test('setMode switches grid to color; import has no color mode', () => {
    useStudio.getState().setMode('color')
    expect(useStudio.getState().mode).toBe('color')
    useStudio.getState().setMode('lineArt')
    useStudio.getState().setTemplate('import')
    useStudio.getState().setMode('color')
    expect(useStudio.getState().mode).toBe('lineArt')
})

test('setTemplate to import forces line art; an unknown template is ignored', () => {
    useStudio.getState().setMode('color')
    useStudio.getState().setTemplate('import')
    expect(useStudio.getState().templateId).toBe('import')
    expect(useStudio.getState().mode).toBe('lineArt')
    useStudio.getState().setTemplate('nope')
    expect(useStudio.getState().templateId).toBe('import')
})

test('setLayout switches the layout', () => {
    useStudio.getState().setLayout('sheet')
    expect(useStudio.getState().layout).toBe('sheet')
})

test('setParam sanitizes the value; resetParams restores the defaults', () => {
    useStudio.getState().setParam('grid', 'octaves', 999)
    expect(values('grid').octaves).toBe(16)
    useStudio.getState().setParam('grid', 'xShapes', 'x')
    expect(values('grid').xShapes).toBe(gridTool.params.xShapes.default)
    useStudio.getState().resetParams('grid')
    expect(values('grid')).toEqual(defaultParams(gridTool.params))
})

test('setParam then undo restores the previous graph', () => {
    const before = graph('grid')
    useStudio.getState().setParam('grid', 'xShapes', 20)
    expect(values('grid').xShapes).toBe(20)
    undo()
    expect(values('grid').xShapes).toBe(gridTool.params.xShapes.default)
    expect(graph('grid')).toBe(before)
})

test('setParam calls within 400 ms of each other merge into one undo step', () => {
    vi.useFakeTimers()
    const original = graph('grid')
    useStudio.getState().setParam('grid', 'xShapes', 20)
    vi.advanceTimersByTime(100)
    useStudio.getState().setParam('grid', 'xShapes', 30)
    vi.advanceTimersByTime(100)
    useStudio.getState().setParam('grid', 'xShapes', 40)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(graph('grid')).toBe(original)
})

test('setParam calls more than 400 ms apart are separate undo steps', () => {
    vi.useFakeTimers()
    useStudio.getState().setParam('grid', 'xShapes', 20)
    vi.advanceTimersByTime(500)
    useStudio.getState().setParam('grid', 'xShapes', 30)
    undo()
    expect(values('grid').xShapes).toBe(20)
})

test('a gesture is one undo step however long it runs', () => {
    vi.useFakeTimers()
    const { setParam, beginEdit, endEdit } = useStudio.getState()
    const before = values('grid').scale
    expect(before).toBe(0.59)
    beginEdit()
    setParam('grid', 'scale', 1)
    vi.advanceTimersByTime(1000)
    setParam('grid', 'scale', 1.2)
    vi.advanceTimersByTime(1000)
    setParam('grid', 'scale', 1.5)
    endEdit()
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    expect(values('grid').scale).toBe(1.5)
    undo()
    expect(values('grid').scale).toBe(0.59)
})

test('a gesture with no change records nothing', () => {
    useStudio.getState().beginEdit()
    useStudio.getState().endEdit()
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('two gestures are two undo steps', () => {
    const { setParam, beginEdit, endEdit } = useStudio.getState()
    beginEdit()
    setParam('grid', 'scale', 1)
    endEdit()
    beginEdit()
    setParam('grid', 'scale', 1.5)
    endEdit()
    expect(useStudio.temporal.getState().pastStates).toHaveLength(2)
    undo()
    expect(values('grid').scale).toBe(1)
})

test('a second beginEdit continues the step and endEdit without a begin is a no-op', () => {
    const { setParam, beginEdit, endEdit } = useStudio.getState()
    endEdit()
    beginEdit()
    setParam('grid', 'scale', 1)
    beginEdit()
    setParam('grid', 'scale', 1.5)
    endEdit()
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
})

test('a stray endEdit does not split the 400 ms merge of plain setParams', () => {
    vi.useFakeTimers()
    const { setParam, endEdit } = useStudio.getState()
    setParam('grid', 'scale', 1)
    endEdit()
    setParam('grid', 'scale', 1.2)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
})

test('template, mode and layout changes are not undo steps', () => {
    useStudio.getState().setTemplate('import')
    useStudio.getState().setLayout('sheet')
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('rehydrating corrupt storage sanitizes params and falls back to the first tool', async () => {
    localStorage.setItem(
        OLD_KEY,
        JSON.stringify({ state: { toolId: 'gone', params: { grid: { xShapes: 'x', octaves: 999 } } }, version: 1 })
    )
    await useStudio.persist.rehydrate()
    const s = useStudio.getState()
    expect(s.templateId).toBe('grid')
    expect(s.mode).toBe('lineArt')
    expect(s.layout).toBe('reachable')
    expect(values('grid').xShapes).toBe(gridTool.params.xShapes.default)
    expect(values('grid').octaves).toBe(16)
    expect(values('import')).toEqual(defaultParams(importTool.params))
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('rehydrating keeps valid stored values', async () => {
    localStorage.setItem(
        OLD_KEY,
        JSON.stringify({
            state: { toolId: 'import', mode: 'lineArt', layout: 'sheet', params: { import: { fit: 'actual' } } },
            version: 1,
        })
    )
    await useStudio.persist.rehydrate()
    const s = useStudio.getState()
    expect(s.templateId).toBe('import')
    expect(s.layout).toBe('sheet')
    expect(values('import').fit).toBe('actual')
})

test('a file param is never written to storage', async () => {
    useStudio.getState().setParam('import', 'file', { name: 'secret.svg', text: '<svg>secret</svg>' })
    useStudio.getState().setParam('import', 'fit', 'actual')
    expect(values('import').file).toEqual({ name: 'secret.svg', text: '<svg>secret</svg>' })
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('actual'))
    const raw = localStorage.getItem(KEY)!
    expect(raw).not.toContain('secret')
    const stored = JSON.parse(raw).state.graphs.import as Graph
    expect(stored.nodes.find((n) => n.type === 'import')!.params.file).toBeNull()
})

test('an image param is stored in memory but persisted as null', async () => {
    const fake = fakeSource('imgtool', 'Img', {
        img: { kind: 'image', label: 'Image' },
        n: { kind: 'seed', label: 'S', default: 0.5 },
    })
    await withTemplate(fake, async () => {
        const image = { id: 'i', name: 'secret.png', width: 1, height: 1, pixels: new Uint8ClampedArray(4) }
        useStudio.getState().setParam('imgtool', 'img', image)
        useStudio.getState().setParam('imgtool', 'n', 0.25)
        expect(values('imgtool').img).toBe(image)
        useStudio.getState().setParam('imgtool', 'img', { id: 'bad' } as never)
        expect(values('imgtool').img).toBeNull()
        useStudio.getState().setParam('imgtool', 'img', image)
        await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('0.25'))
        const raw = localStorage.getItem(KEY)!
        expect(raw).not.toContain('secret')
        const stored = JSON.parse(raw).state.graphs.imgtool as Graph
        expect(stored.nodes.find((n) => n.id === 'core')!.params.img).toBeNull()
    })
})

// a tool with an image param, registered only for the tests that need one
const photoTool = fakeSource('photo', 'Photo', {
    image: { kind: 'image', label: 'Image' },
    brightness: { kind: 'number', label: 'Brightness', min: 0, max: 1, step: 0.01, default: 0.5 },
    gamma: { kind: 'number', label: 'Gamma', min: 0.1, max: 4, step: 0.01, default: 1 },
})

function withPhotoTool(run: () => void) {
    return withTemplate(photoTool, run)
}

test('applyPreset clamps, defaults the rest, keeps the image, drops unknown keys, and is one undo step', async () => {
    await withPhotoTool(() => {
        const image = { id: 'i', name: 'i.png', width: 1, height: 1, pixels: new Uint8ClampedArray(4) }
        useStudio.getState().setParam('photo', 'image', image)
        useStudio.getState().setParam('photo', 'gamma', 2)
        useStudio.temporal.getState().clear()
        const before = graph('photo')
        useStudio.getState().applyPreset('photo', presetGraph('photo', { brightness: 99, nope: 1, image: null }))
        const after = values('photo')
        const defaults = valuesOf(getTemplate('photo')!.graph)
        expect(after.brightness).toBe(1)
        expect(after.image).toBe(image)
        expect(after).not.toHaveProperty('nope')
        expect({ ...after, brightness: 0, image: null }).toEqual({ ...defaults, brightness: 0, image: null })
        expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
        undo()
        expect(graph('photo')).toBe(before)
    })
})

test('applyPreset on Import keeps the file and its layer pens', () => {
    const file = { name: 'a.svg', text: '<svg/>' }
    useStudio.getState().setParam('import', 'file', file as never)
    useStudio.getState().setParam('import', 'layerPens', { a: 3 })
    useStudio.getState().applyPreset('import', presetGraph('import', { layerPens: { a: 5 }, fit: 'actual' }))
    const after = values('import')
    expect(after.file).toBe(file)
    expect(after.layerPens).toEqual({ a: 3 })
    expect(after.fit).toBe('actual')
})

test('a tool holds up to three offset copies, each with its own seed and pens', () => {
    const s = () => useStudio.getState()
    s().newOffsetCopy('grid', 1) // no copy 0 yet: ignored
    expect(s().offsetCopies.grid).toBeUndefined()
    s().newOffsetCopy('grid', 0)
    s().newOffsetCopy('grid', 1)
    s().newOffsetCopy('grid', 2)
    s().newOffsetCopy('grid', 3) // over the limit: ignored
    expect(s().offsetCopies.grid).toHaveLength(3)
    s().removeOffsetCopy('grid', 2)
    s().setOffsetPen('grid', 1, 1, 6)
    expect(s().offsetCopies.grid.map((c) => c.pens)).toEqual([{}, { 1: 6 }])
    // A new seed for copy 1 keeps its pens.
    const seed = s().offsetCopies.grid[1].seed
    s().newOffsetCopy('grid', 1)
    expect(s().offsetCopies.grid[1].seed).not.toBe(seed)
    expect(s().offsetCopies.grid[1].pens).toEqual({ 1: 6 })
    // Removing the first copy moves the second up; removing the last leaves none.
    s().removeOffsetCopy('grid', 0)
    expect(s().offsetCopies.grid).toEqual([{ seed: expect.any(Number), pens: { 1: 6 } }])
    s().removeOffsetCopy('grid', 0)
    expect(s().offsetCopies.grid).toBeUndefined()
})

test('keepOffsetPens stores the shown pens as chosen, keeps earlier choices and drops bad entries', () => {
    const s = () => useStudio.getState()
    s().newOffsetCopy('grid', 0)
    s().newOffsetCopy('grid', 1)
    s().setOffsetPen('grid', 0, 1, 4)
    s().keepOffsetPens('grid', [
        { 1: 4, 2: 5 },
        { 1: 3, 9: 2, 2: 0 },
    ])
    expect(s().offsetCopies.grid.map((c) => c.pens)).toEqual([{ 1: 4, 2: 5 }, { 1: 3 }])
    s().keepOffsetPens('import', [{ 1: 2 }]) // no copies: ignored
    expect(s().offsetCopies.import).toBeUndefined()
})

const gridGraph = getTemplate('grid')!.graph

test('applyPreset: no offset keeps the copies; an offset with none removes them; bad entries are dropped', () => {
    const s = () => useStudio.getState()
    s().newOffsetCopy('grid', 0)
    const before = s().offsetCopies.grid
    s().applyPreset('grid', gridGraph)
    expect(s().offsetCopies.grid).toBe(before)
    s().applyPreset('grid', gridGraph, { copies: [], strength: 30 })
    expect(s().offsetCopies.grid).toBeUndefined()
    expect(s().offsetStrength).toBe(30)
    s().applyPreset('grid', gridGraph, {
        copies: [
            { seed: 0.5, pens: { 1: 3, 9: 2, 2: 'x', 4: 0 } },
            { seed: 2, pens: {} },
            'junk',
            { seed: 0.1, pens: null },
            { seed: 0.2, pens: {} },
            { seed: 0.3, pens: {} },
        ],
        strength: 500,
    })
    expect(s().offsetCopies.grid).toEqual([
        { seed: 0.5, pens: { 1: 3 } },
        { seed: 0.1, pens: {} },
        { seed: 0.2, pens: {} },
    ])
    expect(s().offsetStrength).toBe(100)
    s().applyPreset('grid', gridGraph, { copies: 'no', strength: 20 }) // unusable: copies and strength stay
    expect(s().offsetCopies.grid).toHaveLength(3)
    expect(s().offsetStrength).toBe(100)
})

test('offset copies survive a reload; bad stored copies and unknown tools are dropped', async () => {
    useStudio.getState().newOffsetCopy('grid', 0)
    useStudio.getState().setOffsetPen('grid', 0, 1, 6)
    const saved = useStudio.getState().offsetCopies.grid
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!).state.offsetCopies?.grid).toEqual(saved))
    const raw = localStorage.getItem(KEY)!
    resetStudioStore()
    localStorage.setItem(KEY, raw)
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().offsetCopies.grid).toEqual(saved)

    localStorage.setItem(
        KEY,
        JSON.stringify({
            state: {
                offsetCopies: {
                    grid: [{ seed: 0.4, pens: { 1: 9, 2: 3 } }, { seed: 7 }],
                    gone: [{ seed: 0.1, pens: {} }],
                    import: [],
                },
            },
            version: 1,
        })
    )
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().offsetCopies).toEqual({ grid: [{ seed: 0.4, pens: { 2: 3 } }] })
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('old stored flat params load as graphs: clamped, unknown keys dropped, offset copies kept', async () => {
    localStorage.setItem(
        OLD_KEY,
        JSON.stringify({
            state: {
                toolId: 'swirly',
                params: { swirly: { stride: 999, nope: 1 } },
                offsetCopies: { swirly: [{ seed: 0.5, pens: {} }] },
            },
            version: 1,
        })
    )
    await useStudio.persist.rehydrate()
    const s = useStudio.getState()
    expect(s.templateId).toBe('swirly')
    const p = currentParams(s)
    const stride = swirlyTool.params.stride as { max: number }
    expect(p.stride).toBe(stride.max)
    expect(p).not.toHaveProperty('nope')
    expect({ ...p, stride: 0 }).toEqual({ ...defaultParams(swirlyTool.params), stride: 0 })
    expect(values('grid')).toEqual(defaultParams(gridTool.params))
    expect(s.offsetCopies).toEqual({ swirly: [{ seed: 0.5, pens: {} }] })
})

test('a stored graph that cannot be used loads as the template graph; the others load', async () => {
    const swirly = getTemplate('swirly')!.graph
    const bad = { ...swirly, nodes: swirly.nodes.map((n, i) => (i === 0 ? { ...n, type: 'nope' } : n)) }
    localStorage.setItem(
        KEY,
        JSON.stringify({
            state: { templateId: 'swirly', graphs: { swirly: bad, grid: withValue(gridGraph, 'xShapes', 7) } },
            version: 2,
        })
    )
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().templateId).toBe('swirly')
    expect(graph('swirly')).toEqual(swirly)
    expect(values('grid').xShapes).toBe(7)
    expect(values('import')).toEqual(defaultParams(importTool.params))
})

test('a stored graph round trip keeps the values', async () => {
    useStudio.getState().setTemplate('swirly')
    useStudio.getState().setParam('swirly', 'stride', 0.7)
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!).state.templateId).toBe('swirly'))
    const before = currentParams(useStudio.getState())
    const raw = localStorage.getItem(KEY)!
    resetStudioStore()
    localStorage.setItem(KEY, raw)
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().templateId).toBe('swirly')
    expect(currentParams(useStudio.getState())).toEqual(before)
    expect(currentParams(useStudio.getState()).stride).toBe(0.7)
})

test('applyPreset with a graph that cannot be used changes nothing and adds no undo step', () => {
    const before = useStudio.getState().graphs
    const g = getTemplate('grid')!.graph
    useStudio.getState().applyPreset('grid', { ...g, nodes: g.nodes.map((n) => ({ ...n, type: 'nope' })) })
    useStudio.getState().applyPreset('grid', null)
    expect(useStudio.getState().graphs).toBe(before)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('currentParams is the same object until a value changes', () => {
    const a = currentParams(useStudio.getState())
    useStudio.getState().setLayout('sheet')
    expect(currentParams(useStudio.getState())).toBe(a)
    useStudio.getState().setParam('grid', 'xShapes', 5)
    expect(currentParams(useStudio.getState())).not.toBe(a)
})

test('an older build keeps its stored data: the new state is written under the new name only', async () => {
    const old = JSON.stringify({ state: { toolId: 'swirly', params: { swirly: { stride: 0.5 } } }, version: 1 })
    localStorage.setItem(OLD_KEY, old)
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().templateId).toBe('swirly')
    useStudio.getState().setParam('swirly', 'stride', 0.7)
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!).state.templateId).toBe('swirly'))
    expect(localStorage.getItem(OLD_KEY)).toBe(old)
    expect(JSON.parse(localStorage.getItem(KEY)!).version).toBe(2)
})

test('when both names hold data, the data of the new name wins', async () => {
    localStorage.setItem(OLD_KEY, JSON.stringify({ state: { toolId: 'swirly' }, version: 1 }))
    localStorage.setItem(
        KEY,
        JSON.stringify({ state: { templateId: 'import', graphs: { grid: presetGraph('grid', {}) } }, version: 2 })
    )
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().templateId).toBe('import')
})

const USER_ID = 'user:00000000-0000-4000-8000-000000000001'
const OTHER_ID = 'user:00000000-0000-4000-8000-000000000002'
/** A user template on the Swirly graph. */
const userTemplate = (id = USER_ID): Template => ({ id, name: 'Mine', graph: getTemplate('swirly')!.graph })
const node = (templateId: string, id: string) => graph(templateId).nodes.find((n) => n.id === id)

test('selectTemplate of a user template makes its working graph; a second call keeps the edited graph', () => {
    const s = () => useStudio.getState()
    const user = userTemplate()
    s().selectTemplate(user)
    expect(s().templateId).toBe(USER_ID)
    expect(graph(USER_ID)).toBe(user.graph)
    s().setParam(USER_ID, 'stride', 0.9)
    s().selectTemplate(getTemplate('grid')!)
    s().selectTemplate(user)
    expect(values(USER_ID).stride).toBe(0.9)
})

test('setTemplate selects a saved user template', () => {
    const saved = useTemplates.getState().save('Saved', getTemplate('swirly')!.graph)!
    useStudio.getState().setTemplate(saved.id)
    expect(useStudio.getState().templateId).toBe(saved.id)
    expect(currentGraph(useStudio.getState())).toEqual(saved.graph)
})

test('selecting a user template adds no undo step; no undo or redo leaves it without a working graph', () => {
    const s = () => useStudio.getState()
    s().setParam('grid', 'xShapes', 20)
    const user = userTemplate()
    s().selectTemplate(user)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    s().addNode(USER_ID, 'swirly-rings', { x: 0, y: 200 })
    undo()
    // The first undo removes only the edit.
    expect(graph(USER_ID)).toBe(user.graph)
    expect(values('grid').xShapes).toBe(20)
    undo()
    expect(values('grid').xShapes).toBe(gridTool.params.xShapes.default)
    expect(currentGraph(s())).toBe(user.graph)
    // A template selected now is also kept by the redo steps recorded before it.
    s().selectTemplate(userTemplate(OTHER_ID))
    redo()
    expect(currentGraph(s())).toBeDefined()
    expect(graph(USER_ID)).toBe(user.graph)
    redo()
    expect(currentGraph(s())).toBeDefined()
    expect(node(USER_ID, 'n1')).toBeDefined()
    s().selectTemplate(user)
    expect(node(USER_ID, 'n1')).toBeDefined()
})

test('addNode then undo removes the node; moves in a gesture are one undo step', () => {
    vi.useFakeTimers()
    const s = () => useStudio.getState()
    s().addNode('grid', 'grid-points', { x: 10, y: 20 })
    expect(node('grid', 'n1')).toMatchObject({ type: 'grid-points', x: 10, y: 20 })
    undo()
    expect(node('grid', 'n1')).toBeUndefined()
    s().addNode('grid', 'nope', { x: 0, y: 0 })
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)

    const start = node('grid', 'core')!
    s().beginEdit()
    for (const x of [100, 200, 300]) {
        s().moveNodes('grid', [{ id: 'core', x, y: 5 }])
        vi.advanceTimersByTime(1000)
    }
    s().endEdit()
    expect(node('grid', 'core')).toMatchObject({ x: 300, y: 5 })
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(node('grid', 'core')).toMatchObject({ x: start.x, y: start.y })
})

test('each added node gets its own seed, in one undo step; a copy keeps it', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25).mockReturnValueOnce(0.75)
    const s = () => useStudio.getState()
    s().addNode('grid', 'noise', { x: 0, y: 200 })
    s().addNode('grid', 'noise', { x: 0, y: 300 })
    random.mockRestore()
    expect(node('grid', 'n1')!.params).toEqual({ ...defaultParams(nodeTypes.get('noise')!.params), seed: 0.25 })
    expect(node('grid', 'n2')!.params.seed).toBe(0.75)
    s().duplicateItems('grid', ['n1'])
    expect(graph('grid').nodes.at(-1)).toMatchObject({ type: 'noise', params: { seed: 0.25 } })
    expect(useStudio.temporal.getState().pastStates).toHaveLength(3)
    undo()
    undo()
    expect(node('grid', 'n2')).toBeUndefined()
    expect(node('grid', 'n1')!.params.seed).toBe(0.25)
})

test('adding a Warped Grid is one undo step and two have different seeds', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25).mockReturnValueOnce(0.75)
    const s = () => useStudio.getState()
    const before = graph('swirly')
    s().addNode('swirly', 'warped-grid', { x: 0, y: 200 })
    s().addNode('swirly', 'warped-grid', { x: 0, y: 300 }, 'n1-group')
    random.mockRestore()
    expect(node('swirly', 'n1-noise')!.params.seed).toBe(0.25)
    expect(node('swirly', 'n2-noise')!.params.seed).toBe(0.75)
    expect(graph('swirly').groups!.map((g) => g.parent)).toEqual([undefined, 'n1-group'])
    expect(useStudio.temporal.getState().pastStates).toHaveLength(2)
    undo()
    undo()
    expect(graph('swirly')).toBe(before)
})

test('adding Wave Rows from the menu is one undo step', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25)
    const before = graph('swirly')
    useStudio.getState().addNode('swirly', 'wave-rows', { x: 0, y: 200 })
    random.mockRestore()
    const added = graph('swirly').nodes.filter((n) => n.group === 'n1-group')
    expect(added.map((n) => n.type).sort()).toEqual(['row-noise', 'wave-lines'])
    expect(graph('swirly').nodes).toHaveLength(before.nodes.length + 2)
    expect(graph('swirly').groups!.map((g) => g.name)).toEqual(['Wave Rows'])
    expect(node('swirly', 'n1-noise')!.params.seed).toBe(0.25)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(graph('swirly')).toBe(before)
})

test('adding Displaced Rows from the menu is one undo step', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25)
    const before = graph('swirly')
    useStudio.getState().addNode('swirly', 'displaced-rows', { x: 0, y: 200 })
    random.mockRestore()
    const added = graph('swirly').nodes.filter((n) => n.group === 'n1-group')
    expect(added.map((n) => n.type).sort()).toEqual(['frequency', 'hills', 'lifted-rows', 'warp'])
    expect(graph('swirly').nodes).toHaveLength(before.nodes.length + 4)
    expect(graph('swirly').groups!.map((g) => g.name)).toEqual(['Displaced Rows'])
    expect(node('swirly', 'n1-hills')!.params.seed).toBe(0.25)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(graph('swirly')).toBe(before)
})

test('adding Fabric Sheet from the menu is one undo step', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25)
    const before = graph('swirly')
    useStudio.getState().addNode('swirly', 'fabric-sheet', { x: 0, y: 200 })
    random.mockRestore()
    const added = graph('swirly').nodes.filter((n) => n.group === 'n1-group')
    expect(added.map((n) => n.type).sort()).toEqual(['bend', 'cloth', 'folds', 'ripples'])
    expect(graph('swirly').nodes).toHaveLength(before.nodes.length + 4)
    expect(graph('swirly').groups!.map((g) => g.name)).toEqual(['Fabric Sheet'])
    expect(node('swirly', 'n1-folds')!.params.seed).toBe(0.25)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(graph('swirly')).toBe(before)
})

test('a second node of a type: its key has the node id, the bare key stays with the first node', () => {
    const s = () => useStudio.getState()
    s().setTemplate('swirly')
    s().addNode('swirly', 'swirly-rings', { x: 0, y: 200 })
    s().setParam('swirly', 'n1.stride', 0.3)
    expect(node('swirly', 'n1')!.params.stride).toBe(0.3)
    expect(node('swirly', 'core')!.params.stride).toBe(swirlyTool.params.stride.default)
    s().setParam('swirly', 'stride', 0.4)
    expect(node('swirly', 'core')!.params.stride).toBe(0.4)
    expect(node('swirly', 'n1')!.params.stride).toBe(0.3)
})

test('an added node keeps the sheet of the template: the defaults stay those of Squaddle', () => {
    const s = () => useStudio.getState()
    s().setTemplate('squaddle')
    s().addNode('squaddle', 'merge', { x: 0, y: 200 })
    expect(node('squaddle', 'n1')).toBeDefined()
    expect(currentTool(s()).params.fillStart.default).toBe(squaddleTool.params.fillStart.default)
})

test('an edit that removes the color mode: the current mode stays one of the tool, after undo and redo too', () => {
    const s = () => useStudio.getState()
    const modeOk = () => expect(modesOf(currentTool(s()))).toContain(currentMode(s()))
    s().setMode('color')
    expect(currentMode(s())).toBe('color')
    s().addNode('grid', 'import', { x: 0, y: 200 })
    s().connect('grid', { from: 'n1', to: 'place', input: 'art' })
    expect(modesOf(currentTool(s()))).toEqual(['lineArt'])
    modeOk()
    undo()
    modeOk()
    s().setMode('color')
    redo()
    modeOk()
})

test('the chosen mode comes back when an undo brings the color mode back', () => {
    const s = () => useStudio.getState()
    s().setMode('color')
    s().addNode('grid', 'import', { x: 0, y: 200 })
    s().connect('grid', { from: 'n1', to: 'place', input: 'art' })
    expect(currentMode(s())).toBe('lineArt')
    undo()
    expect(currentMode(s())).toBe('color')
    // A preset that removes the color mode, the same.
    s().addNode('grid', 'import', { x: 0, y: 200 })
    const wired = graph('grid').wires.map((w) => (w.from === 'core-colours' ? { ...w, from: 'n1' } : w))
    s().applyPreset('grid', { ...graph('grid'), wires: wired })
    expect(currentMode(s())).toBe('lineArt')
    undo()
    expect(currentMode(s())).toBe('color')
})

test('editorMaxHeight leaves the preview 200 px, inside the editor limits', () => {
    expect(editorMaxHeight(1000)).toBe(600)
    expect(editorMaxHeight(700)).toBe(500)
    expect(editorMaxHeight(300)).toBe(160)
    expect(editorMaxHeight(0)).toBe(160)
})

test('connect replaces the wire into a socket; removeElements never removes the Plot node', () => {
    const s = () => useStudio.getState()
    s().addNode('grid', 'import', { x: 0, y: 200 })
    s().connect('grid', { from: 'n1', to: 'place', input: 'art' })
    expect(graph('grid').wires.filter((w) => w.to === 'place')).toEqual([{ from: 'n1', to: 'place', input: 'art' }])
    const steps = useStudio.temporal.getState().pastStates.length
    s().removeElements('grid', ['plot', 'n1'], [{ from: 'place', to: 'border', input: 'art' }])
    expect(useStudio.temporal.getState().pastStates).toHaveLength(steps + 1)
    expect(node('grid', 'plot')).toBeDefined()
    expect(node('grid', 'n1')).toBeUndefined()
    expect(graph('grid').wires).toEqual([
        { from: 'core-noise', to: 'core-octaves', input: 'field' },
        { from: 'core-octaves', to: 'core-freq', input: 'field' },
        { from: 'core-freq', to: 'core-displace', input: 'x' },
        { from: 'core-points', to: 'core-displace', input: 'points' },
        { from: 'core-displace', to: 'core-scale', input: 'points' },
        { from: 'core-scale', to: 'core', input: 'points' },
        { from: 'core', to: 'core-hidden', input: 'shapes' },
        { from: 'core-hidden', to: 'core-pens', input: 'shapes' },
        { from: 'core-pens', to: 'core-join', input: 'shapes' },
        { from: 'core-join', to: 'core-colours', input: 'shapes' },
        { from: 'border', to: 'plot', input: 'art' },
    ])
    const before = graph('grid')
    s().removeElements('grid', ['plot'], [])
    expect(graph('grid')).toBe(before)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(steps + 1)
})

test('setExposed is one undo step', () => {
    useStudio.getState().setExposed('grid', ['core-points.columns', 'core.fill'], false)
    expect(graph('grid').exposed).not.toContain('core-points.columns')
    expect(graph('grid').exposed).not.toContain('core.fill')
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(graph('grid')).toBe(gridGraph)
})

test('each group action is one undo step and starts no new tool', () => {
    const s = () => useStudio.getState()
    const steps = () => useStudio.temporal.getState().pastStates.length
    const tool = currentTool(s())
    const start = values('grid')
    const border = () => graph('grid').groups!.find((g) => g.id === 'g1')!
    const once = (action: () => void) => {
        const before = steps()
        action()
        expect(steps()).toBe(before + 1)
        expect(currentTool(s())).toBe(tool)
        expect(values('grid')).toEqual(start)
    }
    once(() => s().groupItems('grid', ['core-hidden', 'core-pens']))
    expect(node('grid', 'core-pens')!.group).toBe('g1')
    once(() => s().renameGroup('grid', 'g1', 'Lines'))
    expect(border().name).toBe('Lines')
    // the wire between the two needs no socket on the border
    const inner = graph('grid').wires.find((w) => w.from === 'core-hidden' && w.to === 'core-pens')!
    const socket = { node: inner.to, input: inner.input }
    expect(border().inputs).not.toContainEqual(socket)
    once(() => s().showOnGroup('grid', 'g1', socket, true))
    expect(border().inputs).toContainEqual(socket)
    once(() => s().ungroup('grid', 'g1'))
    expect(node('grid', 'core-pens')!.group).toBeUndefined()

    // a copy is a new node: one step too, but another tool
    const before = steps()
    s().duplicateItems('grid', ['core-group'])
    expect(steps()).toBe(before + 1)
    expect(graph('grid').groups).toHaveLength(2)

    // a drag just before does not take the group into its step
    s().moveNodes('grid', [{ id: 'plot', x: 1, y: 1 }])
    s().groupItems('grid', ['core-hidden'])
    expect(steps()).toBe(before + 3)
    undo()
    undo()

    // nothing to do: no step
    s().groupItems('grid', ['plot'])
    s().renameGroup('grid', 'core-group', ' ')
    s().ungroup('grid', 'g9')
    s().duplicateItems('grid', ['plot'])
    expect(steps()).toBe(before + 1)
    for (let n = before + 1; n > 0; n--) undo()
    expect(graph('grid')).toBe(gridGraph)
})

test('a group survives storage, a preset and a user template', async () => {
    const s = () => useStudio.getState()
    s().groupItems('grid', ['core-noise', 'core-octaves'])
    s().renameGroup('grid', 'g1', 'Hills')
    const made = graph('grid')
    expect(made.groups).toHaveLength(2)

    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!).state.graphs.grid.groups).toEqual(made.groups))
    const raw = localStorage.getItem(KEY)!
    resetStudioStore()
    localStorage.setItem(KEY, raw)
    await useStudio.persist.rehydrate()
    expect(graph('grid')).toEqual(made)

    s().resetParams('grid')
    expect(s().applyPreset('grid', JSON.parse(JSON.stringify(made)))).toEqual({ applied: true })
    expect(graph('grid')).toEqual(made)

    const saved = useTemplates.getState().save('Hills', made)!
    s().selectTemplate(saved)
    expect(graph(saved.id).groups).toEqual(made.groups)
    expect(graph(saved.id).nodes.map((n) => n.group)).toEqual(made.nodes.map((n) => n.group))
})

test('showing a socket is one undo step and starts no new tool', () => {
    const s = () => useStudio.getState()
    const steps = () => useStudio.temporal.getState().pastStates.length
    const tool = currentTool(s())
    const sockets = () => node('grid', 'core-points')!.sockets
    s().showSocket('grid', 'core-points', 'columns', true)
    expect(sockets()).toEqual(['columns'])
    expect(steps()).toBe(1)
    s().showSocket('grid', 'core-points', 'columns', true)
    expect(steps()).toBe(1)
    s().showSocket('grid', 'core-points', 'columns', false)
    expect(sockets()).toBeUndefined()
    expect(steps()).toBe(2)
    expect(currentTool(s())).toBe(tool)
    undo()
    undo()
    expect(graph('grid')).toBe(gridGraph)
})

test('number wires survive storage, a preset and a user template', async () => {
    const s = () => useStudio.getState()
    s().addNode('grid', 'number', { x: 0, y: 0 })
    s().connect('grid', { from: 'n1', to: 'core-points', input: 'columns' })
    s().showSocket('grid', 'core-points', 'rows', true)
    s().setParam('grid', currentTool(s()).flatKey('n1', 'value'), 42)
    const made = graph('grid')
    /** The columns that the drawing gets. */
    const columns = (id: string) => {
        const tool = toolOf(graph(id))
        return tool.resolve(values(id))[tool.flatKey('core-points', 'columns')]
    }
    expect(columns('grid')).toBe(42)

    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!).state.graphs.grid).toEqual(made))
    const raw = localStorage.getItem(KEY)!
    resetStudioStore()
    localStorage.setItem(KEY, raw)
    await useStudio.persist.rehydrate()
    expect(graph('grid')).toEqual(made)
    expect(columns('grid')).toBe(42)

    s().resetParams('grid')
    expect(s().applyPreset('grid', JSON.parse(JSON.stringify(made)))).toEqual({ applied: true })
    expect(graph('grid')).toEqual(made)

    const saved = useTemplates.getState().save('Numbers', made)!
    s().selectTemplate(saved)
    expect(graph(saved.id).wires).toEqual(made.wires)
    expect(graph(saved.id).nodes.map((n) => n.sockets)).toEqual(made.nodes.map((n) => n.sockets))
    expect(columns(saved.id)).toBe(42)
})

test('applyPreset tells the node types this build lacks; a usable graph is applied', () => {
    const s = () => useStudio.getState()
    const before = s().graphs
    const future = { ...gridGraph, nodes: gridGraph.nodes.map((n) => (n.id === 'core' ? { ...n, type: 'future' } : n)) }
    expect(s().applyPreset('grid', future)).toEqual({ applied: false, missing: ['future'] })
    expect(s().graphs).toBe(before)
    expect(s().applyPreset('grid', withValue(gridGraph, 'xShapes', 7))).toEqual({ applied: true })
    expect(values('grid').xShapes).toBe(7)
})

test('applyPreset works on the working graph of a user template', () => {
    const s = () => useStudio.getState()
    expect(s().applyPreset(USER_ID, gridGraph)).toEqual({ applied: false, missing: [] })
    s().selectTemplate(userTemplate())
    expect(s().applyPreset(USER_ID, gridGraph)).toEqual({ applied: true })
    expect(graph(USER_ID)).toEqual(gridGraph)
})

test('dropTemplate removes a user template graph and its copies, selects the first template and clears the history', () => {
    const s = () => useStudio.getState()
    s().selectTemplate(userTemplate())
    s().newOffsetCopy(USER_ID, 0)
    s().addNode(USER_ID, 'swirly-rings', { x: 0, y: 0 })
    s().dropTemplate('grid')
    expect(graph('grid')).toBe(gridGraph)
    s().dropTemplate(USER_ID)
    expect(s().graphs).not.toHaveProperty(USER_ID)
    expect(s().offsetCopies).not.toHaveProperty(USER_ID)
    expect(s().templateId).toBe(templates[0].id)
    undo()
    expect(s().graphs).not.toHaveProperty(USER_ID)
})

test('the editor height is kept inside its range', () => {
    const s = () => useStudio.getState()
    expect(s().editorOpen).toBe(false)
    expect(s().editorHeight).toBe(280)
    s().setEditorHeight(5000)
    expect(s().editorHeight).toBe(600)
    s().setEditorHeight(10)
    expect(s().editorHeight).toBe(160)
    s().setEditorHeight(Number.NaN)
    expect(s().editorHeight).toBe(160)
    s().setEditorOpen(true)
    expect(s().editorOpen).toBe(true)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('the editor state and user template graphs survive a reload; bad keys and values are dropped', async () => {
    const s = () => useStudio.getState()
    s().selectTemplate(userTemplate())
    s().setParam(USER_ID, 'stride', 0.9)
    s().setEditorOpen(true)
    s().setEditorHeight(400)
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!).state.editorHeight).toBe(400))
    const raw = localStorage.getItem(KEY)!
    resetStudioStore()
    localStorage.setItem(KEY, raw)
    await useStudio.persist.rehydrate()
    expect(s().editorOpen).toBe(true)
    expect(s().editorHeight).toBe(400)
    expect(s().templateId).toBe(USER_ID)
    expect(values(USER_ID).stride).toBe(0.9)

    const swirly = getTemplate('swirly')!.graph
    localStorage.setItem(
        KEY,
        JSON.stringify({
            state: {
                templateId: 'user:x',
                editorOpen: 'yes',
                editorHeight: 5000,
                graphs: { [USER_ID]: swirly, 'user:x': swirly, ['__proto__']: swirly, constructor: swirly },
            },
            version: 2,
        })
    )
    await useStudio.persist.rehydrate()
    expect(s().editorOpen).toBe(false)
    expect(s().editorHeight).toBe(600)
    expect(s().templateId).toBe('grid')
    expect(graph(USER_ID)).toEqual(swirly)
    expect(Object.keys(s().graphs).filter((id) => id.startsWith('user'))).toEqual([USER_ID])
    expect(Object.hasOwn(s().graphs, '__proto__')).toBe(false)
    expect(Object.hasOwn(s().graphs, 'constructor')).toBe(false)
    expect(Object.getPrototypeOf(s().graphs)).toBe(Object.prototype)

    localStorage.setItem(KEY, JSON.stringify({ state: { editorHeight: 'tall' }, version: 2 }))
    await useStudio.persist.rehydrate()
    expect(s().editorHeight).toBe(280)
})

/** The stored state of the Studio in the shape of the build before the split cores. */
function storeOld(templateId: string, old: unknown, offsetCopies?: unknown) {
    localStorage.setItem(
        KEY,
        JSON.stringify({ state: { templateId, graphs: { [templateId]: old }, offsetCopies }, version: 1 })
    )
}
const SPLIT_IDS = ['core', 'core-hidden', 'core-pens', 'core-colours', 'core-bg', 'place', 'plot', 'border']

test('a stored Swirly graph of one core node loads as the 8 nodes of the template, with its values', async () => {
    const old = oldCoreGraph(
        'swirly',
        { stride: 0.8, fillStart: '#123456', pens: [2, 5], rotation: 120 },
        OLD_SWIRLY_PINNED
    )
    storeOld('swirly', old, { swirly: [{ seed: 0.5, pens: { 1: 3 } }] })
    await useStudio.persist.rehydrate()
    const g = graph('swirly')
    expect(g.nodes.map((n) => n.id).sort()).toEqual([...SPLIT_IDS].sort())
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('swirly-rings')
    // rotation is not pinned: its value is kept all the same
    expect(values('swirly')).toMatchObject({ stride: 0.8, fillStart: '#123456', pens: [2, 5], rotation: 120 })
    expect(g.exposed).toContain('core.stride')
    expect(g.exposed).toContain('core-colours.fillStart')
    expect(g.exposed).toContain('core-pens.pens')
    expect(g.exposed).not.toContain('core.rotation')
    expect(g.exposed).not.toContain('core-colours.fillAlphaScale')
    expect(g.exposed).not.toContain('core-colours.strokeAlphaScale')
    expect(toolOf(g).id).toBe('swirly')
    expect(useStudio.getState().offsetCopies.swirly).toEqual([{ seed: 0.5, pens: { 1: 3 } }])
})

test('a stored Squaddle graph of one core node loads as the 8 nodes of the template, with its values', async () => {
    const old = oldCoreGraph('squaddle', { xStride: 0.7, shapes: 7 }, ['xStride', 'shapes', 'pens', 'fillStart'])
    storeOld('squaddle', old)
    await useStudio.persist.rehydrate()
    const g = graph('squaddle')
    expect(g.nodes.map((n) => n.id).sort()).toEqual([...SPLIT_IDS].sort())
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('squaddle-shapes')
    expect(values('squaddle')).toMatchObject({ xStride: 0.7, shapes: 7 })
    expect(g.exposed).toContain('core.xStride')
    expect(g.exposed).toContain('core-colours.fillStart')
    expect(toolOf(g).id).toBe('squaddle')
})

test('a stored Wordy graph keeps the pin and the value of fillAlphaScale', async () => {
    const old = oldCoreGraph('wordy', { text: 'hi', fillAlphaScale: 0.5 }, ['text', 'fillAlphaScale'])
    storeOld('wordy', old)
    await useStudio.persist.rehydrate()
    const g = graph('wordy')
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('wordy-copies')
    expect(g.nodes.find((n) => n.id === 'core-colours')!.params.fillAlphaScale).toBe(0.5)
    expect(g.exposed).toContain('core-colours.fillAlphaScale')
    expect(g.exposed).toContain('core.text')
    expect(toolOf(g).id).toBe('wordy')
})

const ROW_IDS = ['core', 'core-fill', 'core-hidden', 'core-pens', 'core-colours', 'core-bg', 'place', 'plot', 'border']

test('a stored Waves graph of one core node loads as the 11 nodes of the template, with its values', async () => {
    const core = { ...OLD_WAVES_CORE, amplitude: 5, connect: true, fillEnd: '#123456', pens: [2, 5], taper: 0.6 }
    storeOld('waves', oldCoreGraph('waves', core, OLD_WAVES_PINNED))
    await useStudio.persist.rehydrate()
    const g = graph('waves')
    expect(g.nodes.map((n) => n.id).sort()).toEqual([...ROW_IDS, 'core-noise', 'core-connect'].sort())
    expect(g.groups!.map((x) => x.name)).toEqual(['Wave Rows'])
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('wave-lines')
    expect(g.nodes.find((n) => n.id === 'core-colours')!.type).toBe('wave-colours')
    expect(g.nodes.find((n) => n.id === 'core-bg')!.type).toBe('background')
    expect(values('waves')).toMatchObject({ amplitude: 5, connect: true, fillEnd: '#123456', pens: [2, 5] })
    expect(g.exposed).toContain('core.amplitude')
    expect(g.exposed).toContain('core-connect.connect')
    expect(g.exposed).toContain('core-colours.fillEnd')
    expect(g.exposed).toContain('core-pens.pens')
    expect(g.exposed).toContain('core-bg.bgStart')
    // taper is not pinned: the value is kept, the pin stays removed
    expect(values('waves').taper).toBe(0.6)
    expect(g.exposed).not.toContain('core.taper')
    expect(toolOf(g).id).toBe('waves')
})

test('a stored Displace graph of one core node loads as the 13 nodes of the template, with its values', async () => {
    const core = { ...OLD_DISPLACE_CORE, flat: false, background: '#123456', pens: [2, 5], softness: 0.5 }
    storeOld('displace', oldCoreGraph('displace', core, OLD_DISPLACE_PINNED))
    await useStudio.persist.rehydrate()
    const g = graph('displace')
    const noiseIds = ['core-hills', 'core-warp', 'core-freq']
    expect(g.nodes.map((n) => n.id).sort()).toEqual([...ROW_IDS, ...noiseIds, 'core-join'].sort())
    expect(g.groups!.map((x) => x.name)).toEqual(['Displaced Rows'])
    expect(g.nodes.find((n) => n.id === 'core')!.type).toBe('lifted-rows')
    expect(g.nodes.find((n) => n.id === 'core-colours')!.type).toBe('displace-colours')
    expect(g.nodes.find((n) => n.id === 'core-bg')!.type).toBe('plain-background')
    expect(values('displace')).toMatchObject({ flat: false, background: '#123456', pens: [2, 5] })
    expect(g.exposed).toContain('core.flat')
    expect(g.exposed).toContain('core-bg.background')
    expect(g.exposed).toContain('core-colours.fillColor')
    expect(g.exposed).toContain('core-pens.pens')
    // softness is not pinned: the value is kept, the pin stays removed
    expect(values('displace').softness).toBe(0.5)
    expect(g.exposed).not.toContain('core.softness')
    expect(toolOf(g).id).toBe('displace')
})

/** The params that one node of the working graph holds. */
const paramsOf = (id: string, nodeId: string) => graph(id).nodes.find((n) => n.id === nodeId)!.params
const typesOf = (id: string) => Object.fromEntries(graph(id).nodes.map((n) => [n.id, n.type]))

test('a stored Twist graph of one core node loads as the 8 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_TWIST_CORE,
        tilt: -0.3,
        fill: false,
        pens: [2, 5],
        fillEnd: '#123456',
        bgStart: '#222222',
        bulgePhase: 30,
    }
    storeOld('twist', oldCoreGraph('twist', core, OLD_TWIST_PINNED))
    await useStudio.persist.rehydrate()
    const g = graph('twist')
    expect(g.nodes.map((n) => n.id).sort()).toEqual([...SPLIT_IDS].sort())
    expect(typesOf('twist')).toMatchObject({
        core: 'twist-stack',
        'core-hidden': 'hidden-lines',
        'core-pens': 'spread-pens',
        'core-colours': 'twist-colours',
        'core-bg': 'background',
    })
    expect(paramsOf('twist', 'core')).toMatchObject({ tilt: -0.3, fill: false, bulgePhase: 30, shape: 'polygon' })
    expect(paramsOf('twist', 'core-pens')).toEqual({ pens: [2, 5] })
    expect(paramsOf('twist', 'core-colours')).toMatchObject({ fillEnd: '#123456', strokeEnd: '#3a3a3a' })
    expect(paramsOf('twist', 'core-bg')).toMatchObject({ bgStart: '#222222', bgEnd: '#e8e4dc' })
    expect(values('twist')).toMatchObject(core)
    for (const pin of ['core.tilt', 'core.fill', 'core-pens.pens', 'core-colours.fillEnd', 'core-bg.bgStart']) {
        expect(g.exposed).toContain(pin)
    }
    // bulgePhase is not pinned: the value is kept, the pin stays removed
    expect(g.exposed).not.toContain('core.bulgePhase')
    expect(g.exposed).not.toContain('core.pens')
    expect(toolOf(g).id).toBe('twist')
})

test('a stored Orb graph of one core node loads as the 10 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_ORB_CORE,
        slices: 40,
        fill: true,
        pens: [2, 5],
        front: '#123456',
        bgStart: '#222222',
        strokeAlpha: 0.5,
    }
    storeOld('orb', oldCoreGraph('orb', core, OLD_ORB_PINNED))
    await useStudio.persist.rehydrate()
    const g = graph('orb')
    expect(g.nodes.map((n) => n.id).sort()).toEqual([...SPLIT_IDS, 'core-bumps', 'core-freq'].sort())
    expect(g.groups!.map((x) => x.name)).toEqual(['Orb Slices'])
    expect(typesOf('orb')).toMatchObject({
        core: 'ball-slices',
        'core-bumps': 'bumps',
        'core-freq': 'frequency',
        'core-hidden': 'hidden-lines',
        'core-pens': 'spread-pens',
        'core-colours': 'orb-colours',
        'core-bg': 'background',
    })
    expect(paramsOf('orb', 'core')).toMatchObject({ slices: 40, fill: true, lobes: 6 })
    expect(paramsOf('orb', 'core-pens')).toEqual({ pens: [2, 5] })
    expect(paramsOf('orb', 'core-colours')).toMatchObject({ front: '#123456', strokeAlpha: 0.5, back: '#1d3557' })
    expect(paramsOf('orb', 'core-bg')).toMatchObject({ bgStart: '#222222', bgEnd: '#1b2a3a' })
    expect(values('orb')).toMatchObject(core)
    for (const pin of ['core.slices', 'core.fill', 'core-pens.pens', 'core-colours.front', 'core-bg.bgStart']) {
        expect(g.exposed).toContain(pin)
    }
    // strokeAlpha is not pinned: the value is kept, the pin stays removed
    expect(g.exposed).not.toContain('core-colours.strokeAlpha')
    expect(g.exposed).not.toContain('core.strokeAlpha')
    expect(g.exposed).not.toContain('core.front')
    expect(toolOf(g).id).toBe('orb')
})

test('a stored Knot graph of one core node loads as the 8 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_KNOT_CORE,
        lines: 'grid',
        fill: false,
        ringPen: 2,
        lengthPen: 3,
        lightYaw: 10,
        fog: 0.6,
        bgStart: '#222222',
        gridStep: 7,
    }
    storeOld('knot', oldCoreGraph('knot', core, OLD_KNOT_PINNED))
    await useStudio.persist.rehydrate()
    const g = graph('knot')
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours', 'place', 'border', 'plot'].sort()
    )
    expect(typesOf('knot')).toMatchObject({
        core: 'knot-tube',
        'core-hidden': 'hidden-lines',
        'core-pens': 'knot-pens',
        'core-join': 'join-edges',
        'core-colours': 'knot-colours',
    })
    expect(paramsOf('knot', 'core')).toMatchObject({ lines: 'grid', fill: false, lightYaw: 10, gridStep: 7 })
    expect(paramsOf('knot', 'core-pens')).toEqual({ ringPen: 2, lengthPen: 3 })
    expect(paramsOf('knot', 'core-join')).toEqual({})
    expect(paramsOf('knot', 'core-colours')).toMatchObject({ fog: 0.6, bgStart: '#222222', bgEnd: '#231338' })
    expect(values('knot')).toMatchObject(core)
    for (const pin of [
        'core.lines',
        'core.fill',
        'core.lightYaw',
        'core-pens.ringPen',
        'core-pens.lengthPen',
        'core-colours.fog',
        'core-colours.bgStart',
    ]) {
        expect(g.exposed).toContain(pin)
    }
    // gridStep is not pinned: the value is kept, the pin stays removed
    expect(g.exposed).not.toContain('core.gridStep')
    expect(g.exposed).not.toContain('core.fog')
    expect(g.exposed).not.toContain('core.ringPen')
    expect(toolOf(g).id).toBe('knot')
})

test('a stored Fabric graph of one core node loads as the 12 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_FABRIC_CORE,
        fill: false,
        rowPen: 2,
        columnPen: 3,
        sheen: 0.2,
        sheenColor: '#123456',
        bgEnd: '#222222',
        gloss: 30,
    }
    storeOld('fabric', oldCoreGraph('fabric', core, OLD_FABRIC_PINNED))
    await useStudio.persist.rehydrate()
    const g = graph('fabric')
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        [
            ...['core', 'core-folds', 'core-ripples', 'core-bend'],
            ...['core-hidden', 'core-pens', 'core-join', 'core-colours', 'core-bg', 'place', 'border', 'plot'],
        ].sort()
    )
    expect(g.groups!.map((x) => x.name)).toEqual(['Fabric Sheet'])
    expect(typesOf('fabric')).toMatchObject({
        core: 'cloth',
        'core-folds': 'folds',
        'core-ripples': 'ripples',
        'core-bend': 'bend',
        'core-hidden': 'hidden-lines',
        'core-pens': 'fabric-pens',
        'core-join': 'join-edges',
        'core-colours': 'fabric-colours',
        'core-bg': 'background',
    })
    expect(paramsOf('fabric', 'core')).toMatchObject({ fill: false, sheen: 0.2, gloss: 30, lines: 'rows' })
    expect(paramsOf('fabric', 'core-pens')).toEqual({ rowPen: 2, columnPen: 3 })
    expect(paramsOf('fabric', 'core-join')).toEqual({})
    expect(paramsOf('fabric', 'core-colours')).toMatchObject({ sheenColor: '#123456', mid: '#7c1632' })
    expect(paramsOf('fabric', 'core-bg')).toMatchObject({ bgEnd: '#222222', bgStart: '#14040c' })
    expect(values('fabric')).toMatchObject(core)
    for (const pin of [
        'core.fill',
        'core.sheen',
        'core-pens.rowPen',
        'core-pens.columnPen',
        'core-colours.sheenColor',
        'core-bg.bgEnd',
    ]) {
        expect(g.exposed).toContain(pin)
    }
    // gloss is not pinned: the value is kept, the pin stays removed
    expect(g.exposed).not.toContain('core.gloss')
    expect(g.exposed).not.toContain('core.sheenColor')
    expect(g.exposed).not.toContain('core.columnPen')
    expect(toolOf(g).id).toBe('fabric')
})

/** The stored graph with the Plot node in multi pen mode. */
function multiPens(old: ReturnType<typeof oldCoreGraph>) {
    const nodes = old.nodes.map((n) => (n.id === 'plot' ? { ...n, params: { penMode: 'multi', pen: 1 } } : n))
    return { ...old, nodes }
}

/** The line art of the working graph, drawn by its compiled tool from its prepared data. */
async function drawn(id: string) {
    const tool = toolOf(graph(id))
    const ctx = { frame: { w: 200, h: 150 } }
    const data = await tool.prepare!(values(id), ctx)
    return tool.lineArt(values(id), ctx, data)
}

/** The wires and the sorted pins of a graph; `without` is a pin that the graph does not have. */
const structure = (g: Graph, without?: string) => ({
    wires: g.wires,
    exposed: g.exposed.filter((pin) => pin !== without).sort(),
})

test('a stored Grid graph of one core node loads as the nodes and the group of the template, with its values', async () => {
    const core = {
        ...OLD_GRID_CORE,
        xShapes: 40,
        time: 1.5,
        fill: false,
        yStrokeWidth: 0.2,
        rowPen: 2,
        columnPen: 3,
        gridAngle: 45,
        gridEnd: '#123456',
        bgStart: '#222222',
    }
    storeOld('grid', multiPens(oldCoreGraph('grid', core, OLD_GRID_PINNED)))
    await useStudio.persist.rehydrate()
    const g = graph('grid')
    expect(g.nodes.map((n) => n.id)).toEqual(getTemplate('grid')!.graph.nodes.map((n) => n.id))
    expect(g.groups).toEqual(getTemplate('grid')!.graph.groups)
    expect(typesOf('grid')).toMatchObject({
        'core-noise': 'noise',
        'core-octaves': 'octaves',
        'core-freq': 'frequency',
        'core-points': 'grid-points',
        'core-displace': 'displace-points',
        'core-scale': 'scale-points',
        core: 'grid-lines',
        'core-hidden': 'hidden-lines',
        'core-pens': 'fabric-pens',
        'core-join': 'join-edges',
        'core-colours': 'grid-colours',
    })
    expect(paramsOf('grid', 'core')).toMatchObject({ fill: false, yStrokeWidth: 0.2 })
    expect(paramsOf('grid', 'core-points')).toMatchObject({ columns: 40 })
    expect(paramsOf('grid', 'core-noise')).toMatchObject({ time: 1.5 })
    expect(paramsOf('grid', 'core-hidden')).toEqual({})
    expect(paramsOf('grid', 'core-pens')).toEqual({ rowPen: 2, columnPen: 3 })
    expect(paramsOf('grid', 'core-join')).toEqual({})
    expect(paramsOf('grid', 'core-colours')).toMatchObject({ gridAngle: 45, gridEnd: '#123456', bgStart: '#222222' })
    expect(values('grid')).toMatchObject(core)
    for (const pin of [
        'core-points.columns',
        'core.fill',
        'core.yStrokeWidth',
        'core-pens.rowPen',
        'core-pens.columnPen',
        'core-colours.gridEnd',
        'core-colours.bgStart',
    ]) {
        expect(g.exposed).toContain(pin)
    }
    // gridAngle is not pinned: the value is kept, the pin stays removed
    expect(g.exposed).not.toContain('core-colours.gridAngle')
    expect(structure(g)).toEqual(structure(getTemplate('grid')!.graph, 'core-colours.gridAngle'))
    expect(toolOf(g).id).toBe('grid')
    const lines = await drawn('grid')
    expect([...new Set(lines.map((l) => l.pen))].sort()).toEqual([2, 3])
})

test('a stored Ribbon graph of one core node loads as the 7 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_RIBBON_CORE,
        generations: 12,
        front: 'upper',
        pens: [2, 5],
        lineColor: '#123456',
        background: '#222222',
        strokeWidth: 0.4,
    }
    storeOld('river', multiPens(oldCoreGraph('river', core, OLD_RIBBON_PINNED)))
    await useStudio.persist.rehydrate()
    const g = graph('river')
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-drift', 'core-pens', 'core-colours', 'place', 'border', 'plot'].sort()
    )
    expect(g.groups!.map((x) => x.name)).toEqual(['Ribbon Bands'])
    expect(typesOf('river')).toMatchObject({
        core: 'ribbon-lines',
        'core-drift': 'drift',
        'core-pens': 'spread-pens',
        'core-colours': 'ribbon-colours',
    })
    expect(paramsOf('river', 'core')).toMatchObject({ generations: 12, front: 'upper' })
    expect(paramsOf('river', 'core-pens')).toEqual({ pens: [2, 5] })
    expect(paramsOf('river', 'core-colours')).toMatchObject({
        lineColor: '#123456',
        background: '#222222',
        strokeWidth: 0.4,
    })
    expect(values('river')).toMatchObject(core)
    for (const pin of [
        'core.generations',
        'core.front',
        'core-pens.pens',
        'core-colours.lineColor',
        'core-colours.background',
    ]) {
        expect(g.exposed).toContain(pin)
    }
    // strokeWidth is not pinned: the value is kept, the pin stays removed
    expect(g.exposed).not.toContain('core-colours.strokeWidth')
    expect(structure(g)).toEqual(structure(getTemplate('river')!.graph, 'core-colours.strokeWidth'))
    expect(toolOf(g).id).toBe('river')
    const lines = await drawn('river')
    expect([...new Set(lines.map((l) => l.pen))].sort()).toEqual([2, 5])
})

test('the stored state of a user who never left the Grid template loads as the Grid template', async () => {
    // one changed value shows that the stored graph is loaded, not the default of the store
    const core = { ...OLD_GRID_CORE, seed: 0.1234 }
    storeOld('grid', oldCoreGraph('grid', core, Object.keys(OLD_GRID_CORE)))
    await useStudio.persist.rehydrate()
    expect(useStudio.getState().templateId).toBe('grid')
    const g = graph('grid')
    const template = getTemplate('grid')!.graph
    expect(values('grid')).toEqual({ ...valuesOf(template), seed: 0.1234 })
    expect(g.nodes.map((n) => [n.id, n.type, n.x, n.y])).toEqual(template.nodes.map((n) => [n.id, n.type, n.x, n.y]))
    expect(structure(g)).toEqual(structure(template))
    expect(toolOf(g).id).toBe('grid')
    expect((await drawn('grid')).length).toBeGreaterThan(0)
})

/** The template's pins without the two that the stored graph does not have, sorted. */
const pinsWithout = (id: string, removed: readonly string[]) =>
    getTemplate(id)!
        .graph.exposed.filter((pin) => !removed.includes(pin))
        .sort()

test('a stored Text graph of one core node loads as the 6 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_TEXT_CORE,
        heading: 'Hi\nyou',
        rotation: 30,
        bodyLeading: 2,
        headingStyle: 'cross',
        hatchSpacing: 1.2,
        shadow: 3,
        headingPen: 2,
        hatchPen: 3,
        shadowPen: 4,
        bodyPen: 5,
        decorationPen: 6,
        headingColor: '#654321',
        background: '#123456',
    }
    storeOld('text', multiPens(oldUnplacedGraph('text', core, OLD_TEXT_PINNED)))
    await useStudio.persist.rehydrate()
    const g = graph('text')
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-hatch', 'core-pens', 'core-colours', 'border', 'plot'].sort()
    )
    expect(typesOf('text')).toMatchObject({
        core: 'text-blocks',
        'core-hatch': 'hatch',
        'core-pens': 'text-pens',
        'core-colours': 'text-colours',
    })
    expect(paramsOf('text', 'core')).toMatchObject({ heading: 'Hi\nyou', rotation: 30, shadow: 3, bodyLeading: 2 })
    expect(paramsOf('text', 'core-hatch')).toEqual({ headingStyle: 'cross', hatchSpacing: 1.2, hatchAngle: 45 })
    expect(paramsOf('text', 'core-pens')).toEqual({
        headingPen: 2,
        hatchPen: 3,
        shadowPen: 4,
        bodyPen: 5,
        decorationPen: 6,
    })
    expect(paramsOf('text', 'core-colours')).toMatchObject({ headingColor: '#654321', background: '#123456' })
    expect(values('text')).toMatchObject(core)
    expect(g.wires).toEqual(getTemplate('text')!.graph.wires)
    // bodyLeading and bodyPen are not pinned: the values are kept, the pins stay removed
    expect([...g.exposed].sort()).toEqual(pinsWithout('text', ['core.bodyLeading', 'core-pens.bodyPen']))
    expect(toolOf(g).id).toBe('text')
    const lines = await drawn('text')
    expect(lines.length).toBeGreaterThan(0)
    expect([...new Set(lines.map((l) => l.pen))].sort()).toEqual([2, 3, 4, 5, 6])
})

// no `prepare` here: it loads the map from the network
test('a stored City graph of one core node loads as the 6 nodes of the template, with its values', async () => {
    const core = {
        ...OLD_CITY_CORE,
        address: 'Main Street 1',
        zoom: 17.5,
        rotation: 30,
        streetClasses: ['path', 'rail'],
        contourPen: 2,
        streetPen: 3,
        streetHatchPen: 4,
        buildingPen: 5,
        streetColor: '#654321',
        background: '#abcdef',
    }
    storeOld('city', multiPens(oldUnplacedGraph('city', core, OLD_CITY_PINNED)))
    await useStudio.persist.rehydrate()
    const g = graph('city')
    expect(g.nodes.map((n) => n.id).sort()).toEqual(
        ['core', 'core-pens', 'core-colours', 'core-bg', 'border', 'plot'].sort()
    )
    expect(typesOf('city')).toMatchObject({
        core: 'city-map',
        'core-pens': 'city-pens',
        'core-colours': 'city-colours',
        'core-bg': 'plain-background',
    })
    expect(paramsOf('city', 'core')).toMatchObject({
        address: 'Main Street 1',
        zoom: 17.5,
        rotation: 30,
        streetClasses: ['path', 'rail'],
    })
    expect(paramsOf('city', 'core-pens')).toEqual({ contourPen: 2, streetPen: 3, streetHatchPen: 4, buildingPen: 5 })
    expect(paramsOf('city', 'core-colours')).toMatchObject({ streetColor: '#654321' })
    expect(paramsOf('city', 'core-bg')).toEqual({ background: '#abcdef' })
    expect(values('city')).toMatchObject(core)
    expect(g.wires).toEqual(getTemplate('city')!.graph.wires)
    // zoom and buildingPen are not pinned: the values are kept, the pins stay removed
    expect([...g.exposed].sort()).toEqual(pinsWithout('city', ['core.zoom', 'core-pens.buildingPen']))
    expect(toolOf(g).id).toBe('city')
})

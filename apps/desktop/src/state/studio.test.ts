import { defaultParams, defineTool, gridTool, importTool, tools } from '@xpen/tools'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { currentParams, presetParams, resetStudioStore, useStudio } from './studio'

const KEY = 'xpen-studio'

beforeEach(() => {
    localStorage.clear()
    resetStudioStore()
})
afterEach(() => vi.useRealTimers())

const undo = () => useStudio.temporal.getState().undo()

test('defaults to the grid tool, line art, the reachable layout and grid defaults', () => {
    const s = useStudio.getState()
    expect(s.toolId).toBe('grid')
    expect(s.mode).toBe('lineArt')
    expect(s.layout).toBe('reachable')
    expect(currentParams(s)).toEqual(defaultParams(gridTool.params))
    expect(s.params.import).toEqual(defaultParams(importTool.params))
})

test('setMode switches grid to color; import has no color mode', () => {
    useStudio.getState().setMode('color')
    expect(useStudio.getState().mode).toBe('color')
    useStudio.getState().setMode('lineArt')
    useStudio.getState().setTool('import')
    useStudio.getState().setMode('color')
    expect(useStudio.getState().mode).toBe('lineArt')
})

test('setTool to import forces line art; an unknown tool is ignored', () => {
    useStudio.getState().setMode('color')
    useStudio.getState().setTool('import')
    expect(useStudio.getState().toolId).toBe('import')
    expect(useStudio.getState().mode).toBe('lineArt')
    useStudio.getState().setTool('nope')
    expect(useStudio.getState().toolId).toBe('import')
})

test('setLayout switches the layout', () => {
    useStudio.getState().setLayout('sheet')
    expect(useStudio.getState().layout).toBe('sheet')
})

test('setParam sanitizes the value; resetParams restores the defaults', () => {
    useStudio.getState().setParam('grid', 'octaves', 999)
    expect(useStudio.getState().params.grid.octaves).toBe(16)
    useStudio.getState().setParam('grid', 'xShapes', 'x')
    expect(useStudio.getState().params.grid.xShapes).toBe(gridTool.params.xShapes.default)
    useStudio.getState().resetParams('grid')
    expect(useStudio.getState().params.grid).toEqual(defaultParams(gridTool.params))
})

test('setParam then undo restores the previous params', () => {
    useStudio.getState().setParam('grid', 'xShapes', 20)
    expect(useStudio.getState().params.grid.xShapes).toBe(20)
    undo()
    expect(useStudio.getState().params.grid.xShapes).toBe(gridTool.params.xShapes.default)
})

test('setParam calls within 400 ms of each other merge into one undo step', () => {
    vi.useFakeTimers()
    const original = useStudio.getState().params.grid
    useStudio.getState().setParam('grid', 'xShapes', 20)
    vi.advanceTimersByTime(100)
    useStudio.getState().setParam('grid', 'xShapes', 30)
    vi.advanceTimersByTime(100)
    useStudio.getState().setParam('grid', 'xShapes', 40)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    undo()
    expect(useStudio.getState().params.grid).toEqual(original)
})

test('setParam calls more than 400 ms apart are separate undo steps', () => {
    vi.useFakeTimers()
    useStudio.getState().setParam('grid', 'xShapes', 20)
    vi.advanceTimersByTime(500)
    useStudio.getState().setParam('grid', 'xShapes', 30)
    undo()
    expect(useStudio.getState().params.grid.xShapes).toBe(20)
})

test('a gesture is one undo step however long it runs', () => {
    vi.useFakeTimers()
    const { setParam, beginEdit, endEdit } = useStudio.getState()
    const before = useStudio.getState().params.grid.scale
    expect(before).toBe(0.59)
    beginEdit()
    setParam('grid', 'scale', 1)
    vi.advanceTimersByTime(1000)
    setParam('grid', 'scale', 1.2)
    vi.advanceTimersByTime(1000)
    setParam('grid', 'scale', 1.5)
    endEdit()
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
    expect(useStudio.getState().params.grid.scale).toBe(1.5)
    undo()
    expect(useStudio.getState().params.grid.scale).toBe(0.59)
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
    expect(useStudio.getState().params.grid.scale).toBe(1)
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

test('tool, mode and layout changes are not undo steps', () => {
    useStudio.getState().setTool('import')
    useStudio.getState().setLayout('sheet')
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('rehydrating corrupt storage sanitizes params and falls back to the first tool', async () => {
    localStorage.setItem(
        KEY,
        JSON.stringify({ state: { toolId: 'gone', params: { grid: { xShapes: 'x', octaves: 999 } } }, version: 1 })
    )
    await useStudio.persist.rehydrate()
    const s = useStudio.getState()
    expect(s.toolId).toBe('grid')
    expect(s.mode).toBe('lineArt')
    expect(s.layout).toBe('reachable')
    expect(s.params.grid.xShapes).toBe(gridTool.params.xShapes.default)
    expect(s.params.grid.octaves).toBe(16)
    expect(s.params.import).toEqual(defaultParams(importTool.params))
    expect(useStudio.temporal.getState().pastStates).toHaveLength(0)
})

test('rehydrating keeps valid stored values', async () => {
    localStorage.setItem(
        KEY,
        JSON.stringify({
            state: { toolId: 'import', mode: 'lineArt', layout: 'sheet', params: { import: { fit: 'actual' } } },
            version: 1,
        })
    )
    await useStudio.persist.rehydrate()
    const s = useStudio.getState()
    expect(s.toolId).toBe('import')
    expect(s.layout).toBe('sheet')
    expect(s.params.import.fit).toBe('actual')
})

test('a file param is never written to storage', async () => {
    useStudio.getState().setParam('import', 'file', { name: 'secret.svg', text: '<svg>secret</svg>' })
    useStudio.getState().setParam('import', 'fit', 'actual')
    expect(useStudio.getState().params.import.file).toEqual({ name: 'secret.svg', text: '<svg>secret</svg>' })
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('actual'))
    const raw = localStorage.getItem(KEY)!
    expect(raw).not.toContain('secret')
    expect(JSON.parse(raw).state.params.import).not.toHaveProperty('file')
})

test('an image param is stored in memory but persisted as null', async () => {
    const fake = defineTool({
        id: 'imgtool',
        name: 'Img',
        params: { img: { kind: 'image', label: 'Image' }, n: { kind: 'seed', label: 'S', default: 0.5 } },
        lineArt: () => [],
    })
    tools.push(fake)
    try {
        resetStudioStore()
        const image = { id: 'i', name: 'secret.png', width: 1, height: 1, pixels: new Uint8ClampedArray(4) }
        useStudio.getState().setParam('imgtool', 'img', image)
        useStudio.getState().setParam('imgtool', 'n', 0.25)
        expect(useStudio.getState().params.imgtool.img).toBe(image)
        useStudio.getState().setParam('imgtool', 'img', { id: 'bad' } as never)
        expect(useStudio.getState().params.imgtool.img).toBeNull()
        useStudio.getState().setParam('imgtool', 'img', image)
        await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain('0.25'))
        const raw = localStorage.getItem(KEY)!
        expect(raw).not.toContain('secret')
        expect(JSON.parse(raw).state.params.imgtool.img).toBeNull()
    } finally {
        tools.splice(tools.indexOf(fake), 1)
        resetStudioStore()
    }
})

// a tool with an image param, registered only for the tests that need one
const photoTool = defineTool({
    id: 'photo',
    name: 'Photo',
    params: {
        image: { kind: 'image', label: 'Image' },
        brightness: { kind: 'number', label: 'Brightness', min: 0, max: 1, step: 0.01, default: 0.5 },
        gamma: { kind: 'number', label: 'Gamma', min: 0.1, max: 4, step: 0.01, default: 1 },
    },
    lineArt: () => [],
})

function withPhotoTool(run: () => void) {
    tools.push(photoTool)
    try {
        resetStudioStore()
        run()
    } finally {
        tools.splice(tools.indexOf(photoTool), 1)
        resetStudioStore()
    }
}

test('presetParams drops image and file params', () => {
    withPhotoTool(() => {
        expect(presetParams('photo', { image: null, brightness: 0.5 })).toEqual({ brightness: 0.5 })
        expect(presetParams('import', { file: null, fit: 'actual' })).toEqual({ fit: 'actual' })
    })
})

test('applyPreset clamps, defaults the rest, keeps the image, drops unknown keys, and is one undo step', () => {
    withPhotoTool(() => {
        const image = { id: 'i', name: 'i.png', width: 1, height: 1, pixels: new Uint8ClampedArray(4) }
        useStudio.getState().setParam('photo', 'image', image)
        useStudio.getState().setParam('photo', 'gamma', 2)
        useStudio.temporal.getState().clear()
        const before = useStudio.getState().params.photo
        useStudio.getState().applyPreset('photo', { brightness: 99, nope: 1, image: null })
        const after = useStudio.getState().params.photo
        const defaults = defaultParams(photoTool.params)
        expect(after.brightness).toBe(1)
        expect(after.image).toBe(image)
        expect(after).not.toHaveProperty('nope')
        expect({ ...after, brightness: 0, image: null }).toEqual({ ...defaults, brightness: 0, image: null })
        undo()
        expect(useStudio.getState().params.photo).toBe(before)
    })
})

test('applyPreset on Import keeps the file and its layer pens', () => {
    const file = { name: 'a.svg', text: '<svg/>' }
    useStudio.getState().setParam('import', 'file', file as never)
    useStudio.getState().setParam('import', 'layerPens', { a: 3 })
    useStudio.getState().applyPreset('import', { layerPens: { a: 5 }, fit: 'actual' })
    const after = useStudio.getState().params.import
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

test('applyPreset: no offset keeps the copies; an offset with none removes them; bad entries are dropped', () => {
    const s = () => useStudio.getState()
    s().newOffsetCopy('grid', 0)
    const before = s().offsetCopies.grid
    s().applyPreset('grid', {})
    expect(s().offsetCopies.grid).toBe(before)
    s().applyPreset('grid', {}, { copies: [], strength: 30 })
    expect(s().offsetCopies.grid).toBeUndefined()
    expect(s().offsetStrength).toBe(30)
    s().applyPreset(
        'grid',
        {},
        {
            copies: [
                { seed: 0.5, pens: { 1: 3, 9: 2, 2: 'x', 4: 0 } },
                { seed: 2, pens: {} },
                'junk',
                { seed: 0.1, pens: null },
                { seed: 0.2, pens: {} },
                { seed: 0.3, pens: {} },
            ],
            strength: 500,
        }
    )
    expect(s().offsetCopies.grid).toEqual([
        { seed: 0.5, pens: { 1: 3 } },
        { seed: 0.1, pens: {} },
        { seed: 0.2, pens: {} },
    ])
    expect(s().offsetStrength).toBe(100)
    s().applyPreset('grid', {}, { copies: 'no', strength: 20 }) // unusable: copies and strength stay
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

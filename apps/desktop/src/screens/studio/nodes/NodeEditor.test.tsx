import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addNode, groupItems, nodeTypes, toolOf, valuesOf, type Graph, type GraphGroup } from '@xpen/tools'
import { useCallback, useEffect, useState } from 'react'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { currentGraph, resetStudioStore, useStudio } from '../../../state/studio'
import { inView } from './flow-model'
import NodeEditor from './NodeEditor'

// jsdom has no layout: the library's nodes stay without a size, but they are in the document and take keys and clicks.
vi.stubGlobal(
    'ResizeObserver',
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    }
)

let view: { open: string | null; selected: string | null }

function Editor({ start }: { start: string | null }) {
    const graph = useStudio(currentGraph)
    const [open, setOpen] = useState(start)
    const [selected, setSelected] = useState<string | null>(null)
    useEffect(() => {
        view = { open, selected }
    })
    const onOpen = useCallback((id: string | null) => {
        setOpen(id)
        setSelected(null)
    }, [])
    return (
        <NodeEditor
            templateId="grid"
            graph={graph}
            selected={selected}
            onSelect={setSelected}
            open={open}
            onOpen={onOpen}
        />
    )
}

const item = (id: string) => screen.getByTestId(`rf__node-${id}`)
const key = (name: string) => userEvent.keyboard(`{${name}}`)

beforeEach(() => {
    resetStudioStore()
    // g1 is in core-group
    const s = useStudio.getState()
    useStudio.setState({
        graphs: { ...s.graphs, grid: groupItems(s.graphs.grid, ['core-noise', 'core-octaves']) },
    })
})

// the sizes that some tests give the editor
afterEach(() => vi.restoreAllMocks())

test('Enter opens the group with the focus, Escape goes up one level at a time', async () => {
    render(<Editor start={null} />)
    act(() => item('core-hidden').focus())
    await key('Enter')
    expect(view).toEqual({ open: null, selected: 'core-hidden' })

    act(() => item('core-group').focus())
    await key('Enter')
    expect(view).toEqual({ open: 'core-group', selected: null })
    act(() => item('g1').focus())
    await key('Enter')
    expect(view).toEqual({ open: 'g1', selected: null })

    await key('Escape')
    expect(view.open).toBe('core-group')
    await key('Escape')
    expect(view.open).toBeNull()
})

test('a double-click opens a group and nothing else', () => {
    render(<Editor start={null} />)
    fireEvent.doubleClick(item('core-hidden'))
    expect(view.open).toBeNull()
    fireEvent.doubleClick(item('core-group'))
    expect(view.open).toBe('core-group')
})

test('Escape in the add menu, in a text field or outside the editor stays in the group', async () => {
    render(
        <>
            <button>Elsewhere</button>
            <Editor start="core-group" />
        </>
    )
    const add = screen.getByRole('button', { name: 'Add node' })
    await userEvent.click(add)
    await key('Escape')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(add).toHaveFocus()
    // the menu is open, but the focus is on its button or on a node
    for (const other of [add, item('core-freq')]) {
        await userEvent.click(add)
        act(() => other.focus())
        await key('Escape')
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(view.open).toBe('core-group')
    }

    await userEvent.click(screen.getByRole('button', { name: 'Save as template…' }))
    await key('Escape')
    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus())
    await key('Escape')
    expect(view.open).toBe('core-group')

    act(() => add.focus())
    await key('Escape')
    expect(view.open).toBeNull()
})

test('a new node goes into the open group and is selected', async () => {
    render(<Editor start="core-group" />)
    const before = currentGraph(useStudio.getState()).nodes.length
    await userEvent.click(screen.getByRole('button', { name: 'Add node' }))
    await userEvent.click(screen.getByRole('button', { name: 'Noise' }))
    const added = currentGraph(useStudio.getState()).nodes.at(-1)!
    expect(added).toMatchObject({ type: 'noise', group: 'core-group' })
    expect(view).toEqual({ open: 'core-group', selected: added.id })
    // the menu is gone, the shortcuts still work
    shortcut('d')
    expect(currentGraph(useStudio.getState()).nodes).toHaveLength(before + 2)
})

test('a Warped Grid from the menu is one selected group, in view', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(220)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(280)
    // a column of items with no room between them, and no room beside it: the free place is below the view
    const column = ['core-group', 'core-hidden', 'core-pens', 'core-join']
    useStudio.getState().moveNodes(
        'grid',
        column.map((id, i) => ({ id, x: 0, y: 60 * i }))
    )
    render(<Editor start={null} />)
    const viewport = () => document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform
    const before = viewport()
    await userEvent.click(button('Add node'))
    await userEvent.click(button('Warped Grid'))
    expect(view).toEqual({ open: null, selected: 'n1-group' })
    await waitFor(() => expect(picked()).toEqual(['n1-group']))
    expect(viewport()).not.toBe(before)
})

test('the only input of a node shows its label when it is a number', () => {
    useStudio.getState().showSocket('grid', 'core-noise', 'time', true)
    render(<Editor start="g1" />)
    expect(item('core-noise')).toHaveTextContent('Time')
    expect(item('core-octaves')).not.toHaveTextContent('Field')
})

test('the delete key on a group removes its content in one undo step', async () => {
    render(<Editor start="core-group" />)
    const before = currentGraph(useStudio.getState())
    const steps = useStudio.temporal.getState().pastStates.length
    act(() => item('g1').focus())
    fireEvent.click(item('g1'))
    await waitFor(() => expect(view.selected).toBe('g1'))
    await key('Delete')
    await waitFor(() => expect(screen.queryByTestId('rf__node-g1')).toBeNull())
    const graph = currentGraph(useStudio.getState())
    expect(graph.nodes.some((n) => ['core-noise', 'core-octaves'].includes(n.id))).toBe(false)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(steps + 1)
    act(() => useStudio.temporal.getState().undo())
    expect(currentGraph(useStudio.getState())).toEqual(before)
})

test('arrow keys move a group like a node', async () => {
    render(<Editor start={null} />)
    const x = () => currentGraph(useStudio.getState()).groups!.find((g) => g.id === 'core-group')!.x
    const before = x()
    fireEvent.click(item('core-group'))
    await waitFor(() => expect(view.selected).toBe('core-group'))
    act(() => item('core-group').focus())
    await key('ArrowRight')
    expect(x()).toBe(before + 5)
})

/** The props that React last gave to the library's element of each item: a new object for each render of the item. */
function itemProps() {
    return screen.getAllByTestId(/^rf__node-/).map((element) => {
        const key = Object.keys(element).find((k) => k.startsWith('__reactProps$'))
        expect(key).toBeDefined()
        return (element as unknown as Record<string, unknown>)[key!]
    })
}

test('a param change renders no item again', () => {
    render(<Editor start={null} />)
    const before = itemProps()
    expect(before).toHaveLength(8)
    const again = () => itemProps().filter((p, i) => p !== before[i]).length
    for (const value of [20, 21, 22]) {
        act(() => useStudio.getState().setParam('grid', 'xShapes', value))
        expect(again()).toBe(0)
    }
    // the count does see a render: this item moves
    act(() => useStudio.getState().moveNodes('grid', [{ id: 'plot', x: 5, y: 5 }]))
    expect(again()).toBe(1)
})

test('the name of a template to save stays when the level changes', async () => {
    render(<Editor start="core-group" />)
    await userEvent.click(screen.getByRole('button', { name: 'Save as template…' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Template name' }), 'Hills')
    await userEvent.click(screen.getByRole('button', { name: 'Grid' }))
    expect(view.open).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Template name' })).toHaveValue('Hills')
})

/** Selects items as the user does: a click, and clicks with the multi-selection key. */
async function pick(...ids: string[]) {
    const user = userEvent.setup()
    fireEvent.click(item(ids[0]))
    await user.keyboard('{Control>}')
    for (const id of ids.slice(1)) fireEvent.click(item(id))
    await user.keyboard('{/Control}')
    await waitFor(() => expect(picked()).toEqual([...ids].sort()))
    act(() => item(ids[0]).focus())
}
const picked = () =>
    screen
        .getAllByTestId(/^rf__node-/)
        .filter((e) => e.classList.contains('selected'))
        .map((e) => e.getAttribute('data-id'))
        .sort()
const steps = () => useStudio.temporal.getState().pastStates.length
const button = (name: string) => screen.getByRole('button', { name })
/** Sends the key to the element with the focus; false when the editor keeps it from the browser. */
const shortcut = (name: string, more: object = {}) =>
    fireEvent.keyDown(document.activeElement!, { key: name, metaKey: true, ...more })

test('the shortcuts group, duplicate and dissolve, one after the other, and select what they made', async () => {
    render(<Editor start={null} />)
    const before = steps()
    await pick('core-hidden', 'core-pens')
    expect(view.selected).toBeNull()

    shortcut('g')
    await waitFor(() => expect(picked()).toEqual(['g2']))
    expect(view.selected).toBe('g2')

    shortcut('d')
    await waitFor(() => expect(picked()).toEqual(['g3']))
    expect(view.selected).toBe('g3')

    shortcut('G', { shiftKey: true })
    await waitFor(() => expect(picked()).toHaveLength(2))
    expect(view.selected).toBeNull()
    const copies = picked()
    expect(currentGraph(useStudio.getState()).groups!.map((g) => g.id)).toEqual(['core-group', 'g1', 'g2'])

    shortcut('d')
    await waitFor(() => expect(picked()).not.toEqual(copies))
    expect(picked()).toHaveLength(2)
    expect(steps()).toBe(before + 4)
})

test('a new group in an open group stays on that level', async () => {
    render(<Editor start="core-group" />)
    await pick('core-freq', 'g1')
    await userEvent.click(button('Group'))
    await waitFor(() => expect(picked()).toEqual(['g2']))
    expect(view).toEqual({ open: 'core-group', selected: 'g2' })
    expect(currentGraph(useStudio.getState()).groups!.find((g) => g.id === 'g2')!.parent).toBe('core-group')
})

test('a button is disabled when its action does nothing', async () => {
    render(<Editor start={null} />)
    const enabled = () => ['Group', 'Ungroup', 'Duplicate'].filter((b) => !(button(b) as HTMLButtonElement).disabled)
    expect(enabled()).toEqual([])
    await pick('core-group')
    expect(enabled()).toEqual(['Group', 'Ungroup', 'Duplicate'])
    await pick('plot')
    expect(enabled()).toEqual([])
    await pick('plot', 'core-group')
    expect(enabled()).toEqual(['Duplicate'])
})

test('the shortcuts belong to the editor: not in a text field, the add menu or elsewhere, and no repeat', async () => {
    render(
        <>
            <button>Elsewhere</button>
            <Editor start={null} />
        </>
    )
    const before = steps()
    // nothing is selected: the browser must not take the key either
    act(() => item('plot').focus())
    for (const name of ['g', 'd']) expect(shortcut(name)).toBe(false)
    expect(shortcut('g', { altKey: true })).toBe(true)

    await pick('core-hidden')
    expect(shortcut('d', { repeat: true })).toBe(false)
    act(() => button('Elsewhere').focus())
    expect(shortcut('d')).toBe(true)
    await userEvent.click(button('Add node'))
    expect(shortcut('d')).toBe(true)
    act(() => button('Noise').focus())
    expect(shortcut('d')).toBe(true)
    await key('Escape')
    await userEvent.click(button('Save as template…'))
    expect(shortcut('d')).toBe(true)
    expect(steps()).toBe(before)
})

test.each([
    { place: 'behind the zoom buttons', x: 10, moves: true },
    { place: 'between the two', x: 400, moves: false },
    { place: 'behind the minimap', x: 630, moves: true },
])('a copy at the bottom of the view, $place: the view moves: $moves', async ({ x, moves }) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
    // the copy goes below its original, and ends 6 px above the bottom
    useStudio.getState().moveNodes('grid', [{ id: 'core-hidden', x, y: 290 }])
    render(<Editor start={null} />)
    const viewport = () => document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform
    const before = viewport()
    await pick('core-hidden')
    shortcut('d')
    await waitFor(() => expect(picked()).toEqual(['n1']))
    expect(viewport() !== before).toBe(moves)
})

test.each([
    { names: ['Noise', 'Wave'], height: 32 },
    // two inputs with a row each: both fit only at a smaller zoom
    { names: ['Math', 'Math'], height: 76 },
    // more than the view has places for
    { names: Array(9).fill('Math'), height: 76 },
])('nodes added one after the other stay clear of the toolbar in a low editor: $names', async ({ names, height }) => {
    const size = { width: 800, height: 280 }
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(size.width)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(size.height)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 280))
    render(<Editor start="core-group" />)
    for (const name of names) {
        await userEvent.click(button('Add node'))
        await userEvent.click(button(name))
    }
    const { transform } = document.querySelector<HTMLElement>('.react-flow__viewport')!.style
    // no y when it is 0
    const [, y, zoom] = /translate\([^,]+?(?:, ?(.+)px)?\) scale\((.+)\)/.exec(transform)!.map((n) => Number(n ?? 0))
    const tops = currentGraph(useStudio.getState())
        .nodes.slice(-names.length)
        .map((n) => n.y * zoom + y)
    // the buttons and the path of the group end above 84 px
    for (const top of tops) expect(top).toBeGreaterThanOrEqual(84)
    expect(Math.max(...tops) + height * zoom).toBeLessThanOrEqual(size.height)
})

test('a number wire keeps the drawing, in one undo step', () => {
    const s = useStudio.getState()
    s.addNode('grid', 'number', { x: 0, y: 0 })
    const before = steps()
    const drawn = () => {
        const g = currentGraph(useStudio.getState())
        return toolOf(g).resolve(valuesOf(g)).time
    }
    const time = drawn()
    s.connect('grid', { from: 'n1', to: 'core-noise', input: 'time' })
    expect(drawn()).toBe(time)
    expect(steps()).toBe(before + 1)
})

test('new nodes go to free places in view, and the view does not move', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
    render(<Editor start="core-group" />)
    const { transform } = document.querySelector<HTMLElement>('.react-flow__viewport')!.style
    for (let i = 0; i < 4; i++) {
        await userEvent.click(button('Add node'))
        await userEvent.click(button('Math'))
    }
    expect(document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform).toBe(transform)
    const places = currentGraph(useStudio.getState())
        .nodes.slice(-4)
        .map((n) => `${n.x} ${n.y}`)
    expect(new Set(places).size).toBe(4)
})

test('Duplicate at the right edge of a low editor keeps the other nodes in view', async () => {
    const [width, height] = [700, 200]
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height)
    const row = ['core-hidden', 'core-pens', 'core-join']
    useStudio.getState().moveNodes(
        'grid',
        currentGraph(useStudio.getState()).nodes.map((n) =>
            row.includes(n.id) ? { id: n.id, x: 50 + 220 * row.indexOf(n.id), y: 100 } : { id: n.id, x: n.x, y: 2000 }
        )
    )
    render(<Editor start={null} />)
    await pick('core-join')
    shortcut('d')
    await waitFor(() => expect(picked()).toEqual(['n1']))
    const { transform } = document.querySelector<HTMLElement>('.react-flow__viewport')!.style
    const [, x, y, zoom] = /translate\(([^,]+?)px(?:, ?(.+)px)?\) scale\((.+)\)/
        .exec(transform)!
        .map((n) => Number(n ?? 0))
    for (const n of currentGraph(useStudio.getState()).nodes.filter((n) => [...row, 'n1'].includes(n.id))) {
        const box = { x: n.x, y: n.y, right: n.x + 200, bottom: n.y + 32 }
        expect(inView(box, { x, y, zoom, width, height, top: 52 }), n.id).toBe(true)
    }
})

/** Changes the graph without a check: the edits themselves stop at the limits. */
function setGraph(change: (graph: Graph) => Graph) {
    useStudio.setState((s) => ({ graphs: { ...s.graphs, grid: change(s.graphs.grid) } }))
}
/** Nodes in a group of their own, so that the open level stays small. */
const store: GraphGroup = { id: 'store', name: 'Store', x: 900, y: 900, inputs: [], outputs: [] }

test('no room for copies: the button and the key say why, until the next key or click', async () => {
    setGraph((g) => {
        const noise = g.nodes.find((n) => n.id === 'core-noise')!
        const more = Array.from({ length: 200 - g.nodes.length }, (_, i) => ({ ...noise, id: `s${i}`, group: 'store' }))
        return { ...g, nodes: [...g.nodes, ...more], groups: [...g.groups!, store] }
    })
    render(<Editor start={null} />)
    const before = currentGraph(useStudio.getState())
    // refused at any size: no reason
    await pick('plot')
    expect(button('Duplicate')).not.toHaveAccessibleDescription(/nodes/)
    shortcut('d')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    const reason = 'Too many nodes for one graph. Delete nodes first.'
    await pick('core-hidden')
    expect(button('Duplicate')).toBeDisabled()
    expect(button('Duplicate')).toHaveAccessibleDescription(reason)
    expect(button('Group')).toBeEnabled()
    shortcut('d')
    expect(screen.getByRole('status')).toHaveTextContent(reason)
    // a second refusal is a new text for a screen reader
    const said = screen.getByRole('status').firstChild
    shortcut('d')
    expect(screen.getByRole('status')).toHaveTextContent(reason)
    expect(screen.getByRole('status').firstChild).not.toBe(said)
    // the key is still down
    shortcut('d', { repeat: true })
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
    fireEvent.pointerDown(item('plot'))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    shortcut('d')
    await key('ArrowRight')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(currentGraph(useStudio.getState()).nodes).toHaveLength(before.nodes.length)
})

test('the reason goes away when the graph changes outside the editor', async () => {
    const free = Array.from({ length: 1999 }, (_, i) => `x.p${i}`)
    setGraph((g) => ({ ...g, exposed: ['core-hidden.x', ...free] }))
    render(<Editor start={null} />)
    await pick('core-hidden')
    shortcut('d')
    expect(screen.getByRole('status')).toHaveTextContent('Too many pinned parameters. Unpin some first.')
    act(() => useStudio.getState().setExposed('grid', ['core-hidden.x', 'x.p0'], false))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(button('Duplicate')).toBeEnabled()

    act(() => useStudio.temporal.getState().undo())
    shortcut('d')
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
    act(() => useStudio.temporal.getState().redo())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    // the graph of the refusal is back, but nobody tried it again
    act(() => useStudio.temporal.getState().undo())
    expect(button('Duplicate')).toBeDisabled()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('no room for a group: the button and the key say why', async () => {
    setGraph((g) => ({
        ...g,
        groups: [
            ...g.groups!,
            store,
            ...Array.from({ length: 97 }, (_, i) => ({ ...store, id: `e${i}`, parent: 'store' })),
        ],
    }))
    render(<Editor start={null} />)
    const reason = 'Too many groups for one graph. Ungroup some first.'
    await pick('core-hidden')
    expect(button('Group')).toBeDisabled()
    expect(button('Group')).toHaveAccessibleDescription(reason)
    expect(button('Duplicate')).toBeEnabled()
    shortcut('g')
    expect(screen.getByRole('status')).toHaveTextContent(reason)
})

/** A graph with `count` wires; at the top level a Number `n1` and Wave Lines `n2` with free number sockets. */
function wireUp(count: number) {
    const params = nodeTypes.get('wave-lines')!.params
    const inputs = Object.keys(params).filter((k) => params[k].kind === 'number')
    setGraph((g) => {
        const at = { x: 0, y: 0 }
        const two = addNode(addNode(g, 'number', at), 'wave-lines', at)
        const [number, lines] = two.nodes.slice(-2)
        const rows = Array.from({ length: Math.ceil(count / inputs.length) }, (_, i) => `r${i}`)
        const wires = rows.flatMap((to) => inputs.map((input) => ({ from: 'a', to, input })))
        return {
            ...two,
            nodes: [
                ...two.nodes.slice(0, -1),
                { ...lines, sockets: inputs.slice(0, 2) },
                { ...number, id: 'a', group: 'store' },
                ...rows.map((id) => ({ ...lines, id, group: 'store' })),
            ],
            wires: [...two.wires, ...wires.slice(0, count - two.wires.length)],
            groups: [...two.groups!, store],
        }
    })
    return inputs
}
/** jsdom has no layout: the test says which element is below the pointer, for this test only. */
function stubBelow(below: () => Element | null) {
    Object.assign(document, { elementFromPoint: below })
    onTestFinished(() => void Reflect.deleteProperty(document, 'elementFromPoint'))
}
const handle = (node: string, id: string) =>
    item(node).querySelector<HTMLElement>(`.react-flow__handle[data-handleid="${id}"]`)!

test('a wire by two clicks over the limit says why; a wrong wire and a click beside it do not', () => {
    // the library then takes the clicked socket
    stubBelow(() => null)
    const [first, second] = wireUp(1999)
    render(<Editor start={null} />)
    const wires = () => currentGraph(useStudio.getState()).wires.length
    const click = (element: Element) => {
        fireEvent.pointerDown(element)
        fireEvent.click(element)
    }
    click(handle('n1', 'out'))
    click(handle('n2', first))
    expect(wires()).toBe(2000)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    click(handle('n1', 'out'))
    click(handle('n2', second))
    expect(wires()).toBe(2000)
    expect(screen.getByRole('status')).toHaveTextContent('Too many wires for one graph. Delete wires first.')

    click(handle('n1', 'out'))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    click(document.querySelector('.react-flow__pane')!)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    // Number into a socket for shapes
    click(handle('n1', 'out'))
    click(handle('core-hidden', 'shapes'))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('a wire by a drag over the limit says why, only when it ends on the socket', async () => {
    // Enough layout for a drag: the library measures the items, and the test says which socket is below the pointer.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30)
    const plain = ResizeObserver
    onTestFinished(() => {
        vi.unstubAllGlobals()
        vi.stubGlobal('ResizeObserver', plain)
    })
    vi.stubGlobal(
        'DOMMatrixReadOnly',
        class {
            m22 = 1
        }
    )
    vi.stubGlobal(
        'ResizeObserver',
        class {
            constructor(private report: (entries: { target: Element }[]) => void) {}
            observe(target: Element) {
                queueMicrotask(() => this.report([{ target }]))
            }
            unobserve() {}
            disconnect() {}
        }
    )
    let below: Element | null = null
    stubBelow(() => below)
    const [first] = wireUp(2000)
    render(<Editor start={null} />)
    await act(async () => {})
    const drag = (from: Element, ...over: (Element | null)[]) => {
        fireEvent.pointerDown(from)
        fireEvent.mouseDown(from, { button: 0, clientX: 0, clientY: 0 })
        for (const [i, element] of over.entries()) {
            below = element
            fireEvent.mouseMove(document, { clientX: 5000 + 50 * i, clientY: 5000 })
        }
        fireEvent.mouseUp(document)
    }
    const number = handle('n1', 'out')
    drag(number, handle('n2', first))
    expect(screen.getByRole('status')).toHaveTextContent('Too many wires for one graph. Delete wires first.')
    // the other way round
    drag(handle('n2', first), number)
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
    // over the socket, but to a free place or to an output
    drag(number, handle('n2', first), null)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    drag(number, handle('n2', first), handle('core-hidden', 'out'))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

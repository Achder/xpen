import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { groupItems } from '@xpen/tools'
import { useEffect, useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { currentGraph, resetStudioStore, useStudio } from '../../../state/studio'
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
    return (
        <NodeEditor
            templateId="grid"
            graph={graph}
            selected={selected}
            onSelect={setSelected}
            open={open}
            onOpen={(id) => {
                setOpen(id)
                setSelected(null)
            }}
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
    // the menu is open, but its button has the focus
    await userEvent.click(add)
    act(() => add.focus())
    await key('Escape')
    expect(screen.queryByRole('dialog')).toBeNull()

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
    await userEvent.click(screen.getByRole('button', { name: 'Add node' }))
    await userEvent.click(screen.getByRole('button', { name: 'Noise' }))
    const added = currentGraph(useStudio.getState()).nodes.at(-1)!
    expect(added).toMatchObject({ type: 'noise', group: 'core-group' })
    expect(view).toEqual({ open: 'core-group', selected: added.id })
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

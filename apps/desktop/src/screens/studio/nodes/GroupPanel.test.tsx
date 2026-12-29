import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { currentGraph, resetStudioStore, useStudio } from '../../../state/studio'
import { GroupName, ShowOnGroup } from './GroupPanel'

beforeEach(() => resetStudioStore())

const graph = () => currentGraph(useStudio.getState())
const steps = () => useStudio.temporal.getState().pastStates.length
const group = (id: string) => graph().groups!.find((g) => g.id === id)!

function Name({ id }: { id: string }) {
    const g = useStudio(currentGraph).groups!.find((x) => x.id === id)!
    return <GroupName templateId="grid" group={g} />
}
function Sockets({ open, item }: { open: string; item: string }) {
    return <ShowOnGroup templateId="grid" graph={useStudio(currentGraph)} open={open} item={item} />
}

test('keeps the old name for Escape and for an empty name', async () => {
    render(<Name id="core-group" />)
    const field = screen.getByRole('textbox', { name: 'Group name' })
    await userEvent.clear(field)
    await userEvent.type(field, 'Hills{Escape}')
    expect(field).toHaveValue('Warped Grid')
    await userEvent.tab()
    await userEvent.clear(field)
    await userEvent.type(field, '  {Enter}')
    expect(field).toHaveValue('Warped Grid')
    expect(steps()).toBe(0)

    await userEvent.clear(field)
    await userEvent.type(field, 'Hills{Enter}')
    expect(group('core-group').name).toBe('Hills')
    await userEvent.type(field, ' 2')
    await userEvent.tab()
    expect(group('core-group').name).toBe('Hills 2')
    expect(steps()).toBe(2)
})

test('another group does not get the name that was typed for the first one', async () => {
    useStudio.getState().groupItems('grid', ['core-pens'])
    const { rerender } = render(<Name id="core-group" />)
    await userEvent.type(screen.getByRole('textbox'), ' x')
    rerender(<Name id="g1" />)
    expect(screen.getByRole('textbox')).toHaveValue('Group')
    await userEvent.click(screen.getByRole('textbox'))
    await userEvent.tab()
    expect(['core-group', 'g1'].map((id) => group(id).name)).toEqual(['Warped Grid', 'Group'])
})

test('a socket with a crossing wire cannot be hidden', async () => {
    // Grid Lines is wired to Hidden Lines outside the group; its input is wired inside
    render(<Sockets open="core-group" item="core" />)
    const output = screen.getByRole('checkbox', { name: /^Output/ })
    expect(output).toBeChecked()
    expect(output).toBeDisabled()

    const input = screen.getAllByRole('checkbox').find((c) => c !== output)!
    expect(input).not.toBeChecked()
    await userEvent.click(input)
    expect(input).toBeChecked()
    expect(group('core-group').inputs).toEqual([{ node: 'core', input: expect.any(String) }])
    await userEvent.click(input)
    expect(input).not.toBeChecked()
    expect(group('core-group').inputs).toEqual([])
})

test('the socket of a number param shows on the group; with a wire from outside it stays', async () => {
    const s = useStudio.getState()
    s.showSocket('grid', 'core-points', 'columns', true)
    render(<Sockets open="core-group" item="core-points" />)
    const columns = () => screen.getByRole('checkbox', { name: /^x - Shapes/ })
    expect(columns()).not.toBeChecked()
    await userEvent.click(columns())
    expect(columns()).toBeChecked()
    expect(group('core-group').inputs).toEqual([{ node: 'core-points', input: 'columns' }])
    act(() => {
        s.addNode('grid', 'number', { x: 0, y: 0 })
        s.connect('grid', { from: 'n1', to: 'core-points', input: 'columns' })
    })
    expect(columns()).toBeChecked()
    expect(columns()).toBeDisabled()
})

test('a socket that the inner group hides now can still be taken from the open one', async () => {
    const s = useStudio.getState()
    s.groupItems('grid', ['core-noise', 'core-octaves'])
    const socket = { node: 'core-octaves', input: 'field' }
    s.showOnGroup('grid', 'g1', socket, true)
    s.showOnGroup('grid', 'core-group', socket, true)
    render(<Sockets open="core-group" item="g1" />)
    const boxes = () => screen.getAllByRole('checkbox', { checked: true })
    expect(boxes()).toHaveLength(1)
    act(() => useStudio.getState().showOnGroup('grid', 'g1', socket, false))
    expect(group('g1').inputs).toEqual([])
    expect(boxes()).toHaveLength(1)
    await userEvent.click(boxes()[0])
    expect(group('core-group').inputs).toEqual([])
    expect(screen.queryByRole('checkbox', { checked: true })).toBeNull()
    // the row is gone: on the page, a Backspace would delete the selected item
    expect(screen.getByRole('group', { name: 'Show on group' })).toHaveFocus()
})

test('a full border: a socket that is not on it is disabled and says why, the others can be taken away', async () => {
    const s = useStudio.getState()
    s.showOnGroup('grid', 'core-group', { node: 'core-octaves', input: 'field' }, true)
    const inputs = Array.from({ length: 1999 }, (_, i) => ({ node: 'core-octaves', input: `x${i}` }))
    const full = graph().groups!.map((g) => (g.id === 'core-group' ? { ...g, inputs: [...g.inputs, ...inputs] } : g))
    useStudio.setState({ graphs: { ...useStudio.getState().graphs, grid: { ...graph(), groups: full } } })
    s.showSocket('grid', 'core-octaves', 'octaves', true)
    render(<Sockets open="core-group" item="core-octaves" />)
    const [field, number] = screen.getAllByRole('checkbox')
    expect(number).toBeDisabled()
    expect(number).toHaveAccessibleDescription('Too many sockets on this group. Hide some first.')
    expect(field).toBeEnabled()
    await userEvent.click(field)
    expect(number).toBeEnabled()
    await userEvent.click(number)
    expect(number).toBeChecked()
})

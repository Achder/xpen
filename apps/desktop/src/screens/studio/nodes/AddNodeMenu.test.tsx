// @vitest-environment jsdom
import { getTemplate, MAX_NODES, nodeTypes, subGraphs, type Graph } from '@xpen/tools'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AddNodeMenu } from './AddNodeMenu'

const grid = getTemplate('grid')!.graph
/** The grid with nodes added up to `count`. */
const filled = (count: number): Graph => ({
    ...grid,
    nodes: [
        ...grid.nodes,
        ...Array.from({ length: count - grid.nodes.length }, (_, i) => ({ ...grid.nodes[0], id: `s${i}` })),
    ],
})

async function open(onAdd = vi.fn(), graph = grid) {
    render(<AddNodeMenu graph={graph} group={null} onAdd={onAdd} />)
    await userEvent.click(screen.getByRole('button', { name: 'Add node' }))
    return onAdd
}

test('the list has the sources and modifiers, and no Plot node', async () => {
    await open()
    const list = screen.getByRole('dialog', { name: 'Add node' })
    expect(list).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sources' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Modifiers' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Merge' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plot' })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Search nodes' })).toHaveFocus()
})

test('typing narrows the list, Enter adds the first match and closes', async () => {
    const onAdd = await open()
    await userEvent.keyboard('MER')
    expect(screen.getAllByRole('button').filter((b) => b.textContent === 'Merge')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Border' })).toBeNull()
    await userEvent.keyboard('{Enter}')
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('merge')
    expect(screen.queryByRole('dialog')).toBeNull()
})

test('the list has the parts in order, each by name', async () => {
    await open()
    const groups = screen.getAllByRole('heading').map((h) => ({
        title: h.textContent,
        names: within(h.parentElement!)
            .getAllByRole('button')
            .map((b) => b.textContent!),
    }))
    expect(groups.map((g) => g.title)).toEqual(['Sources', 'Patterns', 'Points', 'Numbers', 'Modifiers'])
    for (const { names } of groups) expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
})

test('Enter adds the first node type shown', async () => {
    const onAdd = await open()
    await userEvent.keyboard('e')
    const first = within(screen.getByRole('dialog')).getAllByRole('button')[0].textContent
    await userEvent.keyboard('{Enter}')
    const [type] = [...nodeTypes, ...subGraphs].find(([, { name }]) => name === first)!
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(type)
})

test('a click on a node type adds it and closes', async () => {
    const onAdd = await open()
    await userEvent.click(screen.getByRole('button', { name: 'Merge' }))
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('merge')
    expect(screen.queryByRole('dialog')).toBeNull()
})

test('Escape closes without adding', async () => {
    const onAdd = await open()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onAdd).not.toHaveBeenCalled()
})

test('a click outside closes without adding', async () => {
    const onAdd = await open()
    await userEvent.click(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onAdd).not.toHaveBeenCalled()
})

test('a full graph: every entry is disabled, the menu says why and Enter adds nothing', async () => {
    const onAdd = await open(vi.fn(), filled(MAX_NODES))
    for (const b of within(screen.getByRole('dialog')).getAllByRole('button')) expect(b).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('The graph is full. Delete nodes to add more.')
    await userEvent.keyboard('{Enter}')
    expect(onAdd).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
})

test('room for one node: only the sub graphs are disabled, Enter adds the first entry that has room', async () => {
    const onAdd = await open(vi.fn(), filled(MAX_NODES - 1))
    const disabled = within(screen.getByRole('dialog'))
        .getAllByRole('button')
        .filter((b) => (b as HTMLButtonElement).disabled)
    expect(disabled.map((b) => b.textContent).sort()).toEqual([...subGraphs.values()].map((s) => s.name).sort())
    expect(screen.getByRole('status')).toHaveTextContent('Some nodes have no room here.')
    // the first match is Warped Grid, which has no room
    await userEvent.keyboard('warp{Enter}')
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('warp')
})

test('with room for all there is no message', async () => {
    await open()
    expect(screen.queryByRole('status')).toBeNull()
})

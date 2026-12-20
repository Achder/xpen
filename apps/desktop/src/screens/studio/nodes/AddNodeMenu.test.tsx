// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AddNodeMenu } from './AddNodeMenu'

async function open(onAdd = vi.fn()) {
    render(<AddNodeMenu onAdd={onAdd} />)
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

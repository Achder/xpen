import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { OffsetCopyPanel } from './OffsetCopyPanel'

const PENS = Array.from({ length: 8 }, () => ({ color: '#1d1d1f', widthMm: 0.3 }))

function panel(copies: Record<number, number>[]) {
    const handlers = { onNew: vi.fn(), onRemove: vi.fn(), onPen: vi.fn() }
    const { unmount } = render(
        <OffsetCopyPanel available strength={25} onStrength={() => {}} pens={PENS} copies={copies} {...handlers} />
    )
    return { ...handlers, unmount }
}

test('one row per used pen; picking a copy pen reports it', async () => {
    const { onPen } = panel([{ 1: 3, 2: 4 }])
    expect(screen.getByText('Pen 1')).toBeVisible()
    expect(screen.getByText('Pen 2')).toBeVisible()
    await userEvent.click(screen.getAllByRole('button', { name: 'Pen 5' })[0])
    expect(onPen).toHaveBeenCalledWith(0, 1, 5)
    expect(screen.queryByText(/also used by the original/)).toBeNull()
})

test('a copy pen that the original uses is noted', () => {
    panel([{ 1: 1 }])
    expect(screen.getByText('Pen 1 is also used by the original: both plot with the same ink.')).toBeVisible()
})

test('no copy: one button makes the first; one copy: a button adds the second', async () => {
    const first = panel([])
    await userEvent.click(screen.getByRole('button', { name: 'Make offset copy' }))
    expect(first.onNew).toHaveBeenCalledWith(0)
    document.body.innerHTML = ''
    const second = panel([{ 1: 2 }])
    await userEvent.click(screen.getByRole('button', { name: 'Add second offset copy' }))
    expect(second.onNew).toHaveBeenCalledWith(1)
})

test('two copies: a button adds a third; three copies: no button adds more', async () => {
    const three = panel([{ 1: 2 }, { 1: 3 }, { 1: 4 }])
    expect(screen.getByRole('region', { name: 'Copy 3' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /offset copy/ })).toBeNull()
    three.unmount()
    const { onNew, onRemove, onPen } = panel([{ 1: 2 }, { 1: 3 }])
    await userEvent.click(screen.getByRole('button', { name: 'Add third offset copy' }))
    expect(onNew).toHaveBeenCalledWith(2)
    const copy2 = within(screen.getByRole('region', { name: 'Copy 2' }))
    await userEvent.click(copy2.getByRole('button', { name: 'Pen 6' }))
    expect(onPen).toHaveBeenCalledWith(1, 1, 6)
    await userEvent.click(copy2.getByRole('button', { name: 'Try another' }))
    expect(onNew).toHaveBeenCalledWith(1)
    await userEvent.click(
        within(screen.getByRole('region', { name: 'Copy 1' })).getByRole('button', { name: 'Remove' })
    )
    expect(onRemove).toHaveBeenCalledWith(0)
})

// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { SplitHandle } from './SplitHandle'

test('is a horizontal separator with its value and range', () => {
    render(<SplitHandle height={280} min={160} max={600} onChange={() => {}} />)
    const handle = screen.getByRole('separator')
    expect(handle).toHaveAttribute('aria-orientation', 'horizontal')
    expect(handle).toHaveAttribute('aria-valuenow', '280')
    expect(handle).toHaveAttribute('aria-valuemin', '160')
    expect(handle).toHaveAttribute('aria-valuemax', '600')
    expect(handle).toHaveAttribute('tabindex', '0')
})

test('ArrowUp makes the editor higher by 16', () => {
    const onChange = vi.fn()
    render(<SplitHandle height={280} min={160} max={600} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowUp' })
    expect(onChange).toHaveBeenCalledWith(296)
})

test('ArrowDown at min never goes below min', () => {
    const onChange = vi.fn()
    render(<SplitHandle height={160} min={160} max={600} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowDown' })
    for (const [h] of onChange.mock.calls) expect(h).toBeGreaterThanOrEqual(160)
})

test('dragging up makes the editor higher, kept inside max', () => {
    const onChange = vi.fn()
    render(<SplitHandle height={280} min={160} max={600} onChange={onChange} />)
    const handle = screen.getByRole('separator')
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 500 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 450 })
    expect(onChange).toHaveBeenLastCalledWith(330)
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 0 })
    expect(onChange).toHaveBeenLastCalledWith(600)
    fireEvent.pointerUp(handle, { pointerId: 1 })
    onChange.mockClear()
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 400 })
    expect(onChange).not.toHaveBeenCalled()
})

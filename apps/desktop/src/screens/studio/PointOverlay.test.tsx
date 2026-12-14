import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { PointOverlay } from './PointOverlay'

const frame = { x: 10, y: 20, w: 100, h: 50 }
const heading = { key: 'headingPosition', label: 'Heading Position', value: { x: 0.5, y: 0.4 } }

function setup() {
    const props = { onChange: vi.fn(), onEditStart: vi.fn(), onEditEnd: vi.fn() }
    const view = render(
        <PointOverlay frame={frame} viewBox={[0, 0, 200, 150]} points={[heading]} mmPerPx={1} {...props} />
    )
    // 1 px = 1 mm, box at the origin.
    const svg = view.container.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 150 }) as DOMRect
    return { ...props, view, dot: screen.getByLabelText('Heading Position: drag to move') }
}

test('dragging moves x by dx / frame width and y by dy / frame height, as one edit', () => {
    const { onChange, onEditStart, onEditEnd, dot } = setup()
    fireEvent.pointerDown(dot, { clientX: 60, clientY: 40, pointerId: 1 })
    fireEvent.pointerMove(dot, { clientX: 70, clientY: 45, pointerId: 1, buttons: 1 })
    expect(onChange).toHaveBeenLastCalledWith('headingPosition', { x: 0.6, y: 0.5 })
    fireEvent.pointerUp(dot, { pointerId: 1 })
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('a drag past the frame edge stops at the edge', () => {
    const { onChange, dot } = setup()
    fireEvent.pointerDown(dot, { clientX: 60, clientY: 40, pointerId: 1 })
    fireEvent.pointerMove(dot, { clientX: 500, clientY: -300, pointerId: 1, buttons: 1 })
    expect(onChange).toHaveBeenLastCalledWith('headingPosition', { x: 1, y: 0 })
})

test('arrow keys move 1 mm, Shift 10 mm, without opening an edit', () => {
    const { onChange, onEditStart, dot } = setup()
    fireEvent.keyDown(dot, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith('headingPosition', { x: 0.51, y: 0.4 })
    fireEvent.keyDown(dot, { key: 'ArrowDown', shiftKey: true })
    expect(onChange).toHaveBeenLastCalledWith('headingPosition', { x: 0.5, y: 0.6 })
    expect(onEditStart).not.toHaveBeenCalled()
})

test('unmounting mid-drag ends the edit once', () => {
    const { onEditEnd, view, dot } = setup()
    fireEvent.pointerDown(dot, { clientX: 60, clientY: 40, pointerId: 1 })
    view.unmount()
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

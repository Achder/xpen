import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { HandleOverlay } from './HandleOverlay'

const frame = { x: 10, y: 20, w: 100, h: 70 }
const ball = { x: 0.5, y: 0.4, radius: 0.3 }

function setup() {
    const props = { onChange: vi.fn(), onEditStart: vi.fn(), onEditEnd: vi.fn() }
    const view = render(
        <HandleOverlay frame={frame} viewBox={[0, 0, 200, 150]} handles={[ball]} mmPerPx={1} {...props} />
    )
    // 1 px = 1 mm, box at the origin.
    const svg = view.container.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 150 }) as DOMRect
    return { ...props, svg, view }
}

test('ArrowRight nudges x by 0.01 without opening an edit (the store merges key repeats)', () => {
    const { onChange, onEditStart, onEditEnd } = setup()
    fireEvent.keyDown(screen.getByLabelText('Ball 1'), { key: 'ArrowRight' })
    expect(onChange).toHaveBeenCalledWith([{ ...ball, x: 0.51 }])
    expect(onEditStart).not.toHaveBeenCalled()
    expect(onEditEnd).not.toHaveBeenCalled()
})

test('Shift+ArrowDown moves y by 0.1; + grows the radius by 0.01', () => {
    const { onChange } = setup()
    fireEvent.keyDown(screen.getByLabelText('Ball 1'), { key: 'ArrowDown', shiftKey: true })
    expect(onChange).toHaveBeenLastCalledWith([{ ...ball, y: 0.5 }])
    fireEvent.keyDown(screen.getByLabelText('Ball 1'), { key: '+' })
    expect(onChange).toHaveBeenLastCalledWith([{ ...ball, radius: 0.31 }])
})

test('dragging the body 50 px moves x by 0.5', () => {
    const { onChange, onEditStart, onEditEnd } = setup()
    const body = screen.getByLabelText('Ball 1')
    fireEvent.pointerDown(body, { clientX: 60, clientY: 50, pointerId: 1 })
    fireEvent.pointerMove(body, { clientX: 110, clientY: 50, pointerId: 1, buttons: 1 })
    expect(onChange).toHaveBeenLastCalledWith([{ ...ball, x: 1 }])
    fireEvent.pointerUp(body, { clientX: 110, clientY: 50, pointerId: 1 })
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('dragging the knob changes the radius by dx / frame width', () => {
    const { onChange, onEditStart, onEditEnd } = setup()
    const knob = screen.getByLabelText('Ball 1 size')
    fireEvent.pointerDown(knob, { clientX: 0, clientY: 0, pointerId: 1 })
    fireEvent.pointerMove(knob, { clientX: 10, clientY: 40, pointerId: 1, buttons: 1 })
    expect(onChange).toHaveBeenLastCalledWith([{ ...ball, radius: 0.4 }])
    fireEvent.pointerUp(knob, { pointerId: 1 })
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('pointercancel ends the edit once', () => {
    const { onEditStart, onEditEnd } = setup()
    const body = screen.getByLabelText('Ball 1')
    fireEvent.pointerDown(body, { clientX: 60, clientY: 50, pointerId: 1 })
    fireEvent.pointerCancel(body, { pointerId: 1 })
    fireEvent.pointerUp(body, { pointerId: 1 })
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('unmounting mid-drag ends the edit once', () => {
    const { onEditEnd, view } = setup()
    fireEvent.pointerDown(screen.getByLabelText('Ball 1'), { clientX: 60, clientY: 50, pointerId: 1 })
    view.unmount()
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('a right-button pointerdown starts nothing', () => {
    const { onChange, onEditStart } = setup()
    const body = screen.getByLabelText('Ball 1')
    fireEvent.pointerDown(body, { clientX: 60, clientY: 50, pointerId: 1, button: 2 })
    fireEvent.pointerMove(body, { clientX: 90, clientY: 50, pointerId: 1, buttons: 2 })
    expect(onEditStart).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
})

test('a move with no button held ends the drag', () => {
    const { onChange, onEditEnd } = setup()
    const body = screen.getByLabelText('Ball 1')
    fireEvent.pointerDown(body, { clientX: 60, clientY: 50, pointerId: 1 })
    fireEvent.pointerMove(body, { clientX: 90, clientY: 50, pointerId: 1, buttons: 0 })
    expect(onChange).not.toHaveBeenCalled()
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('letterboxing offsets are honoured', () => {
    const { onChange, svg } = setup()
    // 400x150 box on a 200x150 viewBox: scale 1, 100 px of bar each side. Only deltas matter, so a 50 px drag is 0.5.
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 150 }) as DOMRect
    const body = screen.getByLabelText('Ball 1')
    fireEvent.pointerDown(body, { clientX: 160, clientY: 50, pointerId: 1 })
    fireEvent.pointerMove(body, { clientX: 210, clientY: 50, pointerId: 1, buttons: 1 })
    expect(onChange).toHaveBeenLastCalledWith([{ ...ball, x: 1 }])
})

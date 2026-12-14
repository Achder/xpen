import { fireEvent, render, screen } from '@testing-library/react'
import { defineTool, type CanvasGesture, type NumberSpec } from '@xpen/tools'
import { expect, test, vi } from 'vitest'
import { fitValue, GestureOverlay } from './GestureOverlay'
import { canvasGestures } from './StudioScreen'

// Center (60, 55); the ring radius is 0.35 × 70 = 24.5 mm.
const frame = { x: 10, y: 20, w: 100, h: 70 }
const num = (min: number, max: number, step: number): NumberSpec => ({
    kind: 'number',
    label: 'N',
    min,
    max,
    step,
    default: min,
})

function setup(gestures: CanvasGesture[], specs: Record<string, NumberSpec>, values: Record<string, number>) {
    const props = { onChange: vi.fn(), onEditStart: vi.fn(), onEditEnd: vi.fn() }
    const view = render(
        <GestureOverlay
            frame={frame}
            viewBox={[0, 0, 200, 150]}
            gestures={gestures}
            specs={specs}
            values={values}
            mmPerPx={1}
            {...props}
        />
    )
    // 1 px = 1 mm, box at the origin.
    view.container.querySelector('svg')!.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 200, height: 150 }) as DOMRect
    return props
}

const path = (el: Element, points: [number, number][]) => {
    fireEvent.pointerDown(el, { clientX: points[0][0], clientY: points[0][1], pointerId: 1 })
    for (const [x, y] of points.slice(1))
        fireEvent.pointerMove(el, { clientX: x, clientY: y, pointerId: 1, buttons: 1 })
    fireEvent.pointerUp(el, { pointerId: 1 })
}

test('dragging the art moves each axis by its per-mm rate from the start values, in one edit', () => {
    const { onChange, onEditStart, onEditEnd } = setup(
        [{ kind: 'drag', label: 'Move', x: { key: 'a', per: 0.01 }, y: { key: 'b', per: -0.5 } }],
        { a: num(-1, 1, 0.001), b: num(-100, 100, 0.1) },
        { a: 0.1, b: 3 }
    )
    path(screen.getByLabelText('Move: drag the art'), [
        [50, 50],
        [60, 52],
        [70, 60],
    ])
    expect(onChange).toHaveBeenCalledWith('a', 0.3)
    expect(onChange).toHaveBeenLastCalledWith('b', -2)
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('turning the ring knob a quarter turn clockwise adds 90 times the sign', () => {
    const quarter: [number, number][] = [
        [60, 30.5],
        [77, 38],
        [84.5, 55],
    ]
    const cw = setup([{ kind: 'rotate', label: 'Turn', key: 'r', sign: 1 }], { r: num(-180, 180, 0.1) }, { r: 0 })
    path(screen.getByLabelText('Turn: drag around the ring'), quarter)
    expect(cw.onChange).toHaveBeenLastCalledWith('r', 90)
    document.body.innerHTML = ''
    const ccw = setup([{ kind: 'rotate', label: 'Turn', key: 'r', sign: -1 }], { r: num(-180, 180, 0.1) }, { r: 0 })
    path(screen.getByLabelText('Turn: drag around the ring'), quarter)
    expect(ccw.onChange).toHaveBeenLastCalledWith('r', -90)
})

test('a wrapping angle goes on past its end; a turn past the bottom of the ring does not jump', () => {
    const { onChange } = setup(
        [{ kind: 'rotate', label: 'Turn', key: 'r', sign: 1, wrap: true }],
        { r: num(0, 360, 1) },
        { r: 0 }
    )
    // Top, right, bottom, left: three quarters.
    path(screen.getByLabelText('Turn: drag around the ring'), [
        [60, 30.5],
        [84.5, 55],
        [60, 79.5],
        [35.5, 55],
        [60, 30.5],
        [84.5, 55],
    ])
    // A full turn is back at the start value (0), so nothing changes there.
    expect(onChange.mock.calls.map((c) => c[1])).toEqual([90, 180, 270, 90])
})

test('pulling the size knob to twice its distance doubles the value (log: adds 1)', () => {
    const lin = setup([{ kind: 'scale', label: 'Size', key: 's' }], { s: num(0.1, 2, 0.01) }, { s: 0.5 })
    path(screen.getByLabelText('Size: drag to or from the center'), [
        [80, 55],
        [100, 55],
    ])
    expect(lin.onChange).toHaveBeenLastCalledWith('s', 1)
    document.body.innerHTML = ''
    const log = setup([{ kind: 'scale', label: 'Zoom', key: 'z', log: true }], { z: num(14, 19, 0.01) }, { z: 16 })
    path(screen.getByLabelText('Zoom: drag to or from the center'), [
        [80, 55],
        [100, 55],
    ])
    expect(log.onChange).toHaveBeenLastCalledWith('z', 17)
})

test('arrow keys nudge: 1 mm of drag, 1° of turn (Shift: 10 mm, 15°)', () => {
    const { onChange } = setup(
        [
            { kind: 'drag', label: 'Move', x: { key: 'a', per: 0.01 } },
            { kind: 'rotate', label: 'Turn', key: 'r', sign: -1 },
        ],
        { a: num(-1, 1, 0.001), r: num(-180, 180, 0.1) },
        { a: 0, r: 0 }
    )
    fireEvent.keyDown(screen.getByLabelText('Move: drag the art'), { key: 'ArrowRight', shiftKey: true })
    expect(onChange).toHaveBeenLastCalledWith('a', 0.1)
    fireEvent.keyDown(screen.getByLabelText('Turn: drag around the ring'), { key: 'ArrowRight', shiftKey: true })
    expect(onChange).toHaveBeenLastCalledWith('r', -15)
})

test('fitValue clamps to the step grid, or wraps inside [min, max)', () => {
    expect(fitValue(num(0, 180, 1), 200)).toBe(180)
    expect(fitValue(num(0, 180, 1), 200, true)).toBe(20)
    expect(fitValue(num(0, 360, 1), -30.4, true)).toBe(330)
    expect(fitValue(num(0, 360, 1), 359.8, true)).toBe(0)
})

test('canvasGestures keeps only visible number params and drops a drag with no visible axis', () => {
    const tool = defineTool({
        id: 't',
        name: 'T',
        params: {
            on: { kind: 'toggle', label: 'On', default: false },
            a: { kind: 'number', label: 'A', min: 0, max: 1, step: 0.1, default: 0.5 },
            b: {
                kind: 'number',
                label: 'B',
                min: 0,
                max: 1,
                step: 0.1,
                default: 0.5,
                visibleWhen: (p) => p.on === true,
            },
        },
        lineArt: () => [],
        canvas: () => [
            { kind: 'drag', label: 'D', x: { key: 'a', per: 1 }, y: { key: 'b', per: 1 } },
            { kind: 'drag', label: 'E', y: { key: 'b', per: 1 } },
            { kind: 'scale', label: 'S', key: 'b' },
        ],
    })
    const out = canvasGestures(tool, { on: false, a: 0.2, b: 0.7 }, 'lineArt', { w: 100, h: 100 }, undefined)
    expect(out.gestures).toEqual([{ kind: 'drag', label: 'D', x: { key: 'a', per: 1 }, y: undefined }])
    expect(out.values).toEqual({ a: 0.2 })
    expect(Object.keys(out.specs)).toEqual(['a'])
})

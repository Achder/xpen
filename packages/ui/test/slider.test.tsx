import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Slider } from '../src'

const base = { label: 'Scale', min: 0, max: 1, step: 0.001 }

test('input fires onChange with the number', () => {
    const onChange = vi.fn()
    render(<Slider {...base} value={0.2} onChange={onChange} />)
    fireEvent.input(screen.getByRole('slider', { name: 'Scale' }), { target: { value: '0.5' } })
    expect(onChange).toHaveBeenCalledWith(0.5)
})

test('readout uses the decimals of step', () => {
    render(<Slider {...base} value={0.78861} onChange={() => {}} />)
    expect(screen.getByText('0.789')).toBeInTheDocument()
})

test('readout decimals are capped at 5 and integer steps show none', () => {
    const { rerender } = render(<Slider {...base} step={0.0000001} value={0.1234567} onChange={() => {}} />)
    expect(screen.getByText('0.12346')).toBeInTheDocument()
    rerender(<Slider {...base} min={0} max={10} step={1} value={3} onChange={() => {}} />)
    expect(screen.getByText('3')).toBeInTheDocument()
})

test('double-click resets to reset and fires both callbacks', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(<Slider {...base} value={0.2} reset={1} onChange={onChange} onCommit={onCommit} />)
    fireEvent.doubleClick(screen.getByRole('slider', { name: 'Scale' }))
    expect(onChange).toHaveBeenCalledWith(1)
    expect(onCommit).toHaveBeenCalledWith(1)
})

test('double-click without reset falls back to the value at mount', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Slider {...base} value={0.25} onChange={onChange} />)
    rerender(<Slider {...base} value={0.9} onChange={onChange} />)
    fireEvent.doubleClick(screen.getByRole('slider', { name: 'Scale' }))
    expect(onChange).toHaveBeenCalledWith(0.25)
})

test('change event fires onCommit', () => {
    const onCommit = vi.fn()
    render(<Slider {...base} value={0.2} onChange={() => {}} onCommit={onCommit} />)
    const input = screen.getByRole('slider', { name: 'Scale' })
    fireEvent.change(input, { target: { value: '0.6' } })
    expect(onCommit).toHaveBeenCalledWith(0.6)
})

test('pointerdown starts an edit and the first window pointerup ends it', () => {
    const onEditStart = vi.fn()
    const onEditEnd = vi.fn()
    render(<Slider {...base} value={0.2} onChange={() => {}} onEditStart={onEditStart} onEditEnd={onEditEnd} />)
    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Scale' }))
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).not.toHaveBeenCalled()
    fireEvent.pointerUp(window)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
    fireEvent.pointerUp(window)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

test('a non-primary button does not start an edit', () => {
    const onEditStart = vi.fn()
    render(<Slider label="Scale" value={1} min={0} max={2} step={0.1} onChange={() => {}} onEditStart={onEditStart} />)
    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Scale' }), { button: 2 })
    expect(onEditStart).not.toHaveBeenCalled()
})

test('pointercancel also ends the edit', () => {
    const onEditEnd = vi.fn()
    render(<Slider {...base} value={0.2} onChange={() => {}} onEditEnd={onEditEnd} />)
    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Scale' }))
    fireEvent(window, new Event('pointercancel'))
    expect(onEditEnd).toHaveBeenCalledTimes(1)
})

/** A slider from 0 to 1 for a value up to 10, and what it calls, in order. */
function outside(value: number) {
    const calls: string[] = []
    function Host() {
        const [v, setV] = useState(value)
        return (
            <Slider
                {...base}
                min={-10}
                max={10}
                range={{ min: 0, max: 1 }}
                reset={0.3}
                value={v}
                onChange={(n) => {
                    calls.push(`change ${n}`)
                    setV(n)
                }}
                onCommit={(n) => calls.push(`commit ${n}`)}
                onEditStart={() => calls.push('start')}
                onEditEnd={() => calls.push('end')}
            />
        )
    }
    render(<Host />)
    return { calls, input: screen.getByRole('slider', { name: 'Scale' }) }
}

test.each([
    [5, 1],
    [-5, 0],
])('a press that leaves the value %d outside the slider sets the end %d, in the same edit', (value, end) => {
    const { calls, input } = outside(value)
    fireEvent.pointerDown(input)
    expect(calls).toEqual(['start'])
    fireEvent.pointerUp(window)
    expect(calls).toEqual(['start', `change ${end}`, `commit ${end}`, 'end'])
    // the value is in the range now: the next press changes nothing
    fireEvent.pointerDown(input)
    fireEvent.pointerUp(window)
    expect(calls.slice(4)).toEqual(['start', 'end'])
    fireEvent.doubleClick(input)
    expect(calls.slice(6)).toEqual(['change 0.3', 'commit 0.3'])
})

test('a cancelled press and a press that moved the slider do not set the end', () => {
    const { calls, input } = outside(5)
    fireEvent.pointerDown(input)
    fireEvent(window, new Event('pointercancel'))
    expect(calls).toEqual(['start', 'end'])
    fireEvent.pointerDown(input)
    fireEvent.input(input, { target: { value: '0.5' } })
    fireEvent.pointerUp(window)
    expect(calls.slice(2)).toEqual(['start', 'change 0.5', 'end'])
})

test('a value field that is left unchanged sets nothing; a typed value goes to the step', async () => {
    const onChange = vi.fn()
    render(<Slider {...base} value={0.7234567891234} onChange={onChange} />)
    const field = () => screen.getByRole('button', { name: 'Type Scale' })
    await userEvent.click(field())
    await userEvent.tab()
    await userEvent.click(field())
    await userEvent.keyboard('{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.click(field())
    await userEvent.keyboard('0.12345{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.123)
})

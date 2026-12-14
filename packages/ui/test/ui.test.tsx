import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Button, ConfirmDialog, NumberField, Segmented, Select, StatusDot } from '../src'

test('Button loading disables and sets aria-busy', () => {
    render(<Button loading>Plot</Button>)
    const button = screen.getByRole('button', { name: /plot/i })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
})

test('NumberField shows unit and wires the error to the input', () => {
    render(<NumberField label="From left edge" unit="mm" value="x" onChange={() => {}} error="Not a number" />)
    const input = screen.getByLabelText('From left edge')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAttribute('inputmode', 'decimal')
    const describedBy = input.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(describedBy.split(' ')[0])).toHaveTextContent('Not a number')
    expect(screen.getByText('mm')).toBeVisible()
})

test('Segmented calls onChange with the chosen value', async () => {
    const onChange = vi.fn()
    render(
        <Segmented
            label="Step"
            value="1"
            options={[
                { value: '0.1', label: '0.1 mm' },
                { value: '1', label: '1 mm' },
                { value: '10', label: '10 mm' },
            ]}
            onChange={onChange}
        />
    )
    await userEvent.click(screen.getByText('10 mm'))
    expect(onChange).toHaveBeenCalledWith('10')
})

test('ConfirmDialog confirms and cancels', async () => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    render(
        <ConfirmDialog
            open
            title="Abort plot"
            description="The pen lifts."
            confirmLabel="Abort"
            onConfirm={onConfirm}
            onOpenChange={onOpenChange}
        />
    )
    await userEvent.click(screen.getByRole('button', { name: 'Abort' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
})

test('StatusDot exposes its label', () => {
    render(<StatusDot tone="ok" label="Server online" />)
    expect(screen.getByRole('img', { name: 'Server online' })).toBeInTheDocument()
})

test('Select shows the selected option label', () => {
    render(
        <Select
            label="Paper"
            value="a4"
            options={[
                { value: 'a4', label: 'A4' },
                { value: 'a3', label: 'A3' },
            ]}
            onChange={() => {}}
        />
    )
    expect(screen.getByRole('combobox', { name: 'Paper' })).toHaveTextContent('A4')
})

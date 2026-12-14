import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ColorField } from '../src'

test('onChange receives a lowercase #rrggbb', () => {
    const onChange = vi.fn()
    render(<ColorField label="Ink" value="#ff3c1a" onChange={onChange} />)
    fireEvent.input(screen.getByLabelText('Ink'), { target: { value: '#A6FF00' } })
    expect(onChange).toHaveBeenCalledWith('#a6ff00')
})

test('shows the hex readout', () => {
    render(<ColorField label="Ink" value="#ff3c1a" onChange={() => {}} />)
    expect(screen.getByText('#ff3c1a')).toBeInTheDocument()
})

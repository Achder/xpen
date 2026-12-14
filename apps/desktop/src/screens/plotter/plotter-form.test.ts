import { expect, test } from 'vitest'
import { ApiRequestError } from '@xpen/api-client'
import { errorMessage } from '../../lib/errors'
import { fakePlotter } from '../../test/fake-client'
import { portOptions, slugId, validateSpeed, withPens } from './plotter-form'

test('slugId', () => {
    expect(slugId('SPL-450+', [])).toBe('spl-450')
    expect(slugId('  ', [])).toBe('plotter')
    expect(slugId('SPL-450+', ['spl-450'])).toBe('spl-450-2')
    expect(slugId('SPL-450+', ['spl-450', 'spl-450-2'])).toBe('spl-450-3')
})

test('validateSpeed', () => {
    const spec = { command: 'VS', min: 1, max: 40, unit: 'cm/s', default: null }
    expect(validateSpeed('', spec)).toEqual({ value: null })
    expect(validateSpeed('12,5', spec)).toEqual({ value: 12.5 })
    expect(validateSpeed('50', spec).error).toBe('Between 1 and 40 cm/s')
    expect(validateSpeed('fast', spec).error).toBe('Between 1 and 40 cm/s')
})

test('portOptions keeps a missing current port', () => {
    const ports = [{ name: '/dev/a', kind: 'usb', description: null }]
    expect(portOptions(ports, { kind: 'serial', port: '/dev/gone', baud: null })).toEqual([
        { value: '/dev/a', label: '/dev/a' },
        { value: '/dev/gone', label: '/dev/gone (not found)' },
        { value: 'simulated', label: 'Simulated' },
    ])
    expect(portOptions(ports, { kind: 'serial', port: '/dev/a', baud: null })).toHaveLength(2)
})

test('withPens upserts slots 1..n and keeps other slots', () => {
    const base = fakePlotter({ pens: [{ slot: 5, color: '#0000ff', widthMm: 1 }] })
    const next = withPens(base, [
        { color: '#ff0000', widthMm: 0.3 },
        { color: '#00ff00', widthMm: 0.5 },
    ])
    expect(next.pens).toEqual([
        { slot: 5, color: '#0000ff', widthMm: 1 },
        { slot: 1, color: '#ff0000', widthMm: 0.3 },
        { slot: 2, color: '#00ff00', widthMm: 0.5 },
    ])
})

test('errorMessage maps busy, network, other', () => {
    expect(errorMessage(new ApiRequestError(409, 'busy', 'x'))).toBe(
        'The plotter is busy (a job is running). Try again when it finishes.'
    )
    expect(errorMessage(new ApiRequestError(0, 'network', 'x'))).toBe('The print server is not reachable.')
    expect(errorMessage(new ApiRequestError(500, 'serial', 'Port busy'))).toBe('Port busy')
    expect(errorMessage(new Error('boom'))).toBe('boom')
    expect(errorMessage(42)).toBe('Something went wrong.')
})

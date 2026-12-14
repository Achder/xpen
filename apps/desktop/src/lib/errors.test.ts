import { expect, test } from 'vitest'
import { errorMessage } from './errors'

test('a plain-string rejection (Tauri plugins) is returned trimmed', () => {
    expect(errorMessage('  forbidden path ')).toBe('forbidden path')
})

test('an empty string or unknown value falls back', () => {
    expect(errorMessage('  ')).toBe('Something went wrong.')
    expect(errorMessage(undefined)).toBe('Something went wrong.')
})

test('an Error gives its message', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom')
})

// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { deleteAllowed } from './flow-model'

const container = document.createElement('div')
const inside = container.appendChild(document.createElement('button'))
const outside = document.createElement('button')
document.body.append(container, outside)

test('an element inside the editor, the body and no element allow a delete', () => {
    expect(deleteAllowed(container, inside)).toBe(true)
    expect(deleteAllowed(container, document.body)).toBe(true)
    expect(deleteAllowed(container, null)).toBe(true)
})

test('an element elsewhere does not', () => {
    expect(deleteAllowed(container, outside)).toBe(false)
    expect(deleteAllowed(null, outside)).toBe(false)
})

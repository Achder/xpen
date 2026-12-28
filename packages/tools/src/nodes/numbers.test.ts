import { expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { mathNode } from './numbers'

it.each<[string, number]>([
    ['add', 8],
    ['subtract', 4],
    ['multiply', 12],
    ['divide', 3],
    ['min', 2],
    ['max', 6],
])('math: %s', (operation, want) => {
    expect(mathNode.lineArt({ a: 6, b: 2, operation }, {} as ToolContext, {}, undefined)).toBe(want)
})

import { describe, expect, it } from 'vitest'
import { structureOf } from './graph/graph'
import type { GraphStructure } from './graph/types'
import { gridTool, toolFor } from './registry'
import { getTemplate } from './templates'

const chain = (k: number): GraphStructure => ({
    nodes: [
        { id: `c${k}`, type: 'merge' },
        { id: 'plot', type: 'plot' },
    ],
    wires: [{ from: `c${k}`, to: 'plot', input: 'art' }],
})

describe('toolFor', () => {
    it('keeps the last 16 compiled structures and drops the oldest', () => {
        const first = toolFor(chain(1))
        for (let k = 2; k <= 17; k++) toolFor(chain(k))
        expect(toolFor(chain(17))).toBe(toolFor(chain(17)))
        expect(toolFor(chain(1))).not.toBe(first)
    })

    it('gives the built-in tool for a built-in structure', () => {
        expect(toolFor(gridTool.structure)).toBe(gridTool)
    })

    it('compiles an edited template structure one time', () => {
        const edited = () => {
            const s = structureOf(getTemplate('squaddle')!.graph)
            return { nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires }
        }
        expect(toolFor(edited())).toBe(toolFor(edited()))
    })
})

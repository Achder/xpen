import { describe, expect, it } from 'vitest'
import { defineTool } from '../define'
import { defaultParams } from '../params'
import { compileGraph } from './compile'
import { getNodeType, nodeTypes } from './nodes'
import { chainTool, coreNode } from './test-nodes'

const frame = { w: 100, h: 50 }
const lineTool = (id: string, points: number[]) =>
    defineTool({ id, name: id, params: {}, lineArt: () => [{ pen: 1, points }] })
const base = lineTool('base', [0, 0, 1, 1])

describe('foundation nodes', () => {
    it('finds the plot, border, position and merge nodes, with one output node', () => {
        const found = ['plot', 'border', 'position', 'merge'].map((t) => getNodeType(t))
        expect(found.every((t) => t !== undefined)).toBe(true)
        expect(found.filter((t) => t!.output === null)).toHaveLength(1)
    })

    it('gives only the output node a pen mode', () => {
        for (const t of nodeTypes.values()) expect(Object.hasOwn(t.params, 'penMode')).toBe(t.output === null)
    })

    it('no node type has an input and a param with one key', () => {
        // a wire names an input or a param by its key only
        for (const t of nodeTypes.values()) {
            expect(t.inputs.filter((i) => Object.hasOwn(t.params, i.key)).map((i) => `${t.type}.${i.key}`)).toEqual([])
        }
    })

    it('merges the back art, then the front art', () => {
        const a = coreNode(lineTool('a', [0, 0, 1, 1]))
        const b = coreNode(lineTool('b', [2, 2, 3, 3]))
        const tool = compileGraph(
            {
                nodes: [
                    { id: 'a', type: 'a' },
                    { id: 'b', type: 'b' },
                    { id: 'merge', type: 'merge' },
                    { id: 'plot', type: 'plot' },
                ],
                wires: [
                    { from: 'a', to: 'merge', input: 'back' },
                    { from: 'b', to: 'merge', input: 'front' },
                    { from: 'merge', to: 'plot', input: 'art' },
                ],
            },
            (t) => (t === 'a' ? a : t === 'b' ? b : getNodeType(t))
        )
        expect(tool.lineArt(defaultParams(tool.params), { frame }, undefined)).toEqual([
            { pen: 1, points: [0, 0, 1, 1] },
            { pen: 1, points: [2, 2, 3, 3] },
        ])
    })

    it('puts the position, pen and border params after those of the core node', () => {
        expect(Object.keys(chainTool(base).params).slice(-10)).toEqual([
            'placeRotation',
            'placeScale',
            'placeX',
            'placeY',
            'penMode',
            'pen',
            'borderPen',
            'border',
            'borderInset',
            'borderColor',
        ])
    })

    it('keeps the position fixed in offset copies', () => {
        expect(chainTool(base).fixedInCopies).toEqual(new Set(['placeRotation', 'placeScale', 'placeX', 'placeY']))
    })
})

describe('shared nodes', () => {
    it('registers Hidden Lines, Spread Pens, Ramp Colours and Background, each with an output', () => {
        for (const type of ['hidden-lines', 'spread-pens', 'ramp-colours', 'background']) {
            const t = getNodeType(type)
            expect(t?.type).toBe(type)
            expect(t?.output).not.toBeNull()
        }
    })
})

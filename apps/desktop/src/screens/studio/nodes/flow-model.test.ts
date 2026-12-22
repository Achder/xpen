import { getTemplate, type Graph } from '@xpen/tools'
import { describe, expect, test } from 'vitest'
import { edgeId, flowEdges, flowNodes, freeSpot, wireOf } from './flow-model'

const grid = getTemplate('grid')!.graph
/** The nodes of the Grid template, in the order of its graph. */
const GRID_IDS = ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours', 'place', 'plot', 'border']
const withMerge: Graph = {
    ...grid,
    nodes: [...grid.nodes, { id: 'n1', type: 'merge', x: 10, y: 20, params: {} }],
}

describe('flowNodes', () => {
    test('nodes carry the socket types of their node type', () => {
        const nodes = flowNodes([], getTemplate('swirly')!.graph)
        const node = (id: string) => nodes.find((n) => n.id === id)!.data
        expect(node('core').outputType).toBe('shapes')
        expect(node('core').inputs).toEqual([])
        expect(node('core-colours').inputs.map((i) => i.type)).toEqual(['shapes'])
        expect(node('core-colours').outputType).toBe('art')
        expect(node('core-bg').inputs.map((i) => i.type)).toEqual(['art'])
        expect(node('plot').outputType).toBeNull()
    })

    test('gives one library node per graph node', () => {
        const nodes = flowNodes([], withMerge)
        expect(nodes.map((n) => n.id)).toEqual([...GRID_IDS, 'n1'])
        expect(nodes.every((n) => n.type === 'graph')).toBe(true)
        const merge = nodes.find((n) => n.id === 'n1')!
        expect(merge.position).toEqual({ x: 10, y: 20 })
        expect(merge.data.name).toBe('Merge')
        expect(merge.data.inputs.map((i) => i.key)).toEqual(['back', 'front'])
        expect(merge.data.outputType).toBe('art')
        expect(nodes.find((n) => n.id === 'core')!.data.name).toBe('Warped Grid')
        expect(nodes.find((n) => n.id === 'place')!.position).toEqual({ x: 1100, y: 0 })
    })

    test('the Plot node is the only one that cannot be deleted', () => {
        const nodes = flowNodes([], withMerge)
        expect(nodes.filter((n) => n.deletable === false).map((n) => n.id)).toEqual(['plot'])
        expect(nodes.find((n) => n.id === 'plot')!.data.outputType).toBeNull()
    })

    test('names come from nodeName (labels and numbers)', () => {
        const graph: Graph = {
            ...withMerge,
            nodes: [
                ...withMerge.nodes,
                { id: 'n2', type: 'merge', x: 0, y: 0, params: {} },
                { id: 'n3', type: 'merge', x: 0, y: 0, label: 'Mine', params: {} },
            ],
        }
        const nodes = flowNodes([], graph)
        expect(nodes.find((n) => n.id === 'n2')!.data.name).toBe('Merge 2')
        expect(nodes.find((n) => n.id === 'n3')!.data.name).toBe('Mine')
    })

    test('a prev node keeps its view state', () => {
        const prev = flowNodes([], grid).map((n) =>
            n.id === 'core' ? { ...n, selected: true, measured: { width: 80, height: 30 } } : n
        )
        const moved = { ...grid, nodes: grid.nodes.map((n) => (n.id === 'core' ? { ...n, x: 5 } : n)) }
        const core = flowNodes(prev, moved).find((n) => n.id === 'core')!
        expect(core.selected).toBe(true)
        expect(core.measured).toEqual({ width: 80, height: 30 })
        expect(core.position).toEqual({ x: 5, y: 0 })
    })

    test('a prev node that did not change stays the same object', () => {
        const prev = flowNodes([], grid)
        const moved = { ...grid, nodes: grid.nodes.map((n) => (n.id === 'core' ? { ...n, x: 5 } : n)) }
        const next = flowNodes(prev, moved)
        expect(next.find((n) => n.id === 'place')).toBe(prev.find((n) => n.id === 'place'))
        expect(next.find((n) => n.id === 'core')).not.toBe(prev.find((n) => n.id === 'core'))
    })

    test('a dragged node keeps its position while the graph has another', () => {
        const prev = flowNodes([], grid).map((n) =>
            n.id === 'core' ? { ...n, dragging: true, position: { x: 99, y: 42 } } : n
        )
        const core = flowNodes(prev, grid).find((n) => n.id === 'core')!
        expect(core.position).toEqual({ x: 99, y: 42 })
        expect(core.dragging).toBe(true)
    })

    test('a node that is not in the graph is dropped', () => {
        const prev = flowNodes([], withMerge)
        expect(flowNodes(prev, grid).map((n) => n.id)).toEqual(GRID_IDS)
    })
})

describe('flowEdges', () => {
    test('gives one library edge per wire', () => {
        const edges = flowEdges([], grid)
        expect(edges).toHaveLength(7)
        expect(edges[0]).toMatchObject({
            id: edgeId({ from: 'core', to: 'core-hidden', input: 'shapes' }),
            source: 'core',
            target: 'core-hidden',
            targetHandle: 'shapes',
        })
        expect(edges[0].id).toBe('core>core-hidden.shapes')
    })

    test('a prev edge keeps its selection', () => {
        const prev = flowEdges([], grid).map((e) => (e.id === 'core-colours>place.art' ? { ...e, selected: true } : e))
        const edges = flowEdges(prev, grid)
        expect(edges.find((e) => e.id === 'core-colours>place.art')!.selected).toBe(true)
        expect(edges.find((e) => e.id === 'place>border.art')!.selected).toBeFalsy()
    })

    test('an edge whose wire is gone is dropped', () => {
        const prev = flowEdges([], grid)
        const fewer = { ...grid, wires: grid.wires.slice(1) }
        expect(flowEdges(prev, fewer).map((e) => e.id)).toEqual([
            'core-hidden>core-pens.shapes',
            'core-pens>core-join.shapes',
            'core-join>core-colours.shapes',
            'core-colours>place.art',
            'place>border.art',
            'border>plot.art',
        ])
    })
})

describe('wireOf', () => {
    test('a connection with a target handle is a wire', () => {
        expect(wireOf({ source: 'a', target: 'b', targetHandle: 'front' })).toEqual({
            from: 'a',
            to: 'b',
            input: 'front',
        })
    })

    test('a connection without a target handle is no wire', () => {
        expect(wireOf({ source: 'a', target: 'b', targetHandle: null })).toBeNull()
        expect(wireOf({ source: 'a', target: 'b' })).toBeNull()
    })
})

describe('freeSpot', () => {
    const at = (x: number, y: number): Graph => ({ ...grid, nodes: [{ id: 'a', type: 'merge', x, y, params: {} }] })
    test('keeps a spot that no node overlaps', () => {
        expect(freeSpot(at(0, 0), { x: 160, y: 0 })).toEqual({ x: 160, y: 0 })
        expect(freeSpot(at(0, 0), { x: 0, y: 72 })).toEqual({ x: 0, y: 72 })
    })
    test('moves down by 80 while a node (taken as 160 x 72 too) overlaps a 160 x 72 box there', () => {
        expect(freeSpot(at(0, 0), { x: 100, y: 10 })).toEqual({ x: 100, y: 90 })
        expect(freeSpot(at(0, 0), { x: -100, y: -40 })).toEqual({ x: -100, y: 120 })
        const stacked: Graph = {
            ...grid,
            nodes: [0, 80, 160].map((y, i) => ({ id: `n${i}`, type: 'merge', x: 0, y, params: {} })),
        }
        expect(freeSpot(stacked, { x: 0, y: 0 })).toEqual({ x: 0, y: 240 })
    })
})

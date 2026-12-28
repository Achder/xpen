import {
    duplicateItems,
    getNodeType,
    getTemplate,
    groupItems,
    editorLevel,
    itemSize,
    type Graph,
    type ItemBox,
} from '@xpen/tools'
import { describe, expect, test } from 'vitest'
import {
    edgeId,
    flowEdges,
    flowNodes,
    freeSpot,
    inView,
    revealView,
    wireOf,
    type FlowNode,
    type Level,
} from './flow-model'

const knot = getTemplate('knot')!.graph
/** The nodes of the Knot template, in the order of its graph. */
const KNOT_IDS = ['core', 'core-hidden', 'core-pens', 'core-join', 'core-colours', 'place', 'plot', 'border']
const withMerge: Graph = {
    ...knot,
    nodes: [...knot.nodes, { id: 'n1', type: 'merge', x: 10, y: 20, params: {} }],
}

const top = (graph: Graph) => editorLevel(graph, null)
const grid = getTemplate('grid')!.graph
/** The Warped Grid group, open. */
const inside = () => editorLevel(grid, 'core-group')

describe('flowNodes', () => {
    test('nodes carry the socket types of their node type', () => {
        const nodes = flowNodes([], top(getTemplate('swirly')!.graph))
        const node = (id: string) => nodes.find((n) => n.id === id)!.data
        expect(node('core').outputs.map((o) => o.type)).toEqual(['shapes'])
        expect(node('core').inputs).toEqual([])
        expect(node('core-colours').inputs.map((i) => i.type)).toEqual(['shapes'])
        expect(node('core-colours').outputs.map((o) => o.type)).toEqual(['art'])
        expect(node('core-bg').inputs.map((i) => i.type)).toEqual(['art'])
        expect(node('plot').outputs).toEqual([])
    })

    test('gives one library node per graph node', () => {
        const nodes = flowNodes([], top(withMerge))
        expect(nodes.map((n) => n.id)).toEqual([...KNOT_IDS, 'n1'])
        expect(nodes.every((n) => n.type === 'graph')).toBe(true)
        const merge = nodes.find((n) => n.id === 'n1')!
        expect(merge.position).toEqual({ x: 10, y: 20 })
        expect(merge.data.name).toBe('Merge')
        expect(merge.data.inputs.map((i) => i.handle)).toEqual(['back', 'front'])
        expect(merge.data.outputs.map((o) => o.type)).toEqual(['art'])
        expect(nodes.find((n) => n.id === 'core')!.data.name).toBe('Knot Tube')
        expect(nodes.find((n) => n.id === 'place')!.position).toEqual({ x: 1100, y: 0 })
    })

    test('the Plot node is the only one that cannot be deleted', () => {
        const nodes = flowNodes([], top(withMerge))
        expect(nodes.filter((n) => n.deletable === false).map((n) => n.id)).toEqual(['plot'])
        expect(nodes.find((n) => n.id === 'plot')!.data.outputs).toEqual([])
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
        const nodes = flowNodes([], top(graph))
        expect(nodes.find((n) => n.id === 'n2')!.data.name).toBe('Merge 2')
        expect(nodes.find((n) => n.id === 'n3')!.data.name).toBe('Mine')
    })

    test('a node keeps its view state while its level stays', () => {
        const prev = flowNodes([], top(knot)).map((n) =>
            n.id === 'core' ? { ...n, selected: true, measured: { width: 80, height: 30 } } : n
        )
        const moved = { ...knot, nodes: knot.nodes.map((n) => (n.id === 'core' ? { ...n, x: 5 } : n)) }
        const core = flowNodes(prev, top(moved)).find((n) => n.id === 'core')!
        expect(core.selected).toBe(true)
        expect(core.measured).toEqual({ width: 80, height: 30 })
        expect(core.position).toEqual({ x: 5, y: 0 })
    })

    test('a prev node that did not change stays the same object', () => {
        const prev = flowNodes([], top(knot))
        const moved = { ...knot, nodes: knot.nodes.map((n) => (n.id === 'core' ? { ...n, x: 5 } : n)) }
        const next = flowNodes(prev, top(moved))
        expect(next.find((n) => n.id === 'place')).toBe(prev.find((n) => n.id === 'place'))
        expect(next.find((n) => n.id === 'core')).not.toBe(prev.find((n) => n.id === 'core'))
    })

    test('a dragged node keeps its position while the graph has another', () => {
        const prev = flowNodes([], top(knot)).map((n) =>
            n.id === 'core' ? { ...n, dragging: true, position: { x: 99, y: 42 } } : n
        )
        const core = flowNodes(prev, top(knot)).find((n) => n.id === 'core')!
        expect(core.position).toEqual({ x: 99, y: 42 })
        expect(core.dragging).toBe(true)
    })

    test('a group whose sockets change is a new object and keeps its view state', () => {
        const prev = flowNodes([], top(grid)).map((n) => ({ ...n, selected: n.id === 'core-group' }))
        const groups = grid.groups!.map((g) => ({ ...g, inputs: [{ node: 'core-displace', input: 'y' }] }))
        const next = flowNodes(prev, top({ ...grid, groups }))
        const group = next.find((n) => n.id === 'core-group')!
        expect(group.data.inputs.map((i) => i.handle)).toEqual(['core-displace.y'])
        expect(group.selected).toBe(true)
        expect(next.find((n) => n.id === 'plot')).toBe(prev.find((n) => n.id === 'plot'))
    })

    test('an outside item cannot be moved, selected or deleted; a group can', () => {
        const state = (n?: FlowNode) => [n?.draggable, n?.selectable, n?.deletable].map((x) => x !== false)
        const outside = flowNodes([], inside()).find((n) => n.id === 'out:core-hidden')
        expect(outside?.connectable).not.toBe(false)
        expect(state(outside)).toEqual([false, false, false])
        expect(state(flowNodes([], top(grid)).find((n) => n.id === 'core-group'))).toEqual([true, true, true])
    })

    test('a node that is not in the graph is dropped', () => {
        const prev = flowNodes([], top(withMerge))
        expect(flowNodes(prev, top(knot)).map((n) => n.id)).toEqual(KNOT_IDS)
    })
})

describe('flowEdges', () => {
    test('gives one library edge per wire', () => {
        const edges = flowEdges([], top(knot))
        expect(edges).toHaveLength(7)
        expect(edges[0]).toMatchObject({
            id: edgeId({ from: 'core', to: 'core-hidden', input: 'shapes' }),
            source: 'core',
            sourceHandle: 'out',
            target: 'core-hidden',
            targetHandle: 'shapes',
        })
        expect(edges[0].id).toBe('core>core-hidden.shapes')
    })

    test('a prev edge keeps its selection', () => {
        const prev = flowEdges([], top(knot)).map((e) =>
            e.id === 'core-colours>place.art' ? { ...e, selected: true } : e
        )
        const edges = flowEdges(prev, top(knot))
        expect(edges.find((e) => e.id === 'core-colours>place.art')!.selected).toBe(true)
        expect(edges.find((e) => e.id === 'place>border.art')!.selected).toBeFalsy()
    })

    test('an edge moves to the group when its node goes into one', () => {
        const prev = flowEdges([], top(knot))
        const grouped = groupItems(knot, ['core-hidden', 'core-pens'])
        const edges = flowEdges(prev, top(grouped))
        expect(edges.find((e) => e.id === 'core>core-hidden.shapes')).toMatchObject({
            source: 'core',
            target: 'g1',
            targetHandle: 'core-hidden.shapes',
        })
        expect(edges.find((e) => e.id === 'place>border.art')).toBe(prev.find((e) => e.id === 'place>border.art'))
    })

    test('an edge whose wire is gone is dropped', () => {
        const prev = flowEdges([], top(knot))
        const fewer = { ...knot, wires: knot.wires.slice(1) }
        expect(flowEdges(prev, top(fewer)).map((e) => e.id)).toEqual([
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
    test('gives the real wire for a connection to a group socket and to an outside item', () => {
        const wire = { from: 'core', to: 'core-hidden', input: 'shapes' }
        expect(
            wireOf(top(grid), {
                source: 'core-group',
                sourceHandle: 'core',
                target: 'core-hidden',
                targetHandle: 'shapes',
            })
        ).toEqual(wire)
        expect(
            wireOf(inside(), {
                source: 'core',
                sourceHandle: 'out',
                target: 'out:core-hidden',
                targetHandle: 'shapes',
            })
        ).toEqual(wire)
        // into a group
        const level = top(groupItems(knot, ['core-hidden', 'core-pens']))
        expect(
            wireOf(level, { source: 'core', sourceHandle: 'out', target: 'g1', targetHandle: 'core-hidden.shapes' })
        ).toEqual(wire)
    })

    test('every edge of a level gives its wire', () => {
        for (const level of [top(knot), top(grid), inside()]) {
            expect(flowEdges([], level).map((e) => wireOf(level, e))).toEqual(level.wires.map((w) => w.wire))
        }
    })

    test('a connection with no or an unknown handle is no wire', () => {
        const c = { source: 'core', sourceHandle: 'out', target: 'core-hidden', targetHandle: 'shapes' }
        expect(wireOf(top(knot), c)).not.toBeNull()
        for (const bad of [
            { targetHandle: null },
            { sourceHandle: null },
            { targetHandle: 'nope' },
            { source: 'nope' },
            { target: 'nope' },
        ])
            expect(wireOf(top(knot), { ...c, ...bad })).toBeNull()
    })

    test('a wire that this level would not show is refused', () => {
        const outputs = [{ handle: 'out', label: 'Output', type: 'art' as const, from: 'a' }]
        const inputs = [{ handle: 'art', label: 'Art', type: 'art' as const, wire: { to: 'b', input: 'art' } }]
        const item = { name: '', x: 0, y: 0, inputs, outputs }
        const level: Level = {
            items: [
                { ...item, id: 'out:a', kind: 'outside' },
                { ...item, id: 'out:b', kind: 'outside' },
                { ...item, id: 'g1', kind: 'group' },
            ],
            wires: [],
        }
        const c = (source: string, target: string) => ({ source, sourceHandle: 'out', target, targetHandle: 'art' })
        expect(wireOf(level, c('out:a', 'out:b'))).toBeNull()
        expect(wireOf(level, c('g1', 'g1'))).toBeNull()
        expect(wireOf(level, c('g1', 'out:b'))).not.toBeNull()
    })
})

/** A view of 1000 × 1000 with the middle of the top side of a new node at its centre, the node itself at x, y. */
const centredAt = (x: number, y: number) => ({ x: 400 - x, y: 500 - y, zoom: 1, width: 1000, height: 1000, top: 0 })

test('freeSpot moves a new node below what it would cover, by the heights of both', () => {
    const box = (y: number, inputs: number) => ({
        x: 0,
        y,
        inputs: Array.from({ length: inputs }, () => ({ label: 'Field', type: 'field' as const })),
        outputs: [null],
    })
    expect(freeSpot([box(0, 1)], 'noise', centredAt(200, 0))).toEqual({ x: 200, y: 0 })
    expect(freeSpot([box(0, 1)], 'noise', centredAt(199, 0)).y).toBeGreaterThan(0)
    // three inputs: three rows below the name
    const low = freeSpot([box(0, 3)], 'noise', centredAt(100, 75))
    expect(low.x).toBe(100)
    expect(low.y).toBeGreaterThanOrEqual(98)
    // Displace Points is as high itself
    expect(freeSpot([box(80, 1)], 'noise', centredAt(0, 0)).y).toBe(0)
    expect(freeSpot([box(80, 1)], 'displace-points', centredAt(0, 0)).y).toBeGreaterThanOrEqual(112)
    // Math shows the sockets of two params
    expect(freeSpot([box(60, 1)], 'noise', centredAt(0, 0)).y).toBe(0)
    expect(freeSpot([box(60, 1)], 'math', centredAt(0, 0)).y).toBeGreaterThanOrEqual(92)
})

describe('the visible area', () => {
    const view = { x: 0, y: 0, zoom: 1, width: 1000, height: 400, top: 84 }
    const math = {
        inputs: getNodeType('math')!.sockets!.map((label) => ({ label, type: 'number' as const })),
        outputs: [null],
    }
    const boxOf = ({ x, y }: { x: number; y: number }) => {
        const { width, height } = itemSize(math)
        return { x, y, right: x + width, bottom: y + height }
    }

    test('inView: not under the toolbar, outside or behind the zoom buttons and the minimap', () => {
        const at = (x: number, y: number, v = view) => inView(boxOf({ x, y }), v)
        expect(at(400, 84)).toBe(true)
        expect(at(400, 80)).toBe(false)
        expect(at(400, 324)).toBe(true)
        expect(at(400, 330)).toBe(false)
        expect(at(10, 200)).toBe(true)
        expect(at(10, 300)).toBe(false)
        expect(at(790, 200)).toBe(true)
        expect(at(790, 300)).toBe(false)
        expect(at(-5, 200)).toBe(false)
        expect(at(805, 200)).toBe(false)
        // the same place in another view
        expect(at(200, 160, { ...view, x: 0, y: 4, zoom: 0.5 })).toBe(true)
        expect(at(200, 158, { ...view, x: 0, y: 4, zoom: 0.5 })).toBe(false)
    })

    test('freeSpot: the centre, below it, then right and left, and out of view only when all is full', () => {
        const items: { x: number; y: number }[] = []
        const add = () => {
            const spot = freeSpot(
                items.map((i) => ({ ...math, ...i })),
                'math',
                view
            )
            items.push(spot)
            return spot
        }
        expect(add()).toEqual({ x: 400, y: 200 })
        expect(add()).toEqual({ x: 400, y: 316 })
        // the right column, from the toolbar down
        expect(add()).toEqual({ x: 620, y: 84 })
        expect(add()).toEqual({ x: 620, y: 200 })
        expect(add()).toEqual({ x: 620, y: 316 })
        expect(add()).toEqual({ x: 180, y: 84 })
        while (inView(boxOf(items.at(-1)!), view)) {
            add()
            expect(items.length).toBeLessThan(30)
        }
        // no two of them cover each other
        for (const a of items)
            for (const b of items)
                expect(a === b || Math.abs(a.x - b.x) >= 200 || Math.abs(a.y - b.y) >= itemSize(math).height).toBe(true)
        const last = items.pop()!
        expect(last.x).toBe(400)
        expect(last.y).toBeGreaterThan(316)
        expect(items.every((i) => inView(boxOf(i), view))).toBe(true)
    })
})

describe('revealView', () => {
    const boxOf = (i: ItemBox) => {
        const { width, height } = itemSize(i)
        return { x: i.x, y: i.y, right: i.x + width, bottom: i.y + height }
    }

    test('a copy at the right edge of a low editor: what was in view stays in view', () => {
        const { graph } = getTemplate('waves')!
        const copied = top(duplicateItems(graph, ['border'])).items
        const made = copied.filter((i) => i.id === 'n1')
        const others = copied.filter((i) => i.id !== 'n1')
        const border = others.find((i) => i.id === 'border')!
        // the right end of Border at the right end of the view
        const view = { x: 700 - border.x - 200, y: 70 - border.y, zoom: 1, width: 700, height: 200, top: 52 }
        const seen = others.filter((i) => inView(boxOf(i), view))
        expect(seen.map((i) => i.id)).toContain('border')
        expect(seen.length).toBeGreaterThan(1)
        const next = revealView(made, others, view)
        for (const i of [...made, ...seen]) expect(inView(boxOf(i), next), i.id).toBe(true)
    })

    // A very low editor after "Fit view": only the lowest items are at the height of the corners.
    test.each([
        { id: 'grid', copied: 'border', width: 500, x: 25, y: 97.9, zoom: 0.259 }, // needs a smaller zoom
        { id: 'waves', copied: 'border', width: 600, x: 27.5, y: 98, zoom: 0.25 }, // has the smallest one
    ])('a copy below the whole graph of $id: what was in view stays in view', ({ id, copied, ...at }) => {
        const { graph } = getTemplate(id)!
        const before = top(graph).items.map((i) => i.id)
        const items = top(duplicateItems(graph, [copied])).items
        const [made, others] = [false, true].map((old) => items.filter((i) => before.includes(i.id) === old))
        const view = { ...at, height: 160, top: 52 }
        const seen = others.filter((i) => inView(boxOf(i), view))
        expect(seen.length).toBeGreaterThan(4)
        const next = revealView(made, others, view)
        for (const i of [...made, ...seen]) expect(inView(boxOf(i), next), i.id).toBe(true)
    })

    test.each([1.7, 1.8, 1.9])('a new item at zoom %d in a very low editor is not behind the minimap', (zoom) => {
        const item = { x: 0, y: 0, inputs: [], outputs: [null] }
        // the item is right of the view
        const view = { x: 590, y: 90, zoom, width: 600, height: 160, top: 52 }
        const next = revealView([item], [], view)
        expect(inView(boxOf(item), next)).toBe(true)
        expect(next.zoom).toBe(zoom)
    })
})

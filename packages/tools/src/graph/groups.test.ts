import { describe, expect, it } from 'vitest'
import type { ParamValue } from '../define'
import { defaultParams } from '../params'
import { addNode, addSubGraph, connect, moveNodes, removeNodes, removeWires, showSocket } from './edit'
import { MAX_NODES, sanitizeGraph, structureKey, structureOf } from './graph'
import {
    duplicateItems,
    duplicateLimit,
    groupItems,
    groupLimit,
    groupPath,
    itemSize,
    levelOf,
    nodesIn,
    renameGroup,
    roomBelow,
    showOnGroup,
    ungroup,
} from './groups'
import { MAX_GROUP_DEPTH, MAX_GROUPS } from './limits'
import { getNodeType } from './nodes'
import { subGraphs } from './splits'
import type { Graph, GraphGroup, SocketType } from './types'
import { toolOf, valuesOf } from './values'
import { getTemplate, templates } from '../templates'

/** The Grid as atoms, with a second noise for the y direction. Position: 220 px for each node. */
function grid(): Graph {
    const nodes: [string, string][] = [
        ['noise', 'noise'],
        ['freq', 'frequency'],
        ['points', 'grid-points'],
        ['displace', 'displace-points'],
        ['lines', 'grid-lines'],
        ['wind', 'noise'],
        ['hidden', 'hidden-lines'],
        ['pens', 'fabric-pens'],
        ['colours', 'grid-colours'],
        ['plot', 'plot'],
    ]
    const wires: [string, string, string][] = [
        ['noise', 'freq', 'field'],
        ['freq', 'displace', 'x'],
        ['wind', 'displace', 'y'],
        ['points', 'displace', 'points'],
        ['displace', 'lines', 'points'],
        ['lines', 'hidden', 'shapes'],
        ['hidden', 'pens', 'shapes'],
        ['pens', 'colours', 'shapes'],
        ['colours', 'plot', 'art'],
    ]
    return {
        version: 1,
        nodes: nodes.map(([id, type], i) => ({
            id,
            type,
            x: 220 * i,
            y: 0,
            params: defaultParams(getNodeType(type)!.params),
        })),
        wires: wires.map(([from, to, input]) => ({ from, to, input })),
        exposed: [],
    }
}
const ATOMS = ['noise', 'freq', 'points', 'displace', 'lines']
const grouped = () => groupItems(grid(), ATOMS)
/** `displace` and `points` in g2, which is in g1 with the other atoms. */
const nested = () => groupItems(grouped(), ['displace', 'points'])

const groupOf = (g: Graph, id: string) => g.groups!.find((x) => x.id === id)!
const itemOf = (g: Graph, open: string | null, id: string) => levelOf(g, open).items.find((x) => x.id === id)!
const handles = (sockets: { handle: string }[]) => sockets.map((s) => s.handle)
const keyOf = (g: Graph) => structureKey(structureOf(g))

/** Runs `f` on a graph and checks that the input stays as it was. */
function pure(g: Graph, f: (g: Graph) => Graph): Graph {
    const before = structuredClone(g)
    const next = f(g)
    expect(g).toEqual(before)
    return next
}

describe('groupItems and ungroup', () => {
    it('group and ungroup give the same graph', () => {
        const one = pure(grid(), (g) => groupItems(g, ATOMS))
        expect(one.groups).toEqual([
            {
                id: 'g1',
                name: 'Group',
                x: 440,
                y: 0,
                inputs: [{ node: 'displace', input: 'y' }],
                outputs: ['lines'],
            },
        ])
        expect(pure(one, (g) => ungroup(g, 'g1'))).toStrictEqual(grid())

        const two = pure(one, (g) => groupItems(g, ['displace', 'points']))
        expect(groupOf(two, 'g2')).toMatchObject({ name: 'Group 2', parent: 'g1' })
        expect(ungroup(two, 'g2')).toStrictEqual(one)

        // a group in a group: dissolving the outer one keeps the inner one
        const outer = groupItems(one, ['g1', 'wind'])
        expect(groupPath(outer, 'g1').map((x) => x.id)).toEqual(['g2', 'g1'])
        expect(nodesIn(outer, 'g2')).toEqual([...ATOMS, 'wind'])
        expect(ungroup(outer, 'g2')).toStrictEqual(one)
    })

    it('gives a group of far away items a finite position', () => {
        const far = grid().nodes.map((n) => ({ ...n, x: 1.7e308, y: -1.7e308 }))
        const [group] = groupItems({ ...grid(), nodes: far }, ATOMS).groups!
        expect([group.x, group.y].every(Number.isFinite)).toBe(true)
    })

    it('refuses items that cannot be one group', () => {
        const g = grouped()
        for (const ids of [
            [],
            ['nope'],
            ['hidden', 'nope'],
            ['hidden', 'plot'],
            ['hidden', 'noise'],
            ['g1', 'noise'],
        ]) {
            expect(groupItems(g, ids), ids.join()).toBe(g)
            expect(groupLimit(g, ids), ids.join()).toBeNull()
        }
        expect(ungroup(g, 'nope')).toBe(g)
    })

    it('stops at the greatest depth and number, also when the new group goes around others', () => {
        let g = grid()
        for (let i = 0; i < MAX_GROUP_DEPTH; i++) {
            expect(groupLimit(g, ['noise'])).toBeNull()
            g = groupItems(g, ['noise'])
        }
        expect(groupPath(g, g.nodes[0].group!)).toHaveLength(MAX_GROUP_DEPTH)
        expect(groupItems(g, ['noise'])).toBe(g)
        expect(groupItems(g, ['g1'])).toBe(g)
        for (const id of ['noise', 'g1']) expect(groupLimit(g, [id])).toBe('depth')

        const empty = (i: number): GraphGroup => ({ id: `e${i}`, name: 'E', x: 0, y: 0, inputs: [], outputs: [] })
        const full = { ...grid(), groups: Array.from({ length: MAX_GROUPS }, (_, i) => empty(i)) }
        expect(groupItems(full, ['noise'])).toBe(full)
        expect(duplicateItems(full, ['e0'])).toBe(full)
        expect(groupLimit(full, ['noise'])).toBe('groups')
        expect(duplicateLimit(full, ['e0'])).toBe('groups')
        // refused at any number of groups
        for (const ids of [[], ['nope'], ['plot']]) expect(groupLimit(full, ids), ids.join()).toBeNull()

        const below = { ...full, groups: full.groups.slice(1) }
        expect(groupLimit(below, ['noise'])).toBeNull()
        expect(groupItems(below, ['noise']).groups).toHaveLength(MAX_GROUPS)
        expect(duplicateLimit(below, ['e1'])).toBeNull()
        expect(duplicateItems(below, ['e1']).groups).toHaveLength(MAX_GROUPS)
    })
})

it('no group edit changes the structure key', () => {
    const key = keyOf(grid())
    const one = grouped()
    const named = renameGroup(one, 'g1', '  Warped Grid ')
    expect(groupOf(named, 'g1').name).toBe('Warped Grid')
    const shown = showOnGroup(named, 'g1', { node: 'freq', input: 'field' }, true)
    const free = showOnGroup(removeWires(named, [grid().wires[0]]), 'g1', { node: 'freq', input: 'field' }, true)
    expect(groupOf(free, 'g1').inputs).toHaveLength(2)
    for (const g of [one, named, shown, ungroup(shown, 'g1')]) expect(keyOf(g)).toBe(key)
})

it('renames to at most 40 characters and never to an empty name', () => {
    const g = grouped()
    expect(renameGroup(g, 'g1', '   ')).toBe(g)
    expect(renameGroup(g, 'g1', 'Group')).toBe(g)
    expect(renameGroup(g, 'nope', 'A')).toBe(g)
    expect(groupOf(renameGroup(g, 'g1', 'x'.repeat(50)), 'g1').name).toBe('x'.repeat(40))
})

describe('levelOf', () => {
    const input = (to: string, key: string, label: string, type: SocketType, handle = key) => ({
        handle,
        label,
        type,
        wire: { to, input: key },
    })
    const output = (from: string, type: SocketType, handle = 'out', label = 'Output') => ({ handle, label, type, from })

    it('a crossing wire connects to the group in the level above and to an outside item in the open group', () => {
        const g = grouped()
        const wire = (i: number, source: string, sourceHandle: string, target: string, targetHandle: string) => ({
            wire: g.wires[i],
            source,
            sourceHandle,
            target,
            targetHandle,
        })
        const node = { kind: 'node', y: 0 }
        const top = {
            items: [
                { ...node, id: 'wind', name: 'Noise 2', x: 1100, inputs: [], outputs: [output('wind', 'field')] },
                {
                    ...node,
                    id: 'hidden',
                    name: 'Hidden Lines',
                    x: 1320,
                    inputs: [input('hidden', 'shapes', 'Shapes', 'shapes')],
                    outputs: [output('hidden', 'shapes')],
                },
                {
                    ...node,
                    id: 'pens',
                    name: getNodeType('fabric-pens')!.name,
                    x: 1540,
                    inputs: [input('pens', 'shapes', 'Shapes', 'shapes')],
                    outputs: [output('pens', 'shapes')],
                },
                {
                    ...node,
                    id: 'colours',
                    name: 'Grid Colours',
                    x: 1760,
                    inputs: [input('colours', 'shapes', 'Shapes', 'shapes')],
                    outputs: [output('colours', 'art')],
                },
                {
                    ...node,
                    id: 'plot',
                    name: 'Plot',
                    x: 1980,
                    inputs: [input('plot', 'art', 'Art', 'art')],
                    outputs: [],
                },
                {
                    id: 'g1',
                    kind: 'group',
                    name: 'Group',
                    x: 440,
                    y: 0,
                    inputs: [input('displace', 'y', 'y · Displace Points', 'field', 'displace.y')],
                    outputs: [output('lines', 'shapes', 'lines', 'Grid Lines')],
                },
            ],
            wires: [
                wire(2, 'wind', 'out', 'g1', 'displace.y'),
                wire(5, 'g1', 'lines', 'hidden', 'shapes'),
                wire(6, 'hidden', 'out', 'pens', 'shapes'),
                wire(7, 'pens', 'out', 'colours', 'shapes'),
                wire(8, 'colours', 'out', 'plot', 'art'),
            ],
        }
        expect(levelOf(g, null)).toEqual(top)
        expect(levelOf(g, 'nope')).toEqual(top)

        const open = levelOf(g, 'g1')
        expect(open.items).toEqual([
            { ...node, id: 'noise', name: 'Noise', x: 0, inputs: [], outputs: [output('noise', 'field')] },
            {
                ...node,
                id: 'freq',
                name: 'Frequency',
                x: 220,
                inputs: [input('freq', 'field', 'Field', 'field')],
                outputs: [output('freq', 'field')],
            },
            { ...node, id: 'points', name: 'Grid Points', x: 440, inputs: [], outputs: [output('points', 'points')] },
            {
                ...node,
                id: 'displace',
                name: 'Displace Points',
                x: 660,
                inputs: [
                    input('displace', 'points', 'Points', 'points'),
                    input('displace', 'x', 'x', 'field'),
                    input('displace', 'y', 'y', 'field'),
                ],
                outputs: [output('displace', 'points')],
            },
            {
                ...node,
                id: 'lines',
                name: 'Grid Lines',
                x: 880,
                inputs: [input('lines', 'points', 'Points', 'points')],
                outputs: [output('lines', 'shapes')],
            },
            {
                id: 'out:wind',
                kind: 'outside',
                name: 'Noise 2',
                x: -220,
                y: 0,
                inputs: [],
                outputs: [output('wind', 'field')],
            },
            {
                id: 'out:hidden',
                kind: 'outside',
                name: 'Hidden Lines',
                x: 1100,
                y: 0,
                inputs: [input('hidden', 'shapes', 'Shapes', 'shapes')],
                outputs: [],
            },
        ])
        expect(open.wires).toEqual([
            wire(0, 'noise', 'out', 'freq', 'field'),
            wire(1, 'freq', 'out', 'displace', 'x'),
            wire(2, 'out:wind', 'out', 'displace', 'y'),
            wire(3, 'points', 'out', 'displace', 'points'),
            wire(4, 'displace', 'out', 'lines', 'points'),
            wire(5, 'lines', 'out', 'out:hidden', 'shapes'),
        ])
    })

    it('a wire between groups in two groups shows on each level', () => {
        // g1 (lines) in g2, g3 (hidden) in g4
        let g = groupItems(groupItems(grid(), ['lines']), ['g1', 'displace'])
        g = groupItems(groupItems(g, ['hidden']), ['g3', 'pens'])
        const at = (open: string | null) =>
            levelOf(g, open)
                .wires.filter((w) => w.wire.from === 'lines')
                .map((w) => [w.source, w.sourceHandle, w.target, w.targetHandle])
        expect(at(null)).toEqual([['g2', 'lines', 'g4', 'hidden.shapes']])
        expect(at('g2')).toEqual([['g1', 'lines', 'out:hidden', 'shapes']])
        expect(at('g1')).toEqual([['lines', 'out', 'out:hidden', 'shapes']])
        expect(at('g4')).toEqual([['out:lines', 'out', 'g3', 'hidden.shapes']])
        expect(at('g3')).toEqual([['out:lines', 'out', 'hidden', 'shapes']])
    })

    it('an outside node that is source and target is one item, and outside items do not overlap', () => {
        // freq → displace and noise → freq cross the border of a group with noise and displace
        const g = groupItems(grid(), ['noise', 'displace'])
        const outside = levelOf(g, 'g1').items.filter((x) => x.kind === 'outside')
        expect(outside.map((x) => x.id)).toEqual(['out:freq', 'out:points', 'out:lines', 'out:wind'])
        expect(handles(outside[0].inputs)).toEqual(['field'])
        expect(handles(outside[0].outputs)).toEqual(['out'])
        const left = outside.filter((x) => x.x < 0)
        expect(left.map((x) => x.id)).toEqual(['out:freq', 'out:points', 'out:wind'])
        left.slice(1).forEach((x, i) => expect(x.y - left[i].y).toBeGreaterThanOrEqual(72))
    })
})

describe('border sockets', () => {
    it('a border socket stays after its wire is removed', () => {
        const g = grouped()
        const free = removeWires(g, [g.wires[2], g.wires[5]])
        expect(handles(itemOf(free, null, 'g1').inputs)).toEqual(['displace.y'])
        expect(handles(itemOf(free, null, 'g1').outputs)).toEqual(['lines'])
        // also the socket of a wire that `connect` made
        const wire = { from: 'wind', to: 'freq', input: 'field' }
        const again = removeWires(
            pure(g, (x) => connect(x, wire)),
            [wire]
        )
        expect(handles(itemOf(again, null, 'g1').inputs)).toEqual(['displace.y', 'freq.field'])
        expect(connect(g, { from: 'points', to: 'lines', input: 'points' }).groups).toEqual(g.groups)
    })

    it('a wire into a nested group shows on both borders', () => {
        const free = removeWires(nested(), [grid().wires[2]])
        // no stored socket: the wire alone shows it
        const bare: Graph = { ...nested(), groups: free.groups!.map((x) => ({ ...x, inputs: [], outputs: [] })) }
        for (const g of [bare, connect({ ...bare, wires: free.wires }, grid().wires[2])]) {
            expect(handles(itemOf(g, null, 'g1').inputs)).toEqual(['displace.y'])
            expect(handles(itemOf(g, 'g1', 'g2').inputs)).toContain('displace.y')
            expect(levelOf(g, 'g2').items.map((x) => x.id)).toContain('out:wind')
            expect(levelOf(g, null).wires.filter((w) => w.wire.from === 'wind')).toMatchObject([
                { source: 'wind', target: 'g1', targetHandle: 'displace.y' },
            ])
        }
        // `connect` stored it on both
        const stored = connect({ ...bare, wires: free.wires }, grid().wires[2])
        for (const id of ['g1', 'g2']) expect(groupOf(stored, id).inputs).toEqual([{ node: 'displace', input: 'y' }])
        // a wire between two nodes in g1 does not cross g1
        expect(groupOf(connect({ ...bare, wires: [] }, grid().wires[1]), 'g1').inputs).toEqual([])
    })

    it('shows a socket one border at a time and hides only a free one', () => {
        const g = nested()
        const socket = { node: 'displace', input: 'x' }
        const free = removeWires(g, [grid().wires[1]])
        // g2 has the socket from the wire that it was made with: hide it first
        const hidden = pure(free, (x) => showOnGroup(x, 'g2', socket, false))
        expect(groupOf(hidden, 'g2').inputs).not.toContainEqual(socket)
        expect(showOnGroup(hidden, 'g2', socket, false)).toBe(hidden)
        expect(showOnGroup(hidden, 'g1', socket, true)).toBe(hidden)
        const inner = showOnGroup(hidden, 'g2', socket, true)
        expect(showOnGroup(inner, 'g2', socket, true)).toBe(inner)
        const both = showOnGroup(inner, 'g1', socket, true)
        expect(groupOf(both, 'g1').inputs).toContainEqual(socket)

        expect(groupOf(showOnGroup(g, 'g1', { node: 'noise' }, true), 'g1').outputs).toEqual(['lines', 'noise'])
        // a wired socket, a socket that does not exist, a node outside
        expect(showOnGroup(g, 'g2', socket, false)).toBe(g)
        expect(showOnGroup(g, 'g1', { node: 'lines' }, false)).toBe(g)
        expect(showOnGroup(g, 'g1', { node: 'noise', input: 'constructor' }, true)).toBe(g)
        expect(showOnGroup(g, 'g1', { node: 'hidden' }, true)).toBe(g)
        expect(showOnGroup(g, 'nope', { node: 'noise' }, true)).toBe(g)
    })
})

it('itemSize counts a row for a single input that is a number or whose label says more than its type', () => {
    const height = (...inputs: [string, SocketType][]) =>
        itemSize({ inputs: inputs.map(([label, type]) => ({ label, type })), outputs: [null] }).height
    expect(height(['Field', 'field'])).toBe(height())
    expect(height(['Shapes', 'shapes'])).toBe(height())
    expect(height(['Pattern', 'field'])).toBeGreaterThan(height())
    expect(height(['Time', 'number'])).toBeGreaterThan(height())
    expect(height(['Field', 'field'], ['Time', 'number'])).toBe(height(['a', 'field'], ['b', 'field']))
})

it('no item covers another one in the templates and in the groups to add', () => {
    const added = [...subGraphs.keys()].map((type) => addSubGraph(getTemplate('import')!.graph, type, { x: 0, y: 900 }))
    for (const g of [...templates.map((t) => t.graph), ...added]) {
        for (const open of [null, ...(g.groups ?? []).map((x) => x.id)]) {
            const { items } = levelOf(g, open)
            for (const item of items) {
                // the items of one line are side by side, closer than the largest width
                const others = items.filter((i) => i.y !== item.y)
                expect(roomBelow([item], others), `${open} ${item.name}`).toBe(0)
            }
        }
    }
})

describe('ungroup next to other items', () => {
    const at = (g: Graph) => Object.fromEntries([...g.nodes, ...(g.groups ?? [])].map((x) => [x.id, [x.x, x.y]]))
    /** `hidden` moved to a place on the content of the closed group g1. */
    const covered = (y: number) => moveNodes(grouped(), [{ id: 'hidden', x: 230, y }])

    it('moves the content down as a block until it is free', () => {
        const g = covered(10)
        const before = at(g)
        const after = at(pure(g, (x) => ungroup(x, 'g1')))
        const down = after.freq[1] - before.freq[1]
        expect(down).toBeGreaterThan(0)
        for (const id of ATOMS) expect(after[id]).toEqual([before[id][0], before[id][1] + down])
        for (const id of ['hidden', 'pens', 'wind', 'plot']) expect(after[id]).toEqual(before[id])
        // free: a second time there is nothing to move
        const again = groupItems(ungroup(g, 'g1'), ATOMS)
        expect(at(ungroup(again, 'g1'))).toEqual(after)
    })

    it('passes every item in its way, and moves an inner group but not its content', () => {
        const wall = moveNodes(covered(10), [
            { id: 'pens', x: 660, y: 120 },
            { id: 'colours', x: 0, y: 260 },
        ])
        const g = groupItems(wall, ['displace', 'points'])
        const before = at(g)
        const next = ungroup(g, 'g1')
        const after = at(next)
        const down = after.noise[1]
        expect(down).toBeGreaterThan(260)
        expect(after.g2).toEqual([before.g2[0], before.g2[1] + down])
        expect(after.displace).toEqual(before.displace)
        expect(at(ungroup(groupItems(next, ['noise', 'freq', 'lines', 'g2']), 'g1'))).toEqual(after)
    })

    it('leaves the content when the items only come near it', () => {
        const g = covered(80)
        expect(at(ungroup(g, 'g1')).freq).toEqual([220, 0])
    })
})

describe('duplicateItems', () => {
    async function art(g: Graph) {
        const tool = toolOf(g)
        const p = valuesOf(g)
        const ctx = { frame: { w: 100, h: 150 } }
        return tool.lineArt(p, ctx, await tool.prepare?.(p, ctx))
    }

    it('duplicates a group with values, pins, inner and incoming wires', async () => {
        const g = renameGroup(nested(), 'g1', 'Warped Grid')
        const values: Record<string, Record<string, ParamValue>> = {
            noise: { seed: 7 },
            points: { columns: 12, rows: 9 },
            displace: { xAmount: 0.2, yAmount: 0.1 },
        }
        for (const n of g.nodes) if (values[n.id]) n.params = { ...n.params, ...values[n.id] }
        g.nodes[0].label = 'Breeze'
        g.exposed = ['noise.seed', 'hidden.nope']

        const next = pure(g, (x) => duplicateItems(x, ['g1']))
        // noise n1, freq n2, points n3, displace n4, lines n5
        expect(next.nodes.slice(0, g.nodes.length)).toEqual(g.nodes)
        const copies = next.nodes.slice(g.nodes.length)
        const groupIds: Record<string, string> = { g1: 'g3', g2: 'g4' }
        expect(copies).toEqual(
            g.nodes.filter((n) => n.group).map((n, i) => ({ ...n, id: `n${i + 1}`, group: groupIds[n.group!] }))
        )
        expect(next.exposed).toEqual([...g.exposed, 'n1.seed'])
        expect(next.wires.slice(g.wires.length)).toEqual([
            { from: 'n1', to: 'n2', input: 'field' },
            { from: 'n2', to: 'n4', input: 'x' },
            { from: 'wind', to: 'n4', input: 'y' },
            { from: 'n3', to: 'n4', input: 'points' },
            { from: 'n4', to: 'n5', input: 'points' },
        ])
        expect(next.groups!.slice(0, 2)).toEqual(g.groups)
        expect(next.groups!.slice(2)).toEqual([
            {
                id: 'g3',
                name: 'Warped Grid 2',
                x: 440,
                // below the original, which has a row for its input
                y: 94,
                inputs: [{ node: 'n4', input: 'y' }],
                outputs: ['n5'],
            },
            {
                ...groupOf(g, 'g2'),
                id: 'g4',
                name: 'Group 3',
                parent: 'g3',
                x: 550,
                y: 0,
                inputs: expect.anything(),
                outputs: ['n4'],
            },
        ])

        const before = await art(g)
        expect(before.length).toBeGreaterThan(0)
        const swapped = connect(next, { from: 'n5', to: 'hidden', input: 'shapes' })
        expect(swapped).not.toBe(next)
        expect(await art(swapped)).toEqual(before)
    })

    it('gives a copied group a free name of at most 40 characters', () => {
        const copyOf = (name: string) => {
            const g = renameGroup(grouped(), 'g1', name)
            const one = duplicateItems(g, ['g1'])
            return [one, duplicateItems(one, ['g2'])].map((x) => x.groups!.at(-1)!.name)
        }
        expect(copyOf('Warped Grid')).toEqual(['Warped Grid 2', 'Warped Grid 3'])
        expect(copyOf('x'.repeat(40))).toEqual([`${'x'.repeat(38)} 2`, `${'x'.repeat(38)} 3`])
        // a number too large to count on from is part of the name
        expect(copyOf('A 99999999999999999999')[0]).toBe('A 99999999999999999999 2')
    })

    it('copies a node into its own group and never the Plot node', () => {
        const next = duplicateItems(grouped(), ['freq', 'plot'])
        expect(next.nodes.slice(10)).toMatchObject([{ id: 'n1', type: 'frequency', group: 'g1' }])
        const g = grouped()
        expect(duplicateItems(g, ['plot', 'nope'])).toBe(g)
    })

    it('puts the copies below as a block, clear of their originals and of other items', () => {
        const wall = moveNodes(grid(), [{ id: 'pens', x: 660, y: 150 }])
        const next = pure(wall, (x) => duplicateItems(x, ['points', 'displace']))
        const at = (id: string) => next.nodes.find((n) => n.id === id)!
        // the copies n1 and n2 keep their places to each other, below Row and Column Pens (32 high)
        expect(at('n1')).toMatchObject({ x: 440, y: at('n2').y })
        expect(at('n2').x).toBe(660)
        expect(at('n2').y).toBeGreaterThanOrEqual(150 + 32)
        for (const n of wall.nodes) expect(at(n.id)).toEqual(n)
    })

    it('changes nothing when the graph would have too many nodes', () => {
        const base = grouped()
        const more = Array.from({ length: MAX_NODES - 14 }, (_, i) => ({ ...grid().nodes[0], id: `s${i}` }))
        const g = { ...base, nodes: [...base.nodes, ...more] }
        expect(duplicateItems(g, ['g1'])).toBe(g)
        expect(duplicateLimit(g, ['g1'])).toBe('nodes')
        const four = ['noise', 'freq', 'points', 'displace']
        expect(duplicateLimit(g, four)).toBeNull()
        const full = duplicateItems(g, four)
        expect(full.nodes).toHaveLength(MAX_NODES)
        expect(duplicateLimit(full, ['noise'])).toBe('nodes')
        // nothing to copy: not the limit
        for (const ids of [[], ['plot']]) expect(duplicateLimit(full, ids), ids.join()).toBeNull()
    })
})

describe('the other edits', () => {
    it('removes a group with its content and never the Plot node', () => {
        const next = pure(nested(), (g) => removeNodes(g, ['g1', 'plot']))
        expect(next.nodes.map((n) => n.id)).toEqual(['wind', 'hidden', 'pens', 'colours', 'plot'])
        expect(next).not.toHaveProperty('groups')
        expect(next.wires).toEqual(grid().wires.slice(6))
        // a node that goes away leaves the borders
        const one = removeNodes(nested(), ['displace'])
        expect(one.groups!.map((x) => x.inputs)).toEqual([[], []])
        expect(groupOf(one, 'g2').outputs).toEqual([])
        // an empty group stays until it is removed itself
        const empty = removeNodes(grouped(), ATOMS)
        expect(empty.groups).toHaveLength(1)
        expect(removeNodes(empty, ['g1'])).not.toHaveProperty('groups')
    })

    it('moves a group and not its content', () => {
        const g = grouped()
        const next = pure(g, (x) => moveNodes(x, [{ id: 'g1', x: 5, y: 6 }]))
        expect(groupOf(next, 'g1')).toEqual({ ...groupOf(g, 'g1'), x: 5, y: 6 })
        expect(next.nodes).toEqual(g.nodes)
        expect(moveNodes(next, [{ id: 'g1', x: 5, y: 6 }])).toBe(next)
    })

    it('adds a node to a group, with an id that no group has', () => {
        const g = grouped()
        g.groups![0].id = 'n1'
        for (const n of g.nodes) if (n.group) n.group = 'n1'
        const next = addNode(g, 'noise', { x: 0, y: 0 }, getNodeType, 'n1')
        expect(next.nodes[10]).toMatchObject({ id: 'n2', group: 'n1' })
        expect(addNode(g, 'noise', { x: 0, y: 0 }, getNodeType, 'nope')).toBe(g)
    })
})

describe('Review Focus 4: repairs hostile group data and keeps the nodes', () => {
    const group = (id: unknown, more: object = {}) => ({ id, name: 'A', x: 1, y: 2, inputs: [], outputs: [], ...more })
    /** The stored graph (through JSON) with these groups, and `noise` in the group `inside`. */
    const load = (groups: unknown, inside: unknown = 'a') => {
        const raw = JSON.parse(JSON.stringify({ ...grid(), groups })) as { nodes: Record<string, unknown>[] }
        raw.nodes[0].group = inside
        const g = sanitizeGraph(raw)!
        expect(g.nodes.map((n) => n.id)).toEqual(grid().nodes.map((n) => n.id))
        expect(g.wires).toEqual(grid().wires)
        return g
    }
    const parents = (g: Graph) => Object.fromEntries((g.groups ?? []).map((x) => [x.id, x.parent]))

    it('keeps a valid graph with groups', () => {
        const g = nested()
        expect(sanitizeGraph(structuredClone(g))).toStrictEqual(g)
        expect(sanitizeGraph(grid())).not.toHaveProperty('groups')
    })

    it('drops a group with a bad id, the id of a node or a used id', () => {
        const proto = JSON.parse('{"id":"__proto__","__proto__":{"id":"b"},"name":"P"}')
        const g = load(
            [null, 3, {}, group(4), group(''), group('1x'), group('noise'), proto, group('a'), group('a', { x: 9 })],
            'a'
        )
        expect(g.groups).toEqual([group('a')])
        expect(g.nodes[0].group).toBe('a')
        for (const bad of [{ length: 5 }, 'abc', null, [], [group('noise')]]) {
            const none = load(bad)
            expect(none).not.toHaveProperty('groups')
            expect(none.nodes[0]).not.toHaveProperty('group')
        }
    })

    it('reads no inherited property', () => {
        const inherited = Object.create({ id: 'a', name: 'A' }) as object
        expect(sanitizeGraph({ ...grid(), groups: [inherited] })).not.toHaveProperty('groups')
        expect(load([group('a')], 'constructor').nodes[0]).not.toHaveProperty('group')
        expect(load([group('a')], '__proto__').nodes[0]).not.toHaveProperty('group')
        expect(parents(load([group('a', { parent: 'constructor' }), group('b', { parent: '__proto__' })]))).toEqual({
            a: undefined,
            b: undefined,
        })
        // `constructor` is a valid id
        const g = load([group('constructor', { outputs: ['noise', 'constructor'] })], 'constructor')
        expect(g.nodes[0].group).toBe('constructor')
        expect(g.groups).toEqual([group('constructor', { outputs: ['noise'] })])
    })

    it('repairs names and positions', () => {
        const g = load([group('a', { name: ' ' + 'x'.repeat(50), x: 'q', y: null }), group('b', { name: 3 })])
        expect(g.groups).toEqual([group('a', { name: 'x'.repeat(40), x: 0, y: 0 }), group('b', { name: 'Group' })])
    })

    it('takes away a missing, own or cyclic parent', () => {
        const chain = (...pairs: [string, unknown][]) => pairs.map(([id, parent]) => group(id, { parent }))
        const g = load(
            chain(['a', 'zz'], ['b', 'b'], ['c', 'd'], ['d', 'e'], ['e', 'c'], ['f', 'c'], ['h', 'f'], ['i', 7])
        )
        expect(parents(g)).toEqual({
            a: undefined,
            b: undefined,
            c: undefined,
            d: undefined,
            e: undefined,
            f: 'c',
            h: 'f',
            i: undefined,
        })
    })

    it('cuts a chain of 100 parents at the greatest depth and reads no more groups', () => {
        const chain = Array.from({ length: MAX_GROUPS + 50 }, (_, i) => group(`p${i}`, { parent: `p${i + 1}` }))
        const g = load(chain, 'p0')
        expect(g.groups).toHaveLength(MAX_GROUPS)
        const depths = g.groups!.map((x) => groupPath(g, x.id).length)
        expect(Math.max(...depths)).toBe(MAX_GROUP_DEPTH)
        expect(sanitizeGraph(g)).toStrictEqual(g)
    })

    it('never puts the Plot node in a group', () => {
        const raw = { ...grid(), groups: [group('a')] }
        for (const n of raw.nodes) n.group = 'a'
        const g = sanitizeGraph(raw)!
        expect(nodesIn(g, 'a')).toEqual(
            grid()
                .nodes.map((n) => n.id)
                .filter((id) => id !== 'plot')
        )
        expect(g.nodes[9]).not.toHaveProperty('group')
    })

    it('keeps real border sockets of nodes inside, one time each', () => {
        const raw = nested() as unknown as { groups: Record<string, unknown>[] }
        const x = { node: 'displace', input: 'x' }
        raw.groups[0].inputs = [
            null,
            'displace.x',
            { ...x, more: 1 },
            x,
            { node: 'displace', input: 'constructor' },
            { node: 'displace' },
            { node: 'constructor', input: 'x' },
            { node: 'hidden', input: 'shapes' },
        ]
        raw.groups[0].outputs = ['lines', 'lines', 'displace', 'hidden', 'plot', '__proto__', 4]
        // a node of g1 that is not in g2
        raw.groups[1].inputs = [{ node: 'freq', input: 'field' }]
        raw.groups[1].outputs = ['noise']
        raw.groups.push(group('g3', { inputs: { length: 3 }, outputs: 'noise' }))
        const g = sanitizeGraph(raw)!
        expect(g.groups).toMatchObject([
            { inputs: [x], outputs: ['lines', 'displace'] },
            { inputs: [], outputs: [] },
            { inputs: [], outputs: [] },
        ])
        expect(Object.keys(g.groups![0].inputs[0])).toEqual(['node', 'input'])
    })
})

describe('number sockets', () => {
    /** The grid with the atoms in g1 and a Number (n1) outside, wired into the time of `noise`. */
    const TIME = { from: 'n1', to: 'noise', input: 'time' }
    const timed = () => connect(addNode(grouped(), 'number', { x: -300, y: 0 }), TIME)
    const time = {
        label: getNodeType('noise')!.params.time.label,
        type: 'number',
        wire: { to: 'noise', input: 'time' },
    }

    it('Review Focus 4: a number wire across a border', () => {
        const g = timed()
        expect(groupOf(g, 'g1').inputs).toContainEqual({ node: 'noise', input: 'time' })
        const handle = 'noise.time'
        expect(itemOf(g, null, 'g1').inputs).toContainEqual({ ...time, handle, label: `${time.label} · Noise` })
        expect(levelOf(g, null).wires).toContainEqual({
            wire: TIME,
            source: 'n1',
            sourceHandle: 'out',
            target: 'g1',
            targetHandle: handle,
        })
        expect(itemOf(g, 'g1', 'noise').inputs).toEqual([{ ...time, handle: 'time' }])
        expect(itemOf(g, 'g1', 'out:n1').outputs).toMatchObject([{ type: 'number', from: 'n1' }])
        expect(levelOf(g, 'g1').wires).toContainEqual({
            wire: TIME,
            source: 'out:n1',
            sourceHandle: 'out',
            target: 'noise',
            targetHandle: 'time',
        })

        const flat = pure(g, (x) => ungroup(x, 'g1'))
        expect(flat.wires).toEqual(g.wires)
        expect(itemOf(flat, null, 'noise').inputs).toEqual([{ ...time, handle: 'time' }])
        const again = pure(flat, (x) => groupItems(x, ATOMS))
        expect(again.wires).toEqual(g.wires)
        expect(handles(itemOf(again, null, 'g1').inputs).sort()).toEqual(['displace.y', handle])

        const twice = pure(g, (x) => duplicateItems(x, ['g1']))
        // the copy of `noise` is n2
        expect(twice.wires).toContainEqual({ ...TIME, to: 'n2' })
        expect(twice.nodes.find((n) => n.id === 'n2')!.sockets).toEqual(['time'])
        expect(handles(itemOf(twice, null, 'g2').inputs)).toContain('n2.time')
    })

    it('a wired socket cannot be hidden; a hidden one leaves the borders', () => {
        const g = groupItems(timed(), ['noise', 'freq'])
        const socket = { node: 'noise', input: 'time' }
        const borders = (x: Graph) => x.groups!.map((b) => b.inputs.some((s) => s.node === 'noise'))
        expect(borders(g)).toEqual([true, true])
        expect(showSocket(g, 'noise', 'time', false)).toBe(g)
        const free = removeWires(g, [TIME])
        expect(handles(itemOf(free, 'g2', 'noise').inputs)).toEqual(['time'])
        expect(handles(itemOf(free, null, 'g1').inputs)).toContain('noise.time')

        const hidden = pure(free, (x) => showSocket(x, 'noise', 'time', false))
        expect(borders(hidden)).toEqual([false, false])
        expect(groupOf(hidden, 'g1').inputs).toEqual([{ node: 'displace', input: 'y' }])
        expect(itemOf(hidden, 'g2', 'noise').inputs).toEqual([])
        // a hidden socket cannot go on a border, a shown one can
        expect(showOnGroup(hidden, 'g2', socket, true)).toBe(hidden)
        const shown = showOnGroup(showSocket(hidden, 'noise', 'time', true), 'g2', socket, true)
        expect(groupOf(shown, 'g2').inputs).toContainEqual(socket)
        expect(borders(removeNodes(shown, ['noise']))).toEqual([false, false])
    })

    it('lists the declared inputs, then the shown params in the order of the params', () => {
        let g = grid()
        for (const key of ['yAmount', 'xAmount']) g = showSocket(g, 'displace', key, true)
        expect(handles(itemOf(g, null, 'displace').inputs)).toEqual(['points', 'x', 'y', 'xAmount', 'yAmount'])
    })

    it('a stored border keeps a param only when its socket shows', () => {
        const entries = [
            { node: 'noise', input: 'time' },
            { node: 'noise', input: 'seed' },
            { node: 'points', input: 'columns' },
        ]
        const load = (g: Graph) => {
            const raw = { ...g, groups: g.groups!.map((x) => ({ ...x, inputs: entries })) }
            return sanitizeGraph(JSON.parse(JSON.stringify(raw)))!.groups![0].inputs
        }
        // `time` has a wire only, `columns` is in `sockets` only
        const g = showSocket(timed(), 'points', 'columns', true)
        delete g.nodes.find((n) => n.id === 'noise')!.sockets
        expect(load(g)).toEqual([entries[0], entries[2]])
    })
})

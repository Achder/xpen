import { describe, expect, it } from 'vitest'
import type { ParamSpec } from '../define'
import { gridSheet } from '../grid/grid'
import { getTemplate, templates } from '../templates'
import {
    addNode,
    addSubGraph,
    canConnect,
    connect,
    connectWithValue,
    hasRoom,
    moveNodes,
    pinLimit,
    removeNodes,
    removeWires,
    setExposed,
    showSocket,
    wireLimit,
} from './edit'
import { MAX_NODES, sanitizeGraph, socketType, structureKey, structureOf } from './graph'
import { borderLimit, duplicateItems, duplicateLimit, groupItems, groupPath, nodesIn, showOnGroup } from './groups'
import { MAX_EXPOSED, MAX_GROUP_DEPTH, MAX_GROUPS, MAX_SOCKETS, MAX_WIRES } from './limits'
import { getNodeType, nodeTypes } from './nodes'
import { graphOf, testTypes } from './test-nodes'
import type { Graph } from './types'
import { toolOf, valuesOf } from './values'

const G = () =>
    graphOf(
        [
            ['a', 'src'],
            ['i', 'inset'],
            ['o', 'out'],
        ],
        [
            ['a', 'i', 'art'],
            ['i', 'o', 'art'],
        ]
    )
/** Runs `f` on a graph and checks that the input stays as it was. */
function pure(f: (g: Graph) => Graph, g = G()): Graph {
    const before = structuredClone(g)
    const next = f(g)
    expect(g).toEqual(before)
    return next
}

describe('addNode', () => {
    it('adds a node with default params at a position', () => {
        const g = G()
        const one = pure((x) => addNode(x, 'src', { x: 3, y: 4 }, testTypes))
        const n = one.nodes[one.nodes.length - 1]
        expect(n).toEqual({ id: 'n1', type: 'src', x: 3, y: 4, params: g.nodes[0].params })
        expect(one.exposed).toEqual(g.exposed)
        const two = addNode(one, 'inset', { x: 0, y: 0 }, testTypes)
        expect(two.nodes[two.nodes.length - 1].id).toBe('n2')
    })

    it('gives the same graph when it cannot add', () => {
        const g = G()
        expect(addNode(g, 'nope', { x: 0, y: 0 }, testTypes)).toBe(g)
        expect(addNode(g, 'out', { x: 0, y: 0 }, testTypes)).toBe(g)
        expect(addNode(g, 'src', { x: NaN, y: 0 }, testTypes)).toBe(g)
        expect(addNode(g, 'src', { x: 0, y: Infinity }, testTypes)).toBe(g)
        const full = { ...g, nodes: Array.from({ length: MAX_NODES }, (_, i) => ({ ...g.nodes[0], id: `s${i}` })) }
        expect(addNode(full, 'src', { x: 0, y: 0 }, testTypes)).toBe(full)
    })
})

describe('addSubGraph', () => {
    const swirly = getTemplate('swirly')!.graph
    const add = (g: Graph, group?: string | null) => addSubGraph(g, 'warped-grid', { x: 30, y: 40 }, group)
    const groupIds = (g: Graph) => (g.groups ?? []).map((x) => x.id)

    it('adds a Warped Grid group', async () => {
        const g = pure((x) => add(x), swirly)
        expect(g.groups).toEqual([{ id: 'n1-group', name: 'Warped Grid', x: 30, y: 40, inputs: [], outputs: ['n1'] }])
        expect(sanitizeGraph(g)).toEqual(g)
        // the same objects: a loaded file in another node stays
        swirly.nodes.forEach((n, i) => expect(g.nodes[i]).toBe(n))
        const pins = g.exposed.slice(swirly.exposed.length)
        const own = g.nodes.slice(swirly.nodes.length)
        expect(pins.sort()).toEqual(own.flatMap((n) => Object.keys(n.params).map((key) => `${n.id}.${key}`)).sort())

        /** The line art after Hidden Lines, with fewer lines than the sheet has: the colours change no line. */
        const visibleLines = async (graph: Graph, points: string) => {
            const small = {
                ...graph,
                nodes: graph.nodes.map((n) =>
                    n.id === points ? { ...n, params: { ...n.params, columns: 20, rows: 30 } } : n
                ),
            }
            const cut = connect(small, { from: 'core-hidden', to: 'core-colours', input: 'shapes' })
            const bare = connect(cut, { from: 'core-colours', to: 'plot', input: 'art' })
            const tool = toolOf(bare)
            const values = valuesOf(bare)
            const ctx = { frame: { w: 100, h: 150 } }
            return tool.lineArt(values, ctx, await tool.prepare!(values, ctx))
        }
        const wired = connect(g, { from: 'n1', to: 'core-hidden', input: 'shapes' })
        const art = await visibleLines(wired, 'n1-points')
        expect(art.length).toBeGreaterThan(0)
        expect(art).toEqual(await visibleLines(getTemplate('grid')!.graph, 'core-points'))
        expect(own.find((n) => n.id === 'n1-points')!.params.rows).toBe(gridSheet.yShapes.default)
    })

    it('adds it into an open group, and two times', () => {
        const one = add(swirly)
        const two = add(one, 'n1-group')
        expect(two.groups![1]).toMatchObject({ id: 'n2-group', name: 'Warped Grid 2', parent: 'n1-group' })
        expect(nodesIn(two, 'n2-group')).toHaveLength(7)
        expect(sanitizeGraph(two)).toEqual(two)

        // n1 is free again, but the ids of its other nodes and its group are not
        const three = add(removeNodes(one, ['n1']))
        expect(groupIds(three)).toEqual(['n1-group', 'n2-group'])
        expect(sanitizeGraph(three)).toEqual(three)
    })

    it('refuses it without room', () => {
        const fill = (count: number): Graph => ({
            ...swirly,
            nodes: [
                ...swirly.nodes,
                ...Array.from({ length: count - swirly.nodes.length }, (_, i) => ({ ...swirly.nodes[0], id: `m${i}` })),
            ],
        })
        const nested = (count: number, parent: (i: number) => string | undefined): Graph => ({
            ...swirly,
            groups: Array.from({ length: count }, (_, i) => ({
                id: `g${i}`,
                name: `G ${i}`,
                x: 0,
                y: 0,
                inputs: [],
                outputs: [],
                ...(parent(i) !== undefined && { parent: parent(i) }),
            })),
        })
        const chain = nested(MAX_GROUP_DEPTH, (i) => (i > 0 ? `g${i - 1}` : undefined))
        const refused = (g: Graph, group?: string) => expect(add(g, group)).toBe(g)

        refused(fill(195))
        expect(add(fill(MAX_NODES - 7)).nodes).toHaveLength(MAX_NODES)
        refused(nested(MAX_GROUPS, () => undefined))
        refused(chain, `g${MAX_GROUP_DEPTH - 1}`)
        const deep = add(chain, `g${MAX_GROUP_DEPTH - 2}`)
        expect(groupPath(deep, 'n1-group')).toHaveLength(MAX_GROUP_DEPTH)

        // the 16 pins and 6 wires of the group must not push out what is there
        const pinned = (count: number) => ({
            ...swirly,
            exposed: Array.from({ length: count }, (_, i) => `core.p${i}`),
        })
        refused(pinned(MAX_EXPOSED - 15))
        expect(add(pinned(MAX_EXPOSED - 16)).exposed).toHaveLength(MAX_EXPOSED)
        const wired = (count: number) => ({ ...swirly, wires: Array.from({ length: count }, () => swirly.wires[0]) })
        refused(wired(MAX_WIRES - 5))
        expect(add(wired(MAX_WIRES - 6)).wires).toHaveLength(MAX_WIRES)

        refused(swirly, 'nope')
        expect(addSubGraph(swirly, 'noise', { x: 0, y: 0 })).toBe(swirly)
        expect(addSubGraph(swirly, 'warped-grid', { x: NaN, y: 0 })).toBe(swirly)
    })
})

describe('removeNodes', () => {
    it('removes a node with its wires and pins', () => {
        const g = { ...G(), exposed: ['i.inset', 'a.n'] }
        const next = pure((x) => removeNodes(x, ['i'], testTypes), g)
        expect(next.nodes.map((n) => n.id)).toEqual(['a', 'o'])
        expect(next.wires).toEqual([])
        expect(next.exposed).toEqual(['a.n'])
    })

    it('keeps the output node', () => {
        const next = pure((x) => removeNodes(x, ['o', 'a'], testTypes))
        expect(next.nodes.map((n) => n.id)).toEqual(['i', 'o'])
    })

    it('gives the same graph for unknown ids', () => {
        const g = G()
        expect(removeNodes(g, ['zz'], testTypes)).toBe(g)
        expect(removeNodes(g, ['o'], testTypes)).toBe(g)
    })
})

describe('moveNodes', () => {
    it('sets x and y and keeps the structure', () => {
        const g = G()
        const next = pure((x) => moveNodes(x, [{ id: 'i', x: 5, y: 6 }]))
        expect(next.nodes[1]).toMatchObject({ x: 5, y: 6 })
        expect(structureKey(structureOf(next))).toBe(structureKey(structureOf(g)))
    })

    it('gives the same graph when nothing moves', () => {
        const g = G()
        expect(moveNodes(g, [{ id: 'i', x: 0, y: 0 }])).toBe(g)
        expect(moveNodes(g, [{ id: 'i', x: NaN, y: 1 }])).toBe(g)
        expect(moveNodes(g, [{ id: 'zz', x: 1, y: 1 }])).toBe(g)
    })
})

describe('canConnect', () => {
    const H = () => ({ ...G(), wires: [] })
    it('accepts a valid wire', () => {
        expect(canConnect(H(), { from: 'a', to: 'i', input: 'art' }, testTypes)).toBe(true)
    })

    it('refuses a self wire, a cycle, unknown parts and a wire from the output', () => {
        const g = graphOf(
            [
                ['a', 'src'],
                ['j', 'join'],
                ['i', 'inset'],
                ['o', 'out'],
            ],
            [
                ['a', 'j', 'back'],
                ['j', 'i', 'art'],
            ]
        )
        expect(canConnect(g, { from: 'i', to: 'i', input: 'art' }, testTypes)).toBe(false)
        expect(canConnect(g, { from: 'i', to: 'j', input: 'back' }, testTypes)).toBe(false)
        expect(canConnect(g, { from: 'zz', to: 'i', input: 'art' }, testTypes)).toBe(false)
        expect(canConnect(g, { from: 'a', to: 'i', input: 'nope' }, testTypes)).toBe(false)
        expect(canConnect(g, { from: 'o', to: 'i', input: 'art' }, testTypes)).toBe(false)
    })
})

describe('connect', () => {
    it('replaces the wire into the same socket', () => {
        const g = addNode(G(), 'src', { x: 0, y: 0 }, testTypes)
        const next = pure((x) => connect(x, { from: 'n1', to: 'i', input: 'art' }, testTypes), g)
        expect(next.wires.filter((w) => w.to === 'i' && w.input === 'art')).toEqual([
            { from: 'n1', to: 'i', input: 'art' },
        ])
        expect(next.wires).toHaveLength(2)
    })

    it('gives the same graph for an invalid or existing wire', () => {
        const g = G()
        expect(connect(g, { from: 'a', to: 'i', input: 'art' }, testTypes)).toBe(g)
        expect(connect(g, { from: 'i', to: 'a', input: 'art' }, testTypes)).toBe(g)
        expect(connect(g, { from: 'o', to: 'i', input: 'art' }, testTypes)).toBe(g)
    })
})

describe('connectWithValue', () => {
    const grid = () => getTemplate('grid')!.graph
    const at = { x: 0, y: 0 }
    const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)!
    /** The value that a param has in the drawing. */
    const drawn = (g: Graph, to: string, input: string) => {
        const tool = toolOf(g)
        return tool.resolve(valuesOf(g))[tool.flatKey(to, input)]
    }

    it.each(['number', 'math'])(
        'a new %s node changes no number of a built-in template',
        (type) => {
            for (const t of templates) {
                const g = addNode(t.graph, type, at)
                const { params, owners } = toolOf(g)
                for (const [flat, spec] of Object.entries<ParamSpec>(params)) {
                    const { node: to, key: input } = owners[flat]
                    if (spec.kind !== 'number' || to === 'n1') continue
                    const next = connectWithValue(g, { from: 'n1', to, input })
                    expect(next.wires, `${t.id} ${flat}`).toHaveLength(g.wires.length + 1)
                    expect(drawn(next, to, input), `${t.id} ${flat}`).toBe(drawn(g, to, input))
                }
            }
        },
        60_000
    )

    it.each(['number', 'math'])('a new %s node keeps every digit of a seed, also when the graph is loaded', (type) => {
        const seed = 0.7234567891234
        const start = grid()
        const nodes = start.nodes.map((n) => (n.id === 'core-noise' ? { ...n, params: { ...n.params, seed } } : n))
        const g = addNode({ ...start, nodes }, type, at)
        const next = connectWithValue(g, { from: 'n1', to: 'core-noise', input: 'seed' })
        expect(next.wires).toHaveLength(g.wires.length + 1)
        expect(drawn(next, 'core-noise', 'seed')).toBe(seed)
        expect(drawn(sanitizeGraph(JSON.parse(JSON.stringify(next)))!, 'core-noise', 'seed')).toBe(seed)
    })

    it('Number gets the slider range of the sheet', () => {
        const g = addNode(grid(), 'number', at)
        const { params, owners } = toolOf(g)
        const spec = params.xShapes as { min: number; max: number }
        const { node: to, key: input } = owners.xShapes
        const next = pure((x) => connectWithValue(x, { from: 'n1', to, input }), g)
        expect(node(next, 'n1').params).toEqual({ value: valuesOf(g).xShapes, min: spec.min, max: spec.max })
    })

    it('takes the slider ends that other params set, and the value that a wire gives', () => {
        let g = addNode(addNode(addNode(grid(), 'number', at), 'number', at), 'math', at)
        g = {
            ...g,
            nodes: g.nodes.map((n) => (n.id === 'n1' ? { ...n, params: { value: 12, min: 3, max: 40 } } : n)),
        }
        const next = connectWithValue(g, { from: 'n2', to: 'n1', input: 'value' })
        expect(node(next, 'n2').params).toEqual({ value: 12, min: 3, max: 40 })

        // the new wire replaces one: the value is the one of that wire
        g = connectWithValue(g, { from: 'n1', to: 'n3', input: 'a' })
        g = connectWithValue(g, { from: 'n2', to: 'n3', input: 'a' })
        expect(node(g, 'n2').params).toEqual({ value: 12, min: 0, max: 10 })
        expect(node(g, 'n3').params.a).toBe(0)
    })

    it('leaves a node that was changed, is fed or feeds something', () => {
        const wire = { from: 'n1', to: 'core-noise', input: 'time' }
        const g = addNode(addNode(grid(), 'math', at), 'number', at)
        const changed = {
            ...g,
            nodes: g.nodes.map((n) => (n.id === 'n1' ? { ...n, params: { ...n.params, b: 2 } } : n)),
        }
        const fed = connect(g, { from: 'n2', to: 'n1', input: 'b' })
        const feeds = connect(g, { from: 'n1', to: 'core-noise', input: 'seed' })
        for (const x of [changed, fed, feeds]) expect(connectWithValue(x, wire)).toEqual(connect(x, wire))
    })

    it('gives the same graph when the wire cannot be added', () => {
        const g = addNode(grid(), 'number', at)
        expect(connectWithValue(g, { from: 'n1', to: 'core-noise', input: 'nope' })).toBe(g)
    })
})

describe('hasRoom', () => {
    it('is true just when a node or a sub graph can be added', () => {
        const at = { x: 0, y: 0 }
        const filled = (count: number): Graph => {
            const g = getTemplate('grid')!.graph
            const more = Array.from({ length: count - g.nodes.length }, (_, i) => ({
                ...g.nodes.find((n) => n.id === 'core-noise')!,
                id: `s${i}`,
            }))
            return { ...g, nodes: [...g.nodes, ...more] }
        }
        for (const count of [30, MAX_NODES - 1, MAX_NODES]) {
            const g = filled(count)
            expect(hasRoom(g, 'noise')).toBe(count < MAX_NODES)
            expect(addNode(g, 'noise', at) !== g).toBe(count < MAX_NODES)
            expect(hasRoom(g, 'warped-grid')).toBe(count === 30)
            expect(addSubGraph(g, 'warped-grid', at) !== g).toBe(count === 30)
        }
    })
})

describe('removeWires', () => {
    it('removes equal wires', () => {
        const next = pure((x) => removeWires(x, [{ from: 'a', to: 'i', input: 'art' }]))
        expect(next.wires).toEqual([{ from: 'i', to: 'o', input: 'art' }])
    })

    it('gives the same graph when none matches', () => {
        const g = G()
        expect(removeWires(g, [{ from: 'a', to: 'o', input: 'art' }])).toBe(g)
    })
})

describe('setExposed', () => {
    it('adds and removes keys in the order of first exposure', () => {
        const on = pure((x) => setExposed(x, ['i.inset', 'a.n'], true, testTypes))
        expect(on.exposed).toEqual(['i.inset', 'a.n'])
        const more = setExposed(on, ['a.seed', 'i.inset'], true, testTypes)
        expect(more.exposed).toEqual(['i.inset', 'a.n', 'a.seed'])
        expect(pure((x) => setExposed(x, ['i.inset'], false, testTypes), more).exposed).toEqual(['a.n', 'a.seed'])
    })

    it('ignores a key of an unknown node or param', () => {
        const g = G()
        expect(setExposed(g, ['zz.n', 'a.nope', 'a', '.n', 'a.__proto__'], true, testTypes)).toBe(g)
    })

    it('gives the same graph when nothing changes', () => {
        const g = { ...G(), exposed: ['a.n'] }
        expect(setExposed(g, ['a.n'], true, testTypes)).toBe(g)
        expect(setExposed(g, ['i.inset'], false, testTypes)).toBe(g)
    })
})

describe('showSocket', () => {
    const socketsOf = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)!.sockets

    it('shows and hides the socket of a number param', () => {
        const one = pure((g) => showSocket(g, 'a', 'seed', true, testTypes))
        expect(socketsOf(one, 'a')).toEqual(['seed'])
        const two = pure((g) => showSocket(g, 'a', 'n', true, testTypes), one)
        expect(socketsOf(showSocket(two, 'a', 'seed', false, testTypes), 'a')).toEqual(['n'])
        expect(pure((g) => showSocket(g, 'a', 'seed', false, testTypes), one)).toStrictEqual(G())
    })

    it('showing a socket does not change the structure key', () => {
        const shown = showSocket(G(), 'a', 'seed', true, testTypes)
        expect(structureKey(structureOf(shown))).toBe(structureKey(structureOf(G())))
    })

    it('gives the same graph for another param, an input, an unknown node or no change', () => {
        const g = showSocket(G(), 'a', 'n', true, testTypes)
        for (const key of ['tone', 'multiOnly', 'constructor', '__proto__', 'nope', 'n'])
            expect(showSocket(g, 'a', key, true, testTypes)).toBe(g)
        expect(showSocket(g, 'i', 'art', true, testTypes)).toBe(g)
        expect(showSocket(g, 'zz', 'n', true, testTypes)).toBe(g)
        expect(showSocket(g, 'a', 'seed', false, testTypes)).toBe(g)
    })

    it('a new node has the sockets of its type; the socket of a number wire stays when the wire goes', () => {
        const at = { x: 0, y: 0 }
        const g = addNode(addNode(addNode(G(), 'math', at), 'noise', at), 'number', at)
        expect(socketsOf(g, 'n1')).toEqual(['a', 'b'])
        expect(g.nodes[4]).not.toHaveProperty('sockets')
        const wire = { from: 'n3', to: 'n2', input: 'seed' }
        const types = (t: string) => testTypes(t) ?? getNodeType(t)
        const wired = pure((x) => connect(x, wire, types), g)
        expect(socketsOf(wired, 'n2')).toEqual(['seed'])
        expect(socketsOf(removeWires(wired, [wire]), 'n2')).toEqual(['seed'])
        expect(socketsOf(connect(removeWires(g, g.wires), G().wires[0], types), 'i')).toBeUndefined()
    })
})

describe('no edit makes a graph that a reload cuts', () => {
    const type = getNodeType('wave-lines')!
    const params = Object.keys(type.params)
    const inputs = params.filter((key) => socketType(type, key) === 'number')
    const rows = Array.from({ length: Math.ceil(MAX_WIRES / inputs.length) + 1 }, (_, i) => `r${i}`)
    /** Each number socket of the rows; more than `MAX_WIRES`. */
    const sockets = rows.flatMap((node) => inputs.map((input) => ({ node, input })))
    /** Swirly, many Wave Lines with all sockets shown and two Number nodes with no wire. */
    const base = (): Graph => {
        const swirly = getTemplate('swirly')!.graph
        const [number] = addNode(swirly, 'number', { x: 0, y: 0 }).nodes.slice(-1)
        const [row] = addNode(swirly, 'wave-lines', { x: 0, y: 0 }).nodes.slice(-1)
        return {
            ...swirly,
            nodes: [
                ...swirly.nodes,
                { ...number, id: 'a' },
                { ...number, id: 'b' },
                ...rows.map((id) => ({ ...row, id, sockets: inputs })),
            ],
        }
    }
    const wireTo = (at: { node: string; input: string }, from = 'a') => ({ from, to: at.node, input: at.input })
    const reloads = (g: Graph) => expect(sanitizeGraph(g)).toEqual(g)

    it('wires', () => {
        const start = base()
        const count = MAX_WIRES - start.wires.length
        const full = { ...start, wires: [...start.wires, ...sockets.slice(0, count).map((s) => wireTo(s))] }
        reloads(full)
        const more = wireTo(sockets[count])
        expect(canConnect(full, more)).toBe(false)
        expect(connect(full, more)).toBe(full)
        expect(wireLimit(full, more)).toBe('wires')
        expect(duplicateItems(full, ['r0'])).toBe(full)
        expect(duplicateLimit(full, ['r0'])).toBe('wires')
        // a wire that is wrong at any number of wires has no limit to name
        expect(wireLimit(full, { from: 'a', to: 'r0', input: 'nope' })).toBeNull()
        expect(wireLimit(full, { from: 'r0', to: more.to, input: more.input })).toBeNull()

        expect(wireLimit(full, wireTo(sockets[0], 'b'))).toBeNull()
        const replaced = connect(full, wireTo(sockets[0], 'b'))
        expect(replaced.wires).toHaveLength(MAX_WIRES)
        expect(replaced.wires.at(-1)!.from).toBe('b')
        reloads(replaced)
        // edits that add no wire
        expect(duplicateItems(full, ['a']).nodes).toHaveLength(full.nodes.length + 1)
        expect(duplicateLimit(full, ['a'])).toBeNull()
        const below = removeWires(full, [wireTo(sockets[0])])
        expect(wireLimit(below, more)).toBeNull()
        const last = connect(below, more)
        expect(last.wires).toHaveLength(MAX_WIRES)
        reloads(last)
    })

    it('pins', () => {
        const pins = rows.flatMap((id) => params.map((key) => `${id}.${key}`))
        const almost = { ...base(), exposed: pins.slice(0, MAX_EXPOSED - 1) }
        const two = pins.slice(MAX_EXPOSED - 1, MAX_EXPOSED + 1)
        expect(setExposed(almost, two, true)).toBe(almost)
        expect(pinLimit(almost, two)).toBe('pins')
        // one of the two is pinned already, unknown or there twice: only one is new
        for (const other of [pins[0], 'nope.x', two[0]]) {
            expect(pinLimit(almost, [two[0], other]), other).toBeNull()
            expect(setExposed(almost, [two[0], other], true).exposed, other).toHaveLength(MAX_EXPOSED)
        }
        const full = setExposed(almost, [pins[MAX_EXPOSED - 1]], true)
        expect(full.exposed).toHaveLength(MAX_EXPOSED)
        reloads(full)
        expect(setExposed(full, [pins[MAX_EXPOSED]], true)).toBe(full)
        expect(pinLimit(full, [pins[MAX_EXPOSED]])).toBe('pins')
        expect(pinLimit(full, [pins[0]])).toBeNull()
        expect(duplicateItems(full, ['r0'])).toBe(full)
        expect(duplicateLimit(full, ['r0'])).toBe('pins')
        expect(setExposed(full, [pins[0]], false).exposed).toHaveLength(MAX_EXPOSED - 1)
        expect(duplicateItems(full, ['a']).nodes).toHaveLength(full.nodes.length + 1)
    })

    it('sockets on the border of a group', () => {
        const grouped = groupItems(base(), rows)
        const [group] = grouped.groups!
        const full = { ...grouped, groups: [{ ...group, inputs: sockets.slice(0, MAX_WIRES) }] }
        reloads(full)
        expect(showOnGroup(full, group.id, sockets[MAX_WIRES], true)).toBe(full)
        expect(borderLimit(full, group.id, sockets[MAX_WIRES])).toBe('sockets')
        // stored already, or an output: these have no limit
        expect(borderLimit(full, group.id, sockets[0])).toBeNull()
        expect(borderLimit(full, group.id, { node: 'r0' })).toBeNull()
        expect(showOnGroup(full, group.id, { node: 'r0' }, true)).not.toBe(full)
        // the socket of a wire shows without a place on the border
        const wired = connect(full, wireTo(sockets[MAX_WIRES]))
        expect(wired.wires).toHaveLength(full.wires.length + 1)
        reloads(wired)
        const below = showOnGroup(full, group.id, sockets[0], false)
        expect(below.groups![0].inputs).toHaveLength(MAX_WIRES - 1)
        expect(borderLimit(below, group.id, sockets[MAX_WIRES])).toBeNull()
        expect(showOnGroup(below, group.id, sockets[MAX_WIRES], true).groups![0].inputs).toHaveLength(MAX_WIRES)
    })

    it('no node type has more sockets than a reload reads', () => {
        for (const { params } of nodeTypes.values()) expect(Object.keys(params).length).toBeLessThanOrEqual(MAX_SOCKETS)
    })
})

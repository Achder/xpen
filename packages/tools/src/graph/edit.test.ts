import { describe, expect, it } from 'vitest'
import { addNode, canConnect, connect, moveNodes, removeNodes, removeWires, setExposed, showSocket } from './edit'
import { MAX_NODES, structureKey, structureOf } from './graph'
import { getNodeType } from './nodes'
import { graphOf, testTypes } from './test-nodes'
import type { Graph } from './types'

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

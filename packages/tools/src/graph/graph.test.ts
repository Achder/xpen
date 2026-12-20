import { describe, expect, it } from 'vitest'
import { checkStructure, sanitizeGraph, structureKey, structureOf, withoutFiles } from './graph'
import { graphOf, testTypes } from './test-nodes'
import { defineNode, type Graph, type NodeLookup } from './types'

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
const clean = (raw: unknown) => sanitizeGraph(raw, testTypes)
const withNodes = (extra: Graph['nodes']): Graph => ({ ...G(), nodes: [...G().nodes, ...extra] })
const node = (id: string, type = 'src') => ({ id, type, x: 0, y: 0, params: {} })
/** `a→j.back`, `j→j.front`: a cycle. */
const cyclic = () =>
    graphOf(
        [
            ['a', 'src'],
            ['j', 'join'],
            ['o', 'out'],
        ],
        [
            ['a', 'j', 'back'],
            ['j', 'j', 'front'],
            ['j', 'o', 'art'],
        ]
    )

describe('sanitizeGraph', () => {
    it('keeps a valid graph unchanged', () => {
        expect(clean(G())).toEqual(G())
    })

    it('refuses a graph with a bad node list', () => {
        expect(clean(null)).toBeNull()
        expect(clean({ nodes: 3 })).toBeNull()
        expect(clean({ nodes: [3] })).toBeNull()
        expect(clean(withNodes([node('b', 'nope')]))).toBeNull()
        expect(clean(withNodes([node('a')]))).toBeNull()
        expect(clean(withNodes([node('1x')]))).toBeNull()
        expect(clean(withNodes([node('x'.repeat(33))]))).toBeNull()
        expect(clean({ ...G(), nodes: G().nodes.slice(0, 2) })).toBeNull()
        expect(clean(withNodes([node('o2', 'out')]))).toBeNull()
        expect(clean(withNodes(Array.from({ length: 198 }, (_, k) => node('n' + k))))).toBeNull()
    })

    it('clamps, defaults and drops params', () => {
        const g = G()
        g.nodes[0].params = { n: 999, nope: 1 }
        delete g.nodes[1].params.inset
        const got = clean(g)!
        expect(got.nodes[0].params.n).toBe(100)
        expect(got.nodes[0].params.seed).toBe(0)
        expect(got.nodes[0].params).not.toHaveProperty('nope')
        expect(got.nodes[1].params.inset).toBe(0)
    })

    it('drops the wires that checkStructure refuses', () => {
        const wires = (extra: [string, string, string]) => {
            const g = G()
            g.wires.push({ from: extra[0], to: extra[1], input: extra[2] })
            return clean(g)!.wires
        }
        expect(wires(['zz', 'i', 'art'])).toEqual(G().wires)
        expect(wires(['a', 'i', 'nope'])).toEqual(G().wires)
        expect(wires(['a', 'i', 'art'])).toEqual(G().wires)
        expect(wires(['o', 'i', 'art'])).toEqual(G().wires)
        expect(clean(cyclic())!.wires).toEqual([
            { from: 'a', to: 'j', input: 'back' },
            { from: 'j', to: 'o', input: 'art' },
        ])
    })

    it('keeps the first wire into an input', () => {
        const g = withNodes([node('b')])
        g.wires = [
            { from: 'b', to: 'i', input: 'art' },
            { from: 'a', to: 'i', input: 'art' },
            { from: 'i', to: 'o', input: 'art' },
        ]
        expect(clean(g)!.wires).toEqual([g.wires[0], g.wires[2]])
    })

    it('cleans x, y and label', () => {
        const g = G() as unknown as { nodes: Record<string, unknown>[] }
        g.nodes[0].x = 'no'
        g.nodes[0].y = 4
        g.nodes[0].label = 'x'.repeat(50)
        g.nodes[1].label = 5
        const got = clean(g)!
        expect(got.nodes[0].x).toBe(0)
        expect(got.nodes[0].y).toBe(4)
        expect(got.nodes[0].label).toBe('x'.repeat(40))
        expect(got.nodes[1]).not.toHaveProperty('label')
    })

    it('keeps each existing exposed param once', () => {
        const g = { ...G(), exposed: ['a.n', 'a.n', 'a.nope', 'zz.n', 7] }
        expect(clean(g)!.exposed).toEqual(['a.n'])
    })
})

describe('structureKey', () => {
    it('ignores values, positions and wire order, not node order', () => {
        const a = G()
        const b = G()
        b.nodes[0].params.n = 5
        b.nodes[1].x = 40
        b.wires.reverse()
        expect(structureKey(structureOf(b))).toBe(structureKey(structureOf(a)))
        b.nodes.reverse()
        expect(structureKey(structureOf(b))).not.toBe(structureKey(structureOf(a)))
    })
})

describe('checkStructure', () => {
    it('names an unknown type and a cycle', () => {
        expect(checkStructure(structureOf(withNodes([node('b', 'nope')])), testTypes)).toBe('Unknown node type: nope')
        expect(checkStructure(structureOf(cyclic()), testTypes)).toContain('cycle')
        expect(checkStructure(structureOf(G()), testTypes)).toBeNull()
    })
})

describe('withoutFiles', () => {
    const files = defineNode({
        type: 'files',
        name: 'Files',
        category: 'source',
        inputs: [],
        output: 'art',
        params: {
            f: { kind: 'file', label: 'F', accept: ['.svg'] },
            im: { kind: 'image', label: 'Im' },
            k: { kind: 'toggle', label: 'K', default: true },
        },
        lineArt: () => [],
    })
    const types: NodeLookup = (t) => (t === 'files' ? files : testTypes(t))

    it('nulls file and image values and keeps the rest', () => {
        const g = withNodes([
            {
                ...node('f', 'files'),
                params: { f: { name: 'a.svg', text: '<svg/>' }, im: { id: 'x' } as never, k: false },
            },
        ])
        const got = withoutFiles(g, types)
        expect(got.nodes[3].params).toEqual({ f: null, im: null, k: false })
        expect(got.nodes[0]).toBe(g.nodes[0])
        expect(got.nodes[2]).toBe(g.nodes[2])
    })
})

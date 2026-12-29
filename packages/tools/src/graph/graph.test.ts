import { describe, expect, it } from 'vitest'
import { checkStructure, sanitizeGraph, structureKey, structureOf, unorderedStructureKey, withoutFiles } from './graph'
import { graphOf, testTypes } from './test-nodes'
import { getNodeType } from './nodes'
import { defaultParams } from '../params'
import { getTemplate } from '../templates'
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

    it('reads at most 2000 exposed entries', () => {
        const entries = [...Array<string>(2000).fill('zz.n'), 'a.n']
        expect(clean({ ...G(), exposed: entries })!.exposed).toEqual([])
        expect(clean({ ...G(), exposed: ['a.n', ...entries.slice(1)] })!.exposed).toEqual(['a.n'])
    })

    it('keeps each existing exposed param once', () => {
        const g = { ...G(), exposed: ['a.n', 'a.n', 'a.nope', 'zz.n', 7] }
        expect(clean(g)!.exposed).toEqual(['a.n'])
    })
})

describe('sanitizeGraph with hostile input', () => {
    const raw = (patch: Record<string, unknown>) => ({ ...G(), ...patch })

    it('refuses a node whose id or type is not a string', () => {
        for (const bad of [undefined, null, ['a'], 5]) {
            expect(clean(raw({ nodes: [...G().nodes, { ...node('b'), id: bad }] }))).toBeNull()
            expect(clean(raw({ nodes: [...G().nodes, { ...node('b'), type: bad }] }))).toBeNull()
        }
    })

    it('skips wires with a wrong shape', () => {
        const wires = [
            ...G().wires,
            null,
            'a',
            [],
            { to: 'i', input: 'art' },
            { from: ['a'], to: 'i', input: 'art' },
            { from: 'a', to: 'i', input: 5 },
        ]
        expect(clean(raw({ wires }))!.wires).toEqual(G().wires)
    })

    it('treats inherited names as plain names', () => {
        const g = withNodes([node('constructor'), node('toString')])
        g.nodes[3].params = { constructor: 1, __proto__: 1, toString: 1, n: 3 }
        g.wires.push(
            { from: 'constructor', to: 'toString', input: 'art' },
            { from: 'a', to: 'i', input: '__proto__' },
            { from: '__proto__', to: 'i', input: 'art' }
        )
        g.exposed = ['constructor.n', 'a.constructor', 'a.__proto__', '__proto__.n', 'toString.toString', 'a.n']
        const got = clean(g)!
        expect(got.nodes[3].params).toEqual({ n: 3, seed: 0, tone: '#000000', alpha: 0, multiOnly: false })
        expect(got.wires).toEqual(G().wires)
        expect(got.exposed).toEqual(['constructor.n', 'a.n'])
        expect(clean(withNodes([node('__proto__')]))).toBeNull()
    })

    it('reads a huge wires array quickly and keeps only valid wires', () => {
        const wires = Array.from({ length: 100_000 }, (_, k) => ({ from: 'a', to: 'i', input: 'x' + k }))
        const start = performance.now()
        const got = clean(raw({ wires: [...wires, ...G().wires] }))!
        expect(performance.now() - start).toBeLessThan(1000)
        expect(got.wires).toEqual([])
        expect(clean(raw({ wires: [...G().wires, ...wires] }))!.wires).toEqual(G().wires)
    })

    it('refuses more than MAX_NODES nodes before looking at them', () => {
        expect(clean(raw({ nodes: Array.from({ length: 5000 }, () => 7) }))).toBeNull()
    })

    it('ignores params and exposed of the wrong type', () => {
        for (const params of [[1], 'x']) {
            const g = G()
            g.nodes[0].params = params as never
            expect(clean(g)!.nodes[0].params.n).toBe(1)
        }
        expect(clean(raw({ exposed: 'a.n' }))!.exposed).toEqual([])
        expect(clean(raw({ exposed: { 0: 'a.n' } }))!.exposed).toEqual([])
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
        const reversed = structureOf(b)
        expect(unorderedStructureKey(reversed)).toBe(unorderedStructureKey(structureOf(a)))
        expect(reversed).toEqual(structureOf(b))
        b.nodes[0].type = 'other'
        expect(unorderedStructureKey(structureOf(b))).not.toBe(unorderedStructureKey(structureOf(a)))
    })
})

describe('structureKey literal', () => {
    it('is the same for three wires in two orders', () => {
        const wires = [
            { from: 'j', to: 'o', input: 'art' },
            { from: 'a', to: 'j', input: 'front' },
            { from: 'a', to: 'j', input: 'back' },
        ]
        const nodes = [
            { id: 'a', type: 'src' },
            { id: 'j', type: 'join' },
            { id: 'o', type: 'out' },
        ]
        const key = '[[["a","src"],["j","join"],["o","out"]],[["a","j","back"],["a","j","front"],["j","o","art"]]]'
        expect(structureKey({ nodes, wires })).toBe(key)
        expect(structureKey({ nodes, wires: [...wires].reverse() })).toBe(key)
    })
})

describe('checkStructure', () => {
    it('names an unknown type and a cycle', () => {
        expect(checkStructure(structureOf(withNodes([node('b', 'nope')])), testTypes)).toBe('Unknown node type: nope')
        expect(checkStructure(structureOf(cyclic()), testTypes)).toContain('cycle')
        expect(checkStructure(structureOf(G()), testTypes)).toBeNull()
    })
})

it('refuses a number wire into a colour param, a cycle of Math nodes and two wires into one param', () => {
    const lookup: NodeLookup = (t) => testTypes(t) ?? getNodeType(t)
    const check = (...wires: [string, string, string][]) => {
        const nodes = Object.entries({ a: 'number', m: 'math', m2: 'math', s: 'src', n: 'noise', o: 'out' })
        return checkStructure(
            {
                nodes: nodes.map(([id, type]) => ({ id, type })),
                wires: wires.map(([from, to, input]) => ({ from, to, input })),
            },
            lookup
        )
    }
    expect(check(['a', 'm', 'a'], ['a', 'm', 'b'], ['m', 's', 'n'], ['m', 'n', 'seed'])).toBeNull()
    expect(check(['a', 's', 'tone'])).toBe('Unknown input tone on s')
    expect(check(['a', 's', 'constructor'])).toBe('Unknown input constructor on s')
    expect(check(['n', 'm', 'a'])).toBe('Wire from n does not fit m.a')
    expect(check(['a', 'o', 'art'])).toBe('Wire from a does not fit o.art')
    expect(check(['m', 'm2', 'a'], ['m2', 'm', 'b'])).toBe('The graph has a cycle')
    expect(check(['a', 's', 'n'], ['m', 's', 'n'])).toBe('Two wires into s.n')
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

describe('sanitizeGraph new params', () => {
    const template = () => structuredClone(getTemplate('swirly')!.graph)
    /** A graph stored by an older build: `stride` unknown to it. */
    const old = () => {
        const raw = structuredClone(template())
        delete raw.nodes[0].params.stride
        raw.exposed = raw.exposed.filter((e) => e !== 'core.stride')
        return raw
    }

    it('pins a param that the template exposes and the stored node lacks', () => {
        expect(sanitizeGraph(old(), getNodeType, template())!.exposed).toContain('core.stride')
        expect(sanitizeGraph(old(), getNodeType)!.exposed).not.toContain('core.stride')
    })
    it('leaves a param alone that the stored node has (the user unpinned it)', () => {
        const raw = old()
        raw.nodes[0].params.stride = 3
        expect(sanitizeGraph(raw, getNodeType, template())!.exposed).not.toContain('core.stride')
    })
    it('ignores a node whose type differs from the template node', () => {
        const other = template()
        other.nodes[0] = { ...other.nodes[0], type: 'border' }
        expect(sanitizeGraph(old(), getNodeType, other)!.exposed).not.toContain('core.stride')
    })
    it('treats params that are not a record as having no keys', () => {
        const raw = old() as any
        raw.nodes[0].params = 'x'
        expect(sanitizeGraph(raw, getNodeType, template())!.exposed).toContain('core.stride')
    })

    /** The Squaddle template graph with `edit` done to the params of its node `id`. */
    function squaddle(id: string, edit: (params: Record<string, unknown>) => void): Graph {
        const g = structuredClone(getTemplate('squaddle')!.graph)
        edit(g.nodes.find((n) => n.id === id)!.params)
        return g
    }
    const paramsOf = (g: Graph | null, id: string) => g!.nodes.find((n) => n.id === id)!.params
    const squaddleColours = () => paramsOf(getTemplate('squaddle')!.graph, 'core-colours')
    const rampColours = getNodeType('ramp-colours')!.params

    it('gives a missing value of a template node the template value', () => {
        const raw = squaddle('core-colours', (p) => delete p.fillStart)
        expect(squaddleColours().fillStart).not.toBe(rampColours.fillStart.default)
        const template = getTemplate('squaddle')!.graph
        expect(paramsOf(sanitizeGraph(raw, getNodeType, template), 'core-colours').fillStart).toBe(
            squaddleColours().fillStart
        )
        expect(paramsOf(sanitizeGraph(raw, getNodeType), 'core-colours').fillStart).toBe(rampColours.fillStart.default)
    })
    it('gives an invalid value of a template node the template value', () => {
        const raw = squaddle('core-colours', (p) => (p.fillAlpha = 'x'))
        expect(squaddleColours().fillAlpha).not.toBe(rampColours.fillAlpha.default)
        const template = getTemplate('squaddle')!.graph
        expect(paramsOf(sanitizeGraph(raw, getNodeType, template), 'core-colours').fillAlpha).toBe(
            squaddleColours().fillAlpha
        )
    })
    it('gives a node whose type differs from the template node the type values', () => {
        const raw = squaddle('core-colours', (p) => delete p.fillStart)
        const other = structuredClone(getTemplate('squaddle')!.graph)
        other.nodes = other.nodes.map((n) => (n.id === 'core-colours' ? { ...n, type: 'background' } : n))
        expect(paramsOf(sanitizeGraph(raw, getNodeType, other), 'core-colours').fillStart).toBe(
            rampColours.fillStart.default
        )
    })
    it('copies a list value of the template', () => {
        const template = squaddle('core-pens', (p) => (p.pens = [3, 1]))
        const raw = squaddle('core-pens', (p) => delete p.pens)
        const pens = paramsOf(sanitizeGraph(raw, getNodeType, template), 'core-pens').pens
        expect(pens).toEqual([3, 1])
        expect(pens).not.toBe(paramsOf(template, 'core-pens').pens)
    })
})

describe('sanitizeGraph with number sockets', () => {
    const lookup: NodeLookup = (t) => testTypes(t) ?? getNodeType(t)
    const load = (g: unknown) => sanitizeGraph(JSON.parse(JSON.stringify(g)), lookup)!

    it('keeps valid sockets of a stored graph and drops the rest', () => {
        const sockets = (stored: unknown) => {
            const g = G() as unknown as { nodes: Record<string, unknown>[] }
            g.nodes[0].sockets = stored
            return load(g).nodes[0]
        }
        const bad = ['__proto__', 'constructor', 'tone', 'multiOnly', 'nope', 4, null, ['n']]
        expect(sockets([...bad, 'seed', 'n', 'seed']).sockets).toEqual(['seed', 'n'])
        expect(sockets(['n', ...Array(10_000).fill('n')]).sockets).toEqual(['n'])
        for (const none of [bad, [], 'n', { 0: 'n', length: 1 }, null, Array(10_000).fill('x')])
            expect(sockets(none)).not.toHaveProperty('sockets')
        const inherited = Object.assign(Object.create({ sockets: ['n'] }), G().nodes[0])
        const g = { ...G(), nodes: [inherited, ...G().nodes.slice(1)] }
        expect(sanitizeGraph(g, lookup)!.nodes[0]).not.toHaveProperty('sockets')
    })

    it('drops the number wire that closes a cycle over several nodes, not the ones after it', () => {
        const g = withNodes([node('m', 'math'), node('m2', 'math'), node('m3', 'math')])
        const wire = (from: string, to: string, input: string) => ({ from, to, input })
        const good = [wire('m', 'm2', 'a'), wire('m2', 'm3', 'a')]
        g.wires = [...good, wire('m3', 'm', 'a'), wire('m', 'm3', 'b'), wire('m3', 'a', 'n')]
        expect(load(g).wires).toEqual([...good, ...g.wires.slice(3)])
    })

    it('number wires and sockets survive sanitizeGraph', () => {
        // more number wires than declared inputs: 3 on `a`, 2 on `m`, against one input on each of `i` and `o`
        const g = withNodes([node('m', 'math'), node('v', 'number')])
        for (const n of g.nodes) n.params = defaultParams(lookup(n.type)!.params)
        g.nodes[0].sockets = ['seed', 'n']
        g.nodes[3].sockets = ['a', 'b']
        for (const [from, to, input] of [
            ['v', 'm', 'a'],
            ['v', 'm', 'b'],
            ['m', 'a', 'n'],
            ['v', 'a', 'seed'],
            ['v', 'a', 'alpha'],
        ])
            g.wires.push({ from, to, input })
        // the socket of a wire stays when the wire goes, as after `connect`
        const stored = structuredClone(g)
        g.nodes[0].sockets.push('alpha')
        expect(load(stored)).toStrictEqual(g)
        expect(load(g)).toStrictEqual(g)

        const template = getTemplate('grid')!.graph
        const base = structuredClone(template)
        const target = base.nodes.find((n) => n.type === 'noise')!
        target.sockets = ['seed', 'time']
        base.nodes.push({ ...node('v', 'number'), params: defaultParams(getNodeType('number')!.params) })
        base.wires.push({ from: 'v', to: target.id, input: 'time' })
        expect(sanitizeGraph(structuredClone(base), getNodeType, template)).toStrictEqual(base)
    })
})

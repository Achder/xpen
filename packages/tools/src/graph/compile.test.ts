import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamValue, Tool } from '../define'
import { draftPrepare } from '../draft'
import { defaultParams, prepareKey, visibleParams } from '../params'
import { tools } from '../registry'
import { compileGraph } from './compile'
import { checkStructure, structureKey, structureOf } from './graph'
import { getNodeType } from './nodes'
import { dotsCalls, graphOf, prepared, testTypes } from './test-nodes'
import { defineNode, type CompiledTool, type Graph, type NodeLookup, type SpecOverride } from './types'

const frame = { w: 100, h: 50 }
const d = (tool: Tool<any, any>) => defaultParams(tool.params)
const compile = (g: Graph) => compileGraph(structureOf(g), testTypes)

/** `a:src → i:inset → o:out` */
const S1 = graphOf(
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
/** `a→j.back`, `b→j.front`, `j→o.art` */
const S2 = graphOf(
    [
        ['a', 'src'],
        ['b', 'src'],
        ['j', 'join'],
        ['o', 'out'],
    ],
    [
        ['a', 'j', 'back'],
        ['b', 'j', 'front'],
        ['j', 'o', 'art'],
    ]
)
/** `z:lazy` and `a:src` joined: an async prepare and a node without `color`. */
const LAZY = graphOf(
    [
        ['z', 'lazy'],
        ['a', 'src'],
        ['j', 'join'],
        ['o', 'out'],
    ],
    [
        ['z', 'j', 'back'],
        ['a', 'j', 'front'],
        ['j', 'o', 'art'],
    ]
)
const ONLY_OUT = graphOf([['o', 'out']], [])

/** A target that records its calls. */
function recorder(): { target: VectorTarget; calls: unknown[][] } {
    const calls: unknown[][] = []
    const target: VectorTarget = {
        rect: (...args) => void calls.push(['rect', ...args]),
        ellipse: (...args) => void calls.push(['ellipse', ...args]),
        path: (...args) => void calls.push(['path', ...args]),
        text: (...args) => void calls.push(['text', ...args]),
    }
    return { target, calls }
}

describe('compileGraph params', () => {
    it('keeps the first key bare, in node and schema order', () => {
        expect(Object.keys(compile(S1).params)).toEqual([
            'n',
            'seed',
            'tone',
            'alpha',
            'multiOnly',
            'inset',
            'penMode',
            'pen',
        ])
    })

    it('names a taken key after its node and renames the keys a spec points to', () => {
        const tool = compile(S2)
        expect(Object.keys(tool.params)).toContain('b.n')
        expect(tool.flatKey('b', 'n')).toBe('b.n')
        expect(tool.flatKey('a', 'n')).toBe('n')
        expect(tool.owners['b.n']).toEqual({ node: 'b', key: 'n' })
        expect((tool.params['b.alpha'] as { tint?: readonly string[] }).tint).toEqual(['b.tone'])
    })

    it('renames the pair of a spec and the axes of a drag gesture', () => {
        const angle = { kind: 'number', label: 'A', min: 0, max: 90, step: 1, default: 0 } as const
        const view = defineNode({
            type: 'view',
            name: 'View',
            category: 'source',
            inputs: [],
            output: 'art',
            params: { yaw: { ...angle, pair: { y: 'pitch', label: 'View', control: 'sphere' } }, pitch: angle },
            lineArt: () => [],
            canvas: () => [{ kind: 'drag', label: 'Turn', x: { key: 'yaw', per: 1 }, y: { key: 'pitch', per: 2 } }],
        })
        const types: NodeLookup = (t) => (t === 'view' ? view : testTypes(t))
        const tool = compileGraph(
            {
                nodes: [
                    { id: 'v', type: 'view' },
                    { id: 'w', type: 'view' },
                    { id: 'j', type: 'join' },
                    { id: 'o', type: 'out' },
                ],
                wires: [
                    { from: 'v', to: 'j', input: 'back' },
                    { from: 'w', to: 'j', input: 'front' },
                    { from: 'j', to: 'o', input: 'art' },
                ],
            },
            types
        )
        expect((tool.params['w.yaw'] as { pair?: { y: string } }).pair).toEqual({
            y: 'w.pitch',
            label: 'View',
            control: 'sphere',
        })
        expect(tool.canvas!(d(tool), frame, undefined)).toEqual([
            { kind: 'drag', label: 'Turn', x: { key: 'yaw', per: 1 }, y: { key: 'pitch', per: 2 } },
            { kind: 'drag', label: 'Turn', x: { key: 'w.yaw', per: 1 }, y: { key: 'w.pitch', per: 2 } },
        ])
        // The node type keeps its own spec.
        expect(view.params.yaw.pair.y).toBe('pitch')
    })

    it('lets a sheet change the default, reset and hint of the named param only', () => {
        const plain = compile(S2)
        const tool = compileGraph(structureOf(S2), testTypes, {
            specs: {
                'b.n': { default: 7, reset: 3, hint: 'Own' },
                'b.multiOnly': { reset: 5, default: true },
                'nope.n': { default: 9 },
                'b.nope': { default: 9 },
            },
        })
        expect(tool.params['b.n']).toMatchObject({ default: 7, reset: 3, hint: 'Own' })
        expect(tool.params['b.n'].kind === 'number' && tool.params['b.n'].min).toBe(-100)
        expect(tool.params['n']).toEqual(plain.params['n'])
        expect(tool.params['b.alpha']).toEqual(plain.params['b.alpha'])
        // A reset on a param that is not a number is ignored.
        expect(tool.params['b.multiOnly']).not.toHaveProperty('reset')
        expect(tool.params['b.multiOnly']).toMatchObject({ default: true })
        expect(tool.params['b.multiOnly'].visibleWhen).toBeDefined()
        expect(Object.keys(tool.params)).toEqual(Object.keys(plain.params))
        expect(tool.owners).toEqual(plain.owners)
        expect(tool.flatKey('b', 'n')).toBe('b.n')
    })

    it('gives a param the flat key and the look of the sheet; that key is free for no other node', () => {
        const look = { label: 'Size', section: 'Shape', min: 0, max: 9, step: 3, visual: 'size' } as const
        const tool = compileGraph(structureOf(S2), testTypes, {
            // `a` is before `b` and has the keys `seed` and `n` too
            specs: { 'b.n': { key: 'seed', ...look }, 'b.alpha': { key: 'fade' } },
        })
        const flats = Object.fromEntries(Object.entries(tool.owners).map(([k, o]) => [`${o.node}.${o.key}`, k]))
        expect(flats).toMatchObject({ 'b.n': 'seed', 'b.alpha': 'fade', 'a.seed': 'a.seed', 'a.n': 'n' })
        expect(flats['b.seed']).toBe('b.seed')
        expect(tool.params.seed).toMatchObject(look)
        expect(tool.flatKey('b', 'n')).toBe('seed')
        const lines = tool.lineArt({ ...d(tool), n: 1, seed: 2 }, { frame }, undefined)
        expect(lines.map((l) => l.points)).toEqual([
            [0, 0, 100, 50],
            [0, 0, 200, 50],
        ])
    })

    it('puts the params of an order first, in that order, then the others in node order', () => {
        const plain = Object.keys(compile(S2).params)
        const tool = compileGraph(structureOf(S2), testTypes, { order: ['b.seed', 'a.seed', 'zz.n', 'b.seed'] })
        const keys = Object.keys(tool.params)
        expect(keys.slice(0, 2)).toEqual(['b.seed', 'seed'])
        expect(keys.slice(2)).toEqual(plain.filter((k) => k !== 'b.seed' && k !== 'seed'))
        expect(Object.keys(tool.owners)).toEqual(Object.keys(compile(S2).owners))
        expect(tool.flatKey('b', 'seed')).toBe('b.seed')
    })

    it('gives each node its own values', () => {
        const tool = compile(S2)
        expect(tool.lineArt({ ...d(tool), n: 1, 'b.n': 2 }, { frame }, undefined)).toEqual([
            { pen: 1, points: [0, 0, 100, 50] },
            { pen: 1, points: [0, 0, 200, 50] },
        ])
    })

    it('shows a param by the pen mode of the output node', () => {
        const tool = compile(S2)
        const multi = visibleParams(tool.params, { ...d(tool), penMode: 'multi' }, 'lineArt')
        expect(multi).toContain('multiOnly')
        expect(multi).toContain('b.multiOnly')
        const single = visibleParams(tool.params, { ...d(tool), penMode: 'single' }, 'lineArt')
        expect(single).not.toContain('multiOnly')
        expect(single).not.toContain('b.multiOnly')
    })

    it('shows a param by the rule of a sheet, which reads the flat values of the tool in place of the node rule', () => {
        const rule = (v: Record<string, ParamValue>) => v.n === 2
        const tool = compileGraph(structureOf(S2), testTypes, {
            specs: { 'b.alpha': { visibleWhen: rule }, 'b.multiOnly': { visibleWhen: rule } },
        })
        const shown = (over: Record<string, ParamValue>) =>
            visibleParams(tool.params, { ...d(tool), ...over }, 'lineArt')
        // `n` is the flat key of a's `n`: b's own `n` is `b.n`
        expect(shown({ n: 2, 'b.n': 1, penMode: 'single' })).toEqual(expect.arrayContaining(['b.alpha', 'b.multiOnly']))
        const hidden = shown({ n: 1, 'b.n': 2, penMode: 'multi' })
        expect(hidden).not.toContain('b.alpha')
        expect(hidden).not.toContain('b.multiOnly')
        // a's own rule stays
        expect(hidden).toContain('multiOnly')
        expect(visibleParams(tool.params, {}, 'lineArt')).not.toContain('b.alpha')
    })
})

describe('compileGraph lineArt', () => {
    it('asks the inputs for the frame of their consumer', () => {
        const tool = compile(S1)
        expect(tool.lineArt({ ...d(tool), inset: 5 }, { frame }, undefined)).toEqual([
            { pen: 1, points: [5, 5, 95, 45] },
        ])
        expect(tool.lineArt({ ...d(tool), inset: 5, penMode: 'multi' }, { frame }, undefined)).toEqual([
            { pen: 2, points: [5, 5, 95, 45] },
        ])
    })

    it('evaluates a node used twice one time, in the frame of its first consumer', () => {
        const tool = compile(
            graphOf(
                [
                    ['a', 'src'],
                    ['i', 'inset'],
                    ['j', 'join'],
                    ['o', 'out'],
                ],
                [
                    ['a', 'i', 'art'],
                    ['i', 'j', 'back'],
                    ['a', 'j', 'front'],
                    ['j', 'o', 'art'],
                ]
            )
        )
        const p = { ...d(tool), inset: 5, penMode: 'multi' }
        const before = prepared.length
        const data = tool.prepare!(p, { frame })
        expect(prepared.length).toBe(before + 1)
        expect(tool.lineArt(p, { frame }, data).map((l) => l.points)).toEqual([
            [5, 5, 95, 45],
            [0, 0, 90, 40],
        ])
    })

    it('gives empty art for an input without a wire', () => {
        const tool = compile(ONLY_OUT)
        expect(tool.lineArt(d(tool), { frame }, undefined)).toEqual([])
        expect(tool.prepare).toBeUndefined()
        expect(tool.color).toBeUndefined()
    })

    it('does not evaluate a node the output does not reach', () => {
        const tool = compile(
            graphOf(
                [
                    ['a', 'src'],
                    ['x', 'boom'],
                    ['o', 'out'],
                ],
                [['a', 'o', 'art']]
            )
        )
        expect(() => tool.lineArt(d(tool), { frame }, undefined)).not.toThrow()
        expect(tool.params.b).toBeDefined()
    })
})

describe('compileGraph prepare', () => {
    it('reads the deps of heavy nodes and the frame params on their way to the output', () => {
        const tool = compile(S1)
        expect(tool.prepareDeps).toEqual(['seed', 'inset'])
        expect(tool.prepareUsesFrame).toBe(true)
        const data = tool.prepare!({ ...d(tool), inset: 5 }, { frame })
        expect(data).not.toBeInstanceOf(Promise)
        expect(data).toEqual({ a: { seed: 0, w: 90, draft: false } })
    })

    it('drafts the synchronous part of every prepare', async () => {
        const tool = compile(LAZY)
        const { value, coarse } = draftPrepare(() => tool.prepare!(d(tool), { frame }))
        expect(coarse).toBe(true)
        expect(value).toBeInstanceOf(Promise)
        const data = (await value) as Record<string, { draft: boolean }>
        expect(data.a.draft).toBe(true)
        expect(data.z.draft).toBe(true)
    })
})

describe('compileGraph color', () => {
    it('draws the inputs of a node without color', () => {
        const tool = compile(S1)
        const { target, calls } = recorder()
        tool.color!(target, { ...d(tool), inset: 0 }, { frame }, undefined)
        expect(calls).toEqual([['rect', 0, 0, 100, 50, { fill: '#000000' }]])
        expect(tool.params.tone.only).toBe('color')
    })

    it('has no color when a reached source has none', () => {
        expect(compile(LAZY).color).toBeUndefined()
    })
})

describe('compileGraph hooks', () => {
    it('clips to the clip rect of the node before the output', () => {
        const tool = compile(S1)
        expect(tool.clipRect!({ ...d(tool), inset: 5 }, frame)).toEqual({ x: 5, y: 5, w: 90, h: 40 })
        expect(tool.clipRect!({ ...d(tool), inset: 0 }, frame)).toBeNull()
        const s2 = compile(S2)
        expect(s2.clipRect!(d(s2), frame)).toBeNull()
    })

    it('maps the gestures of upstream nodes and renames their keys', () => {
        const s1 = compile(S1)
        expect(s1.canvas!(d(s1), frame, undefined)).toEqual([{ kind: 'scale', label: 'N+', key: 'n' }])
        const s2 = compile(S2)
        expect(s2.canvas!(d(s2), frame, undefined).map((g) => (g.kind === 'drag' ? '' : g.key))).toEqual(['n', 'b.n'])
        expect(compile(ONLY_OUT).canvas).toBeUndefined()
    })

    it('gives the messages and the options of the nodes', () => {
        const s1 = compile(S1)
        expect(s1.messages!({ ...d(s1), n: 0 }, undefined)).toEqual(['empty'])
        expect(Object.keys(compile(S2).dynamicOptions!(undefined))).toEqual(['n', 'b.n'])
    })

    it('takes the flags from the reached nodes', () => {
        const s1 = compile(S1)
        expect(s1.worker).toBe(true)
        expect(s1.gpuPreview).toBe(true)
        expect(s1.clipToFrame).toBeUndefined()
        const lazy = compile(LAZY)
        expect(lazy.worker).toBe(false)
        expect(lazy.clipToFrame).toBe(false)
        expect(lazy.gpuPreview).toBe(false)
    })

    it('lists the params offset copies keep', () => {
        expect(compile(S1).fixedInCopies).toEqual(new Set(['inset']))
    })
})

describe('compileGraph and a node with no input', () => {
    const chain: [string, string][] = [
        ['a', 'src'],
        ['i', 'inset'],
        ['k', 'inset'],
        ['o', 'out'],
    ]
    const count = (g: Graph) => {
        const tool = compile(g)
        return (tool.messages?.(d(tool), undefined) ?? []).length
    }

    it('gives one message for a chain with its middle node removed', () => {
        const broken = graphOf(
            chain.filter(([id]) => id !== 'i'),
            [['k', 'o', 'art']]
        )
        expect(count(broken)).toBe(1)
    })

    it('gives one message for an output with nothing wired', () => {
        expect(count(ONLY_OUT)).toBe(1)
    })

    it('gives none for the same chain fully wired', () => {
        const wired = graphOf(chain, [
            ['a', 'i', 'art'],
            ['i', 'k', 'art'],
            ['k', 'o', 'art'],
        ])
        expect(count(wired)).toBe(0)
    })

    it('gives none for a node with one of its inputs wired', () => {
        const half = graphOf(
            [
                ['a', 'src'],
                ['j', 'join'],
                ['o', 'out'],
            ],
            [
                ['a', 'j', 'back'],
                ['j', 'o', 'art'],
            ]
        )
        expect(count(half)).toBe(0)
    })
})

describe('compileGraph identity', () => {
    it('names the tool by its structure unless told otherwise', () => {
        const s = structureOf(S1)
        const tool = compileGraph(s, testTypes)
        expect(tool.id).toBe('graph:' + structureKey(s))
        expect(tool.name).toBe('Graph')
        expect(tool.structure).toEqual(s)
        const named = compileGraph(s, testTypes, { id: 'x', name: 'X' })
        expect(named.id).toBe('x')
        expect(named.name).toBe('X')
    })

    it('refuses a bad structure', () => {
        const s = structureOf(S1)
        expect(() => compileGraph({ ...s, nodes: [...s.nodes, { id: 'n', type: 'nope' }] }, testTypes)).toThrow(
            /Unknown node type: nope/
        )
        const cycle = structureOf(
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
        )
        expect(() => compileGraph(cycle, testTypes)).toThrow(/cycle/)
        expect(() => compileGraph({ nodes: [{ id: 'a', type: 'src' }], wires: [] }, testTypes)).toThrow()
    })
})

describe('prepared data of a node', () => {
    it('is only read from the data the node owns, not from Object.prototype', () => {
        const seen: unknown[] = []
        const probe = defineNode({
            type: 'probe',
            name: 'Probe',
            category: 'source',
            inputs: [],
            output: 'art',
            params: {},
            lineArt: (_p, _c, _i, data) => (seen.push(data), []),
        })
        const types: NodeLookup = (t) => (t === 'probe' ? probe : testTypes(t))
        const g = graphOf(
            [
                ['constructor', 'src'],
                ['o', 'out'],
            ],
            [['constructor', 'o', 'art']]
        )
        g.nodes[0].type = 'probe'
        const tool = compileGraph(structureOf(g), types)
        tool.lineArt(defaultParams(tool.params), { frame }, {})
        expect(seen).toEqual([undefined])
    })
})

describe('placement of the later nodes', () => {
    const seen: unknown[] = []
    const probe = defineNode({
        type: 'probe',
        name: 'Probe',
        category: 'source',
        inputs: [],
        output: 'art',
        params: {},
        lineArt: (_p, ctx) => (seen.push('placement' in ctx ? ctx.placement : 'none'), []),
    })
    const turn = defineNode({
        type: 'turn',
        name: 'Turn',
        category: 'modify',
        inputs: [{ key: 'art', label: 'Art', type: 'art' }],
        output: 'art',
        params: {
            k: { kind: 'number', label: 'K', min: 0, max: 10, default: 2, step: 1 },
            deg: { kind: 'number', label: 'Deg', min: 0, max: 360, default: 30, step: 1 },
        },
        inputPlacement: (p) => ({ scale: p.k, rotation: p.deg }),
        lineArt: (_p, _c, i) => i.art,
    })
    const types: NodeLookup = (t) => (t === 'probe' ? probe : t === 'turn' ? turn : testTypes(t))
    const chain = (...mods: string[]) => {
        const ids = ['a', ...mods, 'o']
        return {
            nodes: [{ id: 'a', type: 'probe' }, ...mods.map((id) => ({ id, type: 'turn' })), { id: 'o', type: 'out' }],
            wires: ids.slice(1).map((to, n) => ({ from: ids[n], to, input: 'art' })),
        }
    }
    const run = (mods: string[], values: Record<string, number> = {}) => {
        seen.length = 0
        const tool = compileGraph(chain(...mods), types)
        tool.lineArt({ ...defaultParams(tool.params), ...values }, { frame }, {})
        return seen
    }

    it('is absent when no later node scales or turns the art', () => {
        expect(run([])).toEqual(['none'])
    })

    it('reaches a source node, and two nodes in a row multiply the scale and add the turn', () => {
        expect(run(['t1', 't2'])).toEqual([{ scale: 4, rotation: 60 }])
        expect(run(['t1', 't2'], { k: 3, 't2.deg': 15 })).toEqual([{ scale: 6, rotation: 45 }])
    })
})

/** `[id, type]` nodes wired in a row into `o:out`, each to the first input of the next. */
function chainOf(...nodes: [string, string][]): Graph {
    const all: [string, string][] = [...nodes, ['o', 'out']]
    return graphOf(
        all,
        all.slice(1).map(([to, type], i) => [all[i][0], to, testTypes(type)!.inputs[0].key])
    )
}
/** `d:dots → h:hide → k:ink → o:out` */
const DOTS = chainOf(['d', 'dots'], ['h', 'hide'], ['k', 'ink'])
/** `d:dots → h:hide → k:ink → i:inset → o:out` */
const DOTS_INSET = chainOf(['d', 'dots'], ['h', 'hide'], ['k', 'ink'], ['i', 'inset'])

describe('compileGraph shapes', () => {
    it('prepares a heavy node with the line art of its input, in its own frame', () => {
        const tool = compile(DOTS)
        expect(tool.prepare!({ ...d(tool), n: 5 }, { frame })).toEqual({ h: { seen: 5, w: 100 } })
        const inner = compile(DOTS_INSET)
        expect(inner.prepare!({ ...d(inner), inset: 5 }, { frame })).toEqual({ h: { seen: 3, w: 90 } })
    })

    it('does not evaluate the input of a node that has its data', () => {
        const tool = compile(DOTS)
        const p = d(tool)
        const data = tool.prepare!(p, { frame })
        const before = dotsCalls.n
        expect(tool.lineArt(p, { frame }, data)).toEqual([{ pen: 1, points: [100, 3] }])
        expect(dotsCalls.n).toBe(before)
        expect(tool.lineArt(p, { frame }, null)).toEqual([
            { pen: 1, points: [0, 0] },
            { pen: 1, points: [1, 0] },
            { pen: 1, points: [2, 0] },
        ])
        expect(dotsCalls.n).toBe(before + 1)
    })

    it('prepares again for a line art param upstream, not for a colour param or the pen mode', () => {
        const tool = compile(DOTS_INSET)
        expect(tool.prepareDeps).toContain('n')
        expect(tool.prepareDeps).toContain('inset')
        expect(tool.prepareDeps).not.toContain('tone')
        expect(tool.prepareDeps).not.toContain('penMode')
        expect(tool.worker).toBe(true)
        expect(tool.prepareUsesFrame).toBe(true)
    })

    it('prepares two chains, each with the params of its own source', () => {
        const tool = compile(
            graphOf(
                [
                    ['d', 'dots'],
                    ['h', 'hide'],
                    ['k', 'ink'],
                    ['d2', 'dots'],
                    ['h2', 'hide'],
                    ['k2', 'ink'],
                    ['j', 'join'],
                    ['o', 'out'],
                ],
                [
                    ['d', 'h', 'shapes'],
                    ['h', 'k', 'shapes'],
                    ['k', 'j', 'back'],
                    ['d2', 'h2', 'shapes'],
                    ['h2', 'k2', 'shapes'],
                    ['k2', 'j', 'front'],
                    ['j', 'o', 'art'],
                ]
            )
        )
        expect(tool.prepare!({ ...d(tool), 'd2.n': 4 }, { frame })).toEqual({
            h: { seen: 3, w: 100 },
            h2: { seen: 4, w: 100 },
        })
        expect([...tool.prepareDeps!].sort()).toEqual(['d2.n', 'n'])
    })

    it('prepares again for a frame param on the way of a node upstream that another branch reached first', () => {
        // the inset branch reaches `d` first: its inset decides the frame of the shapes `h` reads
        const tool = compile(
            graphOf(
                [
                    ['d', 'dots'],
                    ['k1', 'ink'],
                    ['i', 'inset'],
                    ['h', 'hide'],
                    ['k2', 'ink'],
                    ['j', 'join'],
                    ['o', 'out'],
                ],
                [
                    ['d', 'k1', 'shapes'],
                    ['k1', 'i', 'art'],
                    ['i', 'j', 'back'],
                    ['d', 'h', 'shapes'],
                    ['h', 'k2', 'shapes'],
                    ['k2', 'j', 'front'],
                    ['j', 'o', 'art'],
                ]
            )
        )
        expect([...tool.prepareDeps!].sort()).toEqual(['inset', 'n'])
    })

    it('uses the frame for a heavy node with inputs, whatever its own flag says', () => {
        const blind = defineNode({ ...testTypes('hide')!, type: 'blind', prepareUsesFrame: false })
        const types: NodeLookup = (t) => (t === 'blind' ? blind : testTypes(t))
        const { nodes, wires } = structureOf(chainOf(['d', 'dots'], ['b', 'hide'], ['k', 'ink']))
        const tool = compileGraph(
            { nodes: nodes.map((n) => (n.id === 'b' ? { ...n, type: 'blind' } : n)), wires },
            types
        )
        expect(tool.prepareUsesFrame).toBe(true)
    })

    it('prepares a heavy node after the heavy node upstream of it, with its data', async () => {
        const sync = compile(chainOf(['d', 'dots'], ['h1', 'hide'], ['h2', 'hide'], ['k', 'ink']))
        expect(sync.prepare!(d(sync), { frame })).toEqual({ h1: { seen: 3, w: 100 }, h2: { seen: 4, w: 100 } })
        const later = compile(chainOf(['d', 'dots'], ['s', 'slow'], ['h', 'hide'], ['k', 'ink']))
        const data = later.prepare!(d(later), { frame })
        expect(data).toBeInstanceOf(Promise)
        expect(await data).toEqual({ s: { seen: 3, w: 100 }, h: { seen: 4, w: 100 } })
    })

    /** `d:dots` into two heavy nodes `h1:a` and `h2:b`, each through an `ink` into `j:join` → `o:out`. */
    const twoOnOne = (a: string, b: string) =>
        compile(
            graphOf(
                [
                    ['d', 'dots'],
                    ['h1', a],
                    ['h2', b],
                    ['k1', 'ink'],
                    ['k2', 'ink'],
                    ['j', 'join'],
                    ['o', 'out'],
                ],
                [
                    ['d', 'h1', 'shapes'],
                    ['d', 'h2', 'shapes'],
                    ['h1', 'k1', 'shapes'],
                    ['h2', 'k2', 'shapes'],
                    ['k1', 'j', 'back'],
                    ['k2', 'j', 'front'],
                    ['j', 'o', 'art'],
                ]
            )
        )

    it('runs a source once for two heavy nodes on it', () => {
        const tool = twoOnOne('hide', 'hide')
        const before = dotsCalls.n
        expect(tool.prepare!(d(tool), { frame })).toEqual({ h1: { seen: 3, w: 100 }, h2: { seen: 3, w: 100 } })
        expect(dotsCalls.n).toBe(before + 1)
    })

    it('runs a source once for two heavy nodes on it, one of them async', async () => {
        const tool = twoOnOne('slow', 'hide')
        const before = dotsCalls.n
        const data = tool.prepare!(d(tool), { frame })
        expect(data).toBeInstanceOf(Promise)
        expect(await data).toEqual({ h1: { seen: 3, w: 100 }, h2: { seen: 3, w: 100 } })
        expect(dotsCalls.n).toBe(before + 1)
    })

    it('stays synchronous while no prepare returns a Promise', () => {
        const tool = compile(DOTS)
        const { value } = draftPrepare(() => tool.prepare!(d(tool), { frame }))
        expect(value).not.toBeInstanceOf(Promise)
        expect(value).toEqual({ h: { seen: 3, w: 100 } })
    })

    it('paints the shapes of the source through a node without paints', () => {
        const tool = compile(DOTS)
        const { target, calls } = recorder()
        tool.color!(target, { ...d(tool), tone: '#123456' }, { frame }, tool.prepare!(d(tool), { frame }))
        expect(calls).toEqual([0, 1, 2].map((i) => ['rect', i, 0, 1, 1, { fill: '#123456' }]))
    })

    it('has no color when a shapes source has no paints', () => {
        const bare = defineNode({
            type: 'bare',
            name: 'Bare',
            category: 'source',
            inputs: [],
            output: 'shapes',
            params: {},
            lineArt: () => ({ count: 0, lines: [], hides: false }),
        })
        const types: NodeLookup = (t) => (t === 'bare' ? bare : testTypes(t))
        const g = structureOf(DOTS)
        const tool = compileGraph(
            { ...g, nodes: g.nodes.map((n) => (n.id === 'd' ? { ...n, type: 'bare' } : n)) },
            types
        )
        expect(tool.color).toBeUndefined()
        expect(compile(DOTS).color).toBeDefined()
    })

    it('gives empty shapes for an input without a wire', () => {
        const alone = compile(chainOf(['k', 'ink']))
        expect(alone.lineArt(d(alone), { frame }, undefined)).toEqual([])
        expect(alone.prepare).toBeUndefined()
        expect(alone.color).toBeUndefined()
        const tool = compile(
            graphOf(
                [
                    ['a', 'src'],
                    ['k', 'ink'],
                    ['j', 'join'],
                    ['o', 'out'],
                ],
                [
                    ['a', 'j', 'back'],
                    ['k', 'j', 'front'],
                    ['j', 'o', 'art'],
                ]
            )
        )
        const { target, calls } = recorder()
        tool.color!(target, d(tool), { frame }, undefined)
        expect(calls).toEqual([['rect', 0, 0, 100, 50, { fill: '#000000' }]])
    })

    it('refuses a wire from a shapes output to an art input', () => {
        const g = graphOf(
            [
                ['d', 'dots'],
                ['i', 'inset'],
                ['o', 'out'],
            ],
            [
                ['d', 'i', 'art'],
                ['i', 'o', 'art'],
            ]
        )
        expect(checkStructure(structureOf(g), testTypes)).toBe('Wire from d does not fit i.art')
    })
})

describe('compileGraph field and points', () => {
    /** `r:row-points` (and `f:flat-field`) → `l:lift` → `k:ink` → `o:out` */
    const LIFT = graphOf(
        [
            ['r', 'row-points'],
            ['f', 'flat-field'],
            ['l', 'lift'],
            ['k', 'ink'],
            ['o', 'out'],
        ],
        [
            ['r', 'l', 'points'],
            ['f', 'l', 'height'],
            ['l', 'k', 'shapes'],
            ['k', 'o', 'art'],
        ]
    )
    const without = (g: Graph, from: string): Graph => ({ ...g, wires: g.wires.filter((w) => w.from !== from) })

    it('evaluates a node with inputs of two types', () => {
        const tool = compile(LIFT)
        expect(tool.lineArt({ ...d(tool), level: 3 }, { frame }, undefined)).toEqual([
            { pen: 1, points: [0, 8, 10, 8] },
        ])
        const flat = compile(without(LIFT, 'f'))
        expect(flat.lineArt(d(flat), { frame }, undefined)).toEqual([{ pen: 1, points: [0, 5, 10, 5] }])
        const empty = compile(without(LIFT, 'r'))
        expect(empty.lineArt(d(empty), { frame }, undefined)).toEqual([{ pen: 1, points: [] }])
    })

    it('has colour when the sources of art and shapes can paint, whatever the fields and points come from', () => {
        const g = chainOf(['r', 'row-points'], ['l', 'points-lines'], ['k', 'ink'])
        const tool = compile(g)
        const { target, calls } = recorder()
        tool.color!(target, { ...d(tool), top: 7 }, { frame }, undefined)
        expect(calls).toEqual([['path', [Float64Array.of(0, 7, 10, 7)], false, {}]])
        // `lift` starts the shapes and has no paints
        expect(compile(LIFT).color).toBeUndefined()
        // a source without colour that the output does not reach
        const apart = graphOf([['z', 'lazy']], [])
        expect(compile({ ...g, nodes: [...g.nodes, ...apart.nodes] }).color).toBeDefined()
    })

    it('draws on the GPU by the flag of the node that starts the drawing, whatever its points come from', () => {
        const flagged = { ...testTypes('points-lines')!, gpuPreview: true }
        const s = structureOf(chainOf(['r', 'row-points'], ['l', 'points-lines'], ['k', 'ink']))
        expect(compileGraph(s, (t) => (t === 'points-lines' ? flagged : testTypes(t))).gpuPreview).toBe(true)
    })

    it('paints the shapes of a node without paints whose first input is a field', () => {
        const bend = defineNode({
            type: 'bend',
            name: 'Bend',
            category: 'modify',
            inputs: [
                { key: 'by', label: 'By', type: 'field' },
                { key: 'shapes', label: 'Shapes', type: 'shapes' },
            ],
            output: 'shapes',
            params: {},
            lineArt: (_p, _c, inputs) => inputs.shapes,
        })
        const s = structureOf(chainOf(['d', 'dots'], ['b', 'hide'], ['k', 'ink']))
        const nodes = s.nodes.map((n) => (n.id === 'b' ? { ...n, type: 'bend' } : n))
        const tool = compileGraph({ ...s, nodes }, (t) => (t === 'bend' ? bend : testTypes(t)))
        const { target, calls } = recorder()
        tool.color!(target, d(tool), { frame }, undefined)
        expect(calls).toHaveLength(3)
    })

    it('does not ask for a field, but asks for points', () => {
        const messages = (g: Graph) => {
            const tool = compile(g)
            return tool.messages?.(d(tool), undefined) ?? []
        }
        expect(messages(chainOf(['q', 'keyed']))).toEqual([])
        expect(messages(without(LIFT, 'f'))).toEqual([])
        expect(messages(without(LIFT, 'r'))).toEqual(['Lift has no input. Connect a node to it.'])
        expect(messages(chainOf(['l', 'points-lines'], ['k', 'ink']))).toEqual([
            'Points Lines has no input. Connect a node to it.',
        ])
    })
})

describe('keyOf', () => {
    const nodes: [string, string][] = [
        ['f', 'flat-field'],
        ['g', 'flat-field'],
        ['m', 'both'],
        ['q', 'keyed'],
        ['o', 'out'],
    ]
    const keys = (wires: [string, string, string][], values: Record<string, number> = {}) => {
        const tool = compile(graphOf(nodes, [...wires, ['q', 'o', 'art']]))
        const data = tool.prepare!({ ...d(tool), ...values }, { frame }) as Record<string, { a: string; b: string }>
        return data.q
    }

    it('keyOf changes with a value or a wire upstream and not with a value elsewhere', () => {
        const wires: [string, string, string][] = [
            ['f', 'm', 'a'],
            ['m', 'q', 'a'],
            ['g', 'q', 'b'],
        ]
        const base = keys(wires)
        expect(keys(wires)).toEqual(base)
        // `level` is the value of f, `g.level` the value of g
        expect(keys(wires, { level: 2 }).a).not.toBe(base.a)
        expect(keys(wires, { level: 2 }).b).toBe(base.b)
        expect(keys(wires, { 'g.level': 2 }).a).toBe(base.a)
        // the same nodes, wired to the other input of `m`
        expect(keys([['f', 'm', 'b'], ...wires.slice(1)]).a).not.toBe(base.a)
        // one node into both inputs of `m` is not the same as two nodes
        const two = keys([...wires, ['g', 'm', 'b']])
        expect(two.a).not.toBe(keys([...wires, ['f', 'm', 'b']]).a)
        expect(keys([['m', 'q', 'a']])).toMatchObject({ b: '' })
    })

    it('refuses an input that the node does not have', () => {
        const wrong = {
            ...testTypes('keyed')!,
            prepare: (_p: unknown, _c: unknown, _i: unknown, run: any) => run.keyOf('c'),
        }
        const s = structureOf(graphOf(nodes, [['q', 'o', 'art']]))
        const tool = compileGraph(s, (t) => (t === 'keyed' ? wrong : testTypes(t)))
        expect(() => tool.prepare!(d(tool), { frame })).toThrow('q has no input c')
    })

    it('keyOf stays short when a node is wired into both inputs of the next, 30 times', () => {
        const row = Array.from({ length: 30 }, (_, i): [string, string] => [`m${i}`, 'both'])
        const ids = ['f', ...row.map(([id]) => id), 'q']
        const g = graphOf(
            [['f', 'flat-field'], ...row, ['q', 'keyed'], ['o', 'out']],
            [
                ...ids.slice(1).flatMap((to, i): [string, string, string][] => [
                    [ids[i], to, 'a'],
                    [ids[i], to, 'b'],
                ]),
                ['q', 'o', 'art'],
            ]
        )
        const tool = compile(g)
        const data = tool.prepare!(d(tool), { frame }) as Record<string, { a: string }>
        expect(data.q.a.length).toBeGreaterThan(0)
        expect(data.q.a.length).toBeLessThan(20_000)
    })
})

describe('the work of a prepare', () => {
    /** Runs `count` Displace Points in a row, each with 20,000,000 calculations to pay for, half of the limit. */
    const displaced = (count: number) => {
        let samples = 0
        const heavy = defineNode({
            type: 'heavy-field',
            name: 'Heavy Field',
            category: 'pattern',
            inputs: [],
            output: 'field',
            params: {},
            // for each of 4 points and 2 directions
            lineArt: () => ({ cost: () => 2_500_000, sample: (_at, _ctx, out) => (samples++, void out.fill(0)) }),
        })
        const row = ['p', ...Array.from({ length: count }, (_, i) => `d${i}`), 'l']
        const structure = {
            nodes: [
                { id: 'f', type: 'heavy-field' },
                { id: 'p', type: 'grid-points' },
                ...row.slice(1, -1).map((id) => ({ id, type: 'displace-points' })),
                { id: 'l', type: 'points-lines' },
                { id: 'k', type: 'ink' },
                { id: 'o', type: 'out' },
            ],
            wires: [
                ...row.slice(1).map((to, i) => ({ from: row[i], to, input: 'points' })),
                ...row.slice(1, -1).map((to) => ({ from: 'f', to, input: 'x' })),
                { from: 'l', to: 'k', input: 'shapes' },
                { from: 'k', to: 'o', input: 'art' },
            ],
        }
        const tool = compileGraph(structure, (t) => (t === 'heavy-field' ? heavy : (testTypes(t) ?? getNodeType(t))))
        const p = { ...d(tool), columns: 2, rows: 2 }
        return { prepare: () => tool.prepare!(p, { frame }), samples: () => samples }
    }
    const refused = 'This pattern needs too much calculation. Use fewer octaves or fewer points.'

    it('all heavy nodes of a graph share one budget', () => {
        expect(displaced(1).prepare).not.toThrow()
        expect(displaced(2).prepare).not.toThrow()
        const three = displaced(3)
        expect(three.prepare).toThrow(refused)
        // the kept result of the first run answers all of them: they count all the same
        expect(three.samples()).toBe(0)
    })

    it('the budget starts again for the next prepare', () => {
        const { prepare } = displaced(2)
        for (let i = 0; i < 3; i++) expect(prepare).not.toThrow()
    })
})

describe('the work of Hidden Lines', () => {
    /** `n` heavy nodes in a row, each with this work. */
    const hiding = (n: number, work: number) => {
        const hider = defineNode({
            type: 'hider',
            name: 'Hider',
            category: 'modify',
            inputs: [{ key: 'art', label: 'Art', type: 'art' }],
            output: 'art',
            params: {},
            prepare: (_p, _c, _i, run) => run.spendHiding(work),
            lineArt: (_p, _c, i) => i.art,
        })
        const ids = Array.from({ length: n }, (_, i) => `h${i}`)
        const nodes = [...ids.map((id) => ({ id, type: 'hider' })), { id: 'o', type: 'out' }]
        const wires = nodes.slice(1).map(({ id }, i) => ({ from: nodes[i].id, to: id, input: 'art' }))
        const tool = compileGraph({ nodes, wires }, (t) => (t === 'hider' ? hider : testTypes(t)))
        return () => tool.prepare!(d(tool), { frame })
    }

    it('all nodes of a graph share one budget, which starts again for the next prepare', () => {
        const two = hiding(2, 1e9)
        for (let i = 0; i < 3; i++) expect(two).not.toThrow()
        expect(hiding(3, 1e9)).toThrow('Hidden Lines needs too much calculation')
    })

    it.each([NaN, Infinity])('refuses the work %d', (work) => {
        expect(hiding(1, work)).toThrow('Hidden Lines needs too much calculation')
    })
})

describe('number wires', () => {
    const lookup: NodeLookup = (t) => testTypes(t) ?? getNodeType(t)
    type Wires = [from: string, to: string, input: string][]
    /** `n:noise → oc:octaves → dp:displace-points.x`, `p:grid-points → dp → l → k → o`, and the nodes and wires given. */
    const grid = (nodes: Record<string, string>, wires: Wires, specs?: Record<string, SpecOverride>) =>
        compileGraph(
            {
                nodes: [
                    ...Object.entries({ p: 'grid-points', n: 'noise', oc: 'octaves', dp: 'displace-points' }),
                    ...Object.entries({ l: 'points-lines', k: 'ink', o: 'out', ...nodes }),
                ].map(([id, type]) => ({ id, type })),
                wires: [
                    ...(<Wires>[
                        ['n', 'oc', 'field'],
                        ['oc', 'dp', 'x'],
                        ['p', 'dp', 'points'],
                        ['dp', 'l', 'points'],
                        ['l', 'k', 'shapes'],
                        ['k', 'o', 'art'],
                    ]),
                    ...wires,
                ].map(([from, to, input]) => ({ from, to, input })),
            },
            lookup,
            { specs }
        )
    /** The defaults of a tool with a small grid and the values given, by `<node>.<key>`. */
    const values = (tool: CompiledTool, over: Record<string, ParamValue>) => {
        const P = d(tool)
        for (const [ref, v] of Object.entries({ 'p.columns': 6, 'p.rows': 5, ...over })) {
            const [node, key] = ref.split('.')
            P[tool.flatKey(node, key)] = v
        }
        return P
    }
    const draw = (tool: CompiledTool, over: Record<string, ParamValue>) => {
        const P = values(tool, over)
        return tool.lineArt(P, { frame }, tool.prepare!(P, { frame }))
    }
    /** The value that a param of a node gets. */
    const seen = (tool: CompiledTool, node: string, key: string, over: Record<string, ParamValue>) =>
        tool.resolve(values(tool, over))[tool.flatKey(node, key)]

    it('one Number drives two params', () => {
        const wired = grid({ a: 'number' }, [
            ['a', 'p', 'columns'],
            ['a', 'p', 'rows'],
        ])
        const plain = grid({}, [])
        const art = draw(wired, { 'a.value': 8 })
        expect(art).toEqual(draw(plain, { 'p.columns': 8, 'p.rows': 8 }))
        expect(art).not.toEqual(draw(plain, {}))
        expect(wired.wired).toEqual({ columns: 'a', rows: 'a' })
    })

    it('Review Focus 1: limits and rounds a value, keeps the stored one for a result that is not finite', () => {
        const direct = (key: string, node = 'p', specs = {}) => grid({ a: 'number' }, [['a', node, key]], specs)
        expect(seen(direct('columns'), 'p', 'columns', { 'a.value': 3.7 })).toBe(4)
        expect(seen(direct('columns'), 'p', 'columns', { 'a.value': 1e5 })).toBe(500)
        // the range that a sheet gives
        const sheet = direct('columns', 'p', { 'p.columns': { max: 10 } })
        expect(seen(sheet, 'p', 'columns', { 'a.value': 1e5 })).toBe(10)
        expect(seen(direct('seed', 'n'), 'n', 'seed', { 'a.value': -0.25 })).toBe(0.75)
        const divided = grid({ m: 'math' }, [['m', 'p', 'columns']])
        const over = { 'm.a': 1, 'm.b': 0, 'm.operation': 'divide', 'p.columns': 7 }
        expect(seen(divided, 'p', 'columns', over)).toBe(7)
        expect(draw(divided, over)).toEqual(draw(grid({}, []), { 'p.columns': 7 }))
    })

    it('passes the default of a seed as it is, also outside 0 to 1', () => {
        const tool = grid({ a: 'number' }, [['a', 'n', 'seed']], { 'n.seed': { default: 7 } })
        expect(seen(tool, 'n', 'seed', { 'a.value': 7 })).toBe(7)
        expect(seen(tool, 'n', 'seed', { 'a.value': 7.25 })).toBe(0.25)
    })

    it('makes a seed below 1 of a number just below 0', () => {
        const tiny = { ...getNodeType('number')!, lineArt: () => -1e-20 }
        const tool = compileGraph(
            {
                nodes: [
                    { id: 'a', type: 'number' },
                    { id: 'n', type: 'noise' },
                    { id: 'o', type: 'out' },
                ],
                wires: [{ from: 'a', to: 'n', input: 'seed' }],
            },
            (t) => (t === 'number' ? tiny : lookup(t))
        )
        expect(tool.resolve(d(tool)).seed).toBe(0)
    })

    it('keeps one resolved object for a values object, which it does not change', () => {
        const tool = grid({ a: 'number' }, [['a', 'p', 'columns']])
        const P = values(tool, { 'a.value': 9 })
        const resolved = tool.resolve(P)
        expect(tool.resolve(P)).toBe(resolved)
        expect(tool.resolve(resolved)).toBe(resolved)
        expect([P.columns, resolved.columns]).toEqual([6, 9])
    })

    it('a chain of numbers changes the prepare key', () => {
        const tool = grid({ a: 'number', m: 'math', m2: 'math', free: 'number' }, [
            ['a', 'm', 'a'],
            ['m', 'm2', 'a'],
            ['m2', 'dp', 'xAmount'],
        ])
        const key = (over: Record<string, ParamValue>) => prepareKey(tool, values(tool, over), frame)
        expect(key({ 'a.value': 0.2 })).not.toBe(key({ 'a.value': 0.3 }))
        expect(key({ 'free.value': 0.2 })).toBe(key({ 'free.value': 0.3 }))
        // where a result is not finite, the stored value of the wired param counts: also inside the chain
        const divide = { 'm.operation': 'divide', 'm.b': 0 }
        expect(seen(tool, 'dp', 'xAmount', { ...divide, 'm2.a': 0.2 })).toBe(0.2)
        expect(key({ ...divide, 'm2.a': 0.2 })).not.toBe(key({ ...divide, 'm2.a': 0.3 }))
        const last = { 'm2.operation': 'divide', 'm2.b': 0 }
        expect(key({ ...last, 'dp.xAmount': 0.2 })).not.toBe(key({ ...last, 'dp.xAmount': 0.3 }))
    })

    it('a slider end starts no new calculation, also when a number is wired into it', () => {
        const tool = grid({ a: 'number', end: 'number' }, [
            ['a', 'dp', 'xAmount'],
            ['end', 'a', 'max'],
        ])
        const key = (over: Record<string, ParamValue>) => prepareKey(tool, values(tool, over), frame)
        const plain = key({})
        for (const ref of ['a.min', 'a.max', 'end.value']) expect(key({ [ref]: 0.7 }), ref).toBe(plain)
        expect(key({ 'a.value': 0.7 })).not.toBe(plain)
    })

    it('the ends of a slider are flat keys; a sheet with its own range drops them', () => {
        const specOf = (tool: CompiledTool, node: string, key: string) => tool.params[tool.flatKey(node, key)]
        const tool = grid({ a: 'number', b: 'number' }, [])
        expect(specOf(tool, 'b', 'value')).toMatchObject({ slider: { min: 'b.min', max: 'b.max' } })
        const sheet = grid({ a: 'number' }, [], { 'a.value': { min: 0, max: 5 } })
        expect(specOf(sheet, 'a', 'value')).not.toHaveProperty('slider')
    })

    it('offset copies keep what drives a param that they keep', () => {
        // `n` of `src` is not kept, `inset` of `inset` is
        const nodes = {
            s: 'src',
            i: 'inset',
            far: 'number',
            m: 'math',
            other: 'number',
            sd: 'number',
            ns: 'noise',
            o: 'out',
        }
        const wires = [
            ['s', 'i', 'art'],
            ['i', 'o', 'art'],
            ['far', 'm', 'a'],
            ['m', 'i', 'inset'],
            ['other', 's', 'n'],
            ['sd', 'ns', 'seed'],
        ].map(([from, to, input]) => ({ from, to, input }))
        const tool = compileGraph({ nodes: Object.entries(nodes).map(([id, type]) => ({ id, type })), wires }, lookup)
        const kept = (node: string, key: string) => tool.fixedInCopies.has(tool.flatKey(node, key))
        expect([kept('i', 'inset'), kept('m', 'a'), kept('m', 'b'), kept('far', 'value')]).toEqual(Array(4).fill(true))
        expect(kept('other', 'value')).toBe(false)
        // another seed would be another drawing
        expect(kept('sd', 'value')).toBe(true)
        // a wired param has no value of its own, a slider end changes no art
        expect([kept('s', 'n'), kept('other', 'min'), kept('other', 'max')]).toEqual(Array(3).fill(true))
    })

    it('a number wired into the scale after a heavy node changes the prepare key', () => {
        const nodes = { p: 'grid-points', dp: 'displace-points', sc: 'scale-points', l: 'points-lines', k: 'ink' }
        const wires: Wires = [
            ['p', 'dp', 'points'],
            ['dp', 'sc', 'points'],
            ['a', 'sc', 'scale'],
            ['sc', 'l', 'points'],
            ['l', 'k', 'shapes'],
            ['k', 'o', 'art'],
        ]
        const tool = compileGraph(
            {
                nodes: Object.entries({ a: 'number', ...nodes, o: 'out' }).map(([id, type]) => ({ id, type })),
                wires: wires.map(([from, to, input]) => ({ from, to, input })),
            },
            lookup
        )
        const key = (value: number) => prepareKey(tool, values(tool, { 'a.value': value }), frame)
        expect(key(0.5)).not.toBe(key(0.8))
    })

    // lacunarity: the cost stays the same, so only the key tells the kept results apart
    it.each([
        ['octaves', 1, 3],
        ['lacunarity', 1.5, 2.5],
    ])('keyOf reads the wired value: %s', (key, one, two) => {
        const tool = grid({ a: 'number' }, [['a', 'oc', key]])
        const art = (value: number) => draw(tool, { 'a.value': value, 'dp.xAmount': 0.2, 'dp.yAmount': 0.2 })
        expect(art(one)).not.toEqual(art(two))
    })

    it('Review Focus 2: visible when reads the wired value, canvas drops the wired axis', () => {
        const drags = (...keys: string[]) => {
            const wires = keys.map((key): [string, string, string] => ['a', 'p', key])
            const tool = grid({ a: 'number' }, wires)
            return tool.canvas!(values(tool, {}), frame, undefined)
        }
        expect(drags()).toMatchObject([{ kind: 'drag', x: { key: 'xOffset' }, y: { key: 'yOffset' } }])
        const [drag, ...others] = drags('xOffset')
        expect(others).toEqual([])
        expect(drag).toMatchObject({ kind: 'drag', y: { key: 'yOffset' } })
        expect(drag).not.toHaveProperty('x')
        expect(drags('xOffset', 'yOffset')).toEqual([])

        // `src` has a scale gesture on `n`; the rules: one of the node, one of a sheet
        const base = testTypes('src')!
        const rule = (P: Record<string, ParamValue>) => P.n === 2
        const src = { ...base, params: { ...base.params, multiOnly: { ...base.params.multiOnly, visibleWhen: rule } } }
        const wires = [
            { from: 'a', to: 's', input: 'n' },
            { from: 's', to: 'o', input: 'art' },
        ]
        const nodes = Object.entries({ s: 'src', a: 'number', o: 'out' }).map(([id, type]) => ({ id, type }))
        const tool = compileGraph({ nodes, wires }, (t) => (t === 'src' ? src : lookup(t)), {
            specs: { 's.alpha': { visibleWhen: rule } },
        })
        const shown = (over: Record<string, ParamValue>) =>
            visibleParams(tool.params, { ...d(tool), ...over }, 'lineArt')
        expect(shown({ n: 1, value: 2 })).toEqual(expect.arrayContaining(['alpha', 'multiOnly']))
        const hidden = shown({ n: 2, value: 1 })
        expect(hidden).not.toContain('alpha')
        expect(hidden).not.toContain('multiOnly')
        expect(tool.canvas!(d(tool), frame, undefined)).toEqual([])
    })

    it('messages and flags do not see number wires', () => {
        const plain = grid({}, [])
        const wired = grid({ a: 'number' }, [['a', 'p', 'columns']])
        expect(wired.messages?.(d(wired), undefined)).toEqual(plain.messages?.(d(plain), undefined))
        expect([wired.worker, wired.gpuPreview, !!wired.color]).toEqual([plain.worker, plain.gpuPreview, !!plain.color])
    })

    it.each((tools as CompiledTool[]).map((t) => [t.id, t] as const))(
        'resolve gives the same object for a graph without number wires: %s',
        (_id, tool) => {
            const P = d(tool)
            expect(tool.resolve(P)).toBe(P)
        }
    )

    it('100 Math nodes with one node in both params finish', () => {
        const ids = ['a', ...Array.from({ length: 100 }, (_, i) => `m${i}`)]
        const tool = grid(Object.fromEntries(ids.map((id) => [id, id === 'a' ? 'number' : 'math'])), [
            ...ids.slice(1).flatMap((to, i): Wires => [
                [ids[i], to, 'a'],
                [ids[i], to, 'b'],
            ]),
            [ids.at(-1)!, 'p', 'columns'],
        ])
        const max = Object.fromEntries(ids.slice(1).map((id) => [`${id}.operation`, 'max']))
        expect(seen(tool, 'p', 'columns', { ...max, 'a.value': 12 })).toBe(12)
    })
})

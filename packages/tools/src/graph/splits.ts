import { MAX_EXPOSED, MAX_GROUPS, MAX_NODES, MAX_WIRES } from './limits'
import { getNodeType } from './nodes'
import type { NodeLookup } from './types'

/** One node of the chain that replaces a split core node. The first has `suffix: ''` and keeps the old node's id. */
export interface SplitStep {
    suffix: string
    type: string
    /** The input of this node that takes the node before it; '' for the first node. */
    input: string
}

/** source → `hidden` (hidden-lines) → `pens` (spread-pens) → `colours` (ramp-colours) → `bg` (background). */
export function ringsChain(sourceType: string): readonly SplitStep[] {
    return [
        { suffix: '', type: sourceType, input: '' },
        { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
        { suffix: 'pens', type: 'spread-pens', input: 'shapes' },
        { suffix: 'colours', type: 'ramp-colours', input: 'shapes' },
        { suffix: 'bg', type: 'background', input: 'art' },
    ]
}

/**
 * Waves: rows → `fill` (fill-below) → `hidden` (hidden-lines) → `pens` (spread-pens) → `connect` (connect-rows) →
 * `colours` (wave-colours) → `bg` (background).
 */
export const wavesChain: readonly SplitStep[] = [
    { suffix: '', type: 'wave-rows', input: '' },
    { suffix: 'fill', type: 'fill-below', input: 'shapes' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'spread-pens', input: 'shapes' },
    { suffix: 'connect', type: 'connect-rows', input: 'shapes' },
    { suffix: 'colours', type: 'wave-colours', input: 'shapes' },
    { suffix: 'bg', type: 'background', input: 'art' },
]

/**
 * Displace: rows → `fill` (fill-below) → `hidden` (hidden-lines) → `pens` (spread-pens) → `join` (join-lines) →
 * `colours` (displace-colours) → `bg` (plain-background).
 */
export const displaceChain: readonly SplitStep[] = [
    { suffix: '', type: 'displaced-rows', input: '' },
    { suffix: 'fill', type: 'fill-below', input: 'shapes' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'spread-pens', input: 'shapes' },
    { suffix: 'join', type: 'join-lines', input: 'shapes' },
    { suffix: 'colours', type: 'displace-colours', input: 'shapes' },
    { suffix: 'bg', type: 'plain-background', input: 'art' },
]

/**
 * Twist: stack → `hidden` (hidden-lines) → `pens` (spread-pens) → `colours` (twist-colours) → `bg` (background).
 */
export const twistChain: readonly SplitStep[] = [
    { suffix: '', type: 'twist-stack', input: '' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'spread-pens', input: 'shapes' },
    { suffix: 'colours', type: 'twist-colours', input: 'shapes' },
    { suffix: 'bg', type: 'background', input: 'art' },
]

/**
 * Orb: slices → `hidden` (hidden-lines) → `pens` (spread-pens) → `colours` (orb-colours) → `bg` (background).
 */
export const orbChain: readonly SplitStep[] = [
    { suffix: '', type: 'orb-slices', input: '' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'spread-pens', input: 'shapes' },
    { suffix: 'colours', type: 'orb-colours', input: 'shapes' },
    { suffix: 'bg', type: 'background', input: 'art' },
]

/**
 * Knot: tube → `hidden` (hidden-lines) → `pens` (knot-pens) → `join` (join-edges) → `colours` (knot-colours), which
 * draws the background itself: its fog fades to the first background colour.
 */
export const knotChain: readonly SplitStep[] = [
    { suffix: '', type: 'knot-tube', input: '' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'knot-pens', input: 'shapes' },
    { suffix: 'join', type: 'join-edges', input: 'shapes' },
    { suffix: 'colours', type: 'knot-colours', input: 'shapes' },
]

/**
 * Fabric: sheet → `hidden` (hidden-lines) → `pens` (fabric-pens) → `join` (join-edges) → `colours` (fabric-colours) →
 * `bg` (background).
 */
export const fabricChain: readonly SplitStep[] = [
    { suffix: '', type: 'fabric-sheet', input: '' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'fabric-pens', input: 'shapes' },
    { suffix: 'join', type: 'join-edges', input: 'shapes' },
    { suffix: 'colours', type: 'fabric-colours', input: 'shapes' },
    { suffix: 'bg', type: 'background', input: 'art' },
]

/**
 * Grid: warped grid → `hidden` (hidden-lines) → `pens` (fabric-pens) → `join` (join-edges) → `colours` (grid-colours),
 * which draws the background itself: a gradient of two plain stops.
 * `warped-grid` is an old type: `subGraphs` replaces it in turn.
 */
export const gridChain: readonly SplitStep[] = [
    { suffix: '', type: 'warped-grid', input: '' },
    { suffix: 'hidden', type: 'hidden-lines', input: 'shapes' },
    { suffix: 'pens', type: 'fabric-pens', input: 'shapes' },
    { suffix: 'join', type: 'join-edges', input: 'shapes' },
    { suffix: 'colours', type: 'grid-colours', input: 'shapes' },
]

/**
 * Ribbon: ribbon bands (with their hidden lines removed and joined) → `pens` (spread-pens) → `colours`
 * (ribbon-colours), which draws the background itself: one plain colour.
 */
export const ribbonChain: readonly SplitStep[] = [
    { suffix: '', type: 'ribbon-bands', input: '' },
    { suffix: 'pens', type: 'spread-pens', input: 'shapes' },
    { suffix: 'colours', type: 'ribbon-colours', input: 'shapes' },
]

/**
 * Text: heading, shadow, body and decoration → `hatch` (hatch) → `pens` (text-pens) → `colours` (text-colours), which
 * draws the background itself: one plain colour.
 */
export const textChain: readonly SplitStep[] = [
    { suffix: '', type: 'text-blocks', input: '' },
    { suffix: 'hatch', type: 'hatch', input: 'shapes' },
    { suffix: 'pens', type: 'text-pens', input: 'shapes' },
    { suffix: 'colours', type: 'text-colours', input: 'shapes' },
]

/** City: the map → `pens` (city-pens) → `colours` (city-colours) → `bg` (plain-background). */
export const cityChain: readonly SplitStep[] = [
    { suffix: '', type: 'city-map', input: '' },
    { suffix: 'pens', type: 'city-pens', input: 'shapes' },
    { suffix: 'colours', type: 'city-colours', input: 'shapes' },
    { suffix: 'bg', type: 'plain-background', input: 'art' },
]

/** Old core node type → its chain, in wire order. A `Map`, so a stored type such as `__proto__` finds nothing. */
export const coreSplits = new Map<string, readonly SplitStep[]>([
    ['swirly', ringsChain('swirly-rings')],
    ['squaddle', ringsChain('squaddle-shapes')],
    ['wordy', ringsChain('wordy-copies')],
    ['waves', wavesChain],
    ['displace', displaceChain],
    ['twist', twistChain],
    ['orb', orbChain],
    ['knot', knotChain],
    ['fabric', fabricChain],
    ['grid', gridChain],
    ['river', ribbonChain],
    ['text', textChain],
    ['city', cityChain],
])

/** What replaces a node of an old type: a small graph in a group of its own. */
export interface SubGraph {
    /** The name of the group. */
    name: string
    /** `x`, `y`: from the old node. The node with `suffix: ''` keeps the old id and is the output. */
    nodes: readonly { suffix: string; type: string; x: number; y: number }[]
    /** Between these nodes, by suffix. */
    wires: readonly { from: string; to: string; input: string }[]
    /** Param key of the old node → its new place. */
    keys: Readonly<Record<string, { suffix: string; key: string }>>
}

/** The room between two nodes of a chain. */
const STEP_X = 220

/** Old node type → the graph that replaces it. A `Map`, as `coreSplits`. */
export const subGraphs = new Map<string, SubGraph>([
    [
        'warped-grid',
        {
            name: 'Warped Grid',
            nodes: [
                { suffix: 'noise', type: 'noise', x: 0, y: 0 },
                { suffix: 'octaves', type: 'octaves', x: STEP_X, y: 0 },
                { suffix: 'freq', type: 'frequency', x: 2 * STEP_X, y: 0 },
                { suffix: 'points', type: 'grid-points', x: 2 * STEP_X, y: 140 },
                { suffix: 'displace', type: 'displace-points', x: 3 * STEP_X, y: 0 },
                { suffix: 'scale', type: 'scale-points', x: 4 * STEP_X, y: 0 },
                { suffix: '', type: 'grid-lines', x: 5 * STEP_X, y: 0 },
            ],
            wires: [
                { from: 'noise', to: 'octaves', input: 'field' },
                { from: 'octaves', to: 'freq', input: 'field' },
                { from: 'freq', to: 'displace', input: 'x' },
                { from: 'points', to: 'displace', input: 'points' },
                { from: 'displace', to: 'scale', input: 'points' },
                { from: 'scale', to: '', input: 'points' },
            ],
            // in the order of the old node
            keys: {
                noiseFreq: { suffix: 'freq', key: 'frequency' },
                time: { suffix: 'noise', key: 'time' },
                octaves: { suffix: 'octaves', key: 'octaves' },
                lacunarity: { suffix: 'octaves', key: 'lacunarity' },
                gain: { suffix: 'octaves', key: 'gain' },
                seed: { suffix: 'noise', key: 'seed' },
                xShapes: { suffix: 'points', key: 'columns' },
                yShapes: { suffix: 'points', key: 'rows' },
                xAmp: { suffix: 'displace', key: 'xAmount' },
                yAmp: { suffix: 'displace', key: 'yAmount' },
                xOffset: { suffix: 'points', key: 'xOffset' },
                yOffset: { suffix: 'points', key: 'yOffset' },
                scale: { suffix: 'scale', key: 'scale' },
                fill: { suffix: '', key: 'fill' },
                xStrokeWidth: { suffix: '', key: 'xStrokeWidth' },
                yStrokeWidth: { suffix: '', key: 'yStrokeWidth' },
            },
        },
    ],
])

/** The id of a node that replaces the node `id`. */
export const partId = (id: string, suffix: string) => (suffix === '' ? id : `${id}-${suffix}`)

/** The param keys of a node type, also of an old type that a sub graph replaces. */
export const paramKeys = (type: string, types: NodeLookup = getNodeType) =>
    Object.keys(types(type)?.params ?? subGraphs.get(type)?.keys ?? {})

type Rec = Record<string, unknown>
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
/** An own property, never an inherited one. */
export const own = (o: Rec, key: string): unknown => (Object.hasOwn(o, key) ? o[key] : undefined)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

interface Split {
    node: Rec
    /** Where the old node is; not finite: 0, as `sanitizeGraph` puts it. */
    x: number
    steps: readonly SplitStep[]
    ids: string[]
    /** Param key → the id of the first chain node that has it. */
    owner: Map<string, string>
}

/**
 * An untrusted stored graph with each split core node replaced by its chain; other input is returned as it is. A graph
 * with no node of a split type is returned as the same object. The result is untrusted too: `sanitizeGraph` checks it.
 */
export function expandSplits(
    raw: unknown,
    splits: Map<string, readonly SplitStep[]> = coreSplits,
    types: NodeLookup = getNodeType
): unknown {
    if (!isRecord(raw)) return raw
    const nodes = own(raw, 'nodes')
    // More nodes: `sanitizeGraph` refuses the graph as it is. It also refuses a stored graph whose expansion goes over
    // `MAX_NODES` (for example 40 old cores and a plot: 201 nodes).
    if (!Array.isArray(nodes) || nodes.length > MAX_NODES) return raw

    const found = new Map<string, Split>()
    for (const node of nodes) {
        if (!isRecord(node)) continue
        const id = own(node, 'id')
        const type = own(node, 'type')
        const steps = typeof type === 'string' ? splits.get(type) : undefined
        if (typeof id !== 'string' || !steps || found.has(id)) continue
        const ids = steps.map((step) => partId(id, step.suffix))
        const owner = new Map<string, string>()
        steps.forEach((step, i) => {
            for (const key of paramKeys(step.type, types)) if (!owner.has(key)) owner.set(key, ids[i])
        })
        const x = own(node, 'x')
        found.set(id, { node, x: finite(x) ? x : 0, steps, ids, owner })
    }
    if (found.size === 0) return raw

    /** How far a node at `x` moves right: the room of the chains of the split nodes left of it. */
    const shift = (x: number) => {
        let by = 0
        for (const s of found.values()) if (x > s.x) by += STEP_X * (s.steps.length - 1)
        return by
    }
    const out: unknown[] = []
    for (const node of nodes) {
        const id = isRecord(node) ? own(node, 'id') : undefined
        const split = typeof id === 'string' ? found.get(id) : undefined
        if (!isRecord(node) || split?.node !== node) {
            const x = isRecord(node) ? own(node, 'x') : undefined
            out.push(isRecord(node) && finite(x) && shift(x) > 0 ? { ...node, x: x + shift(x) } : node)
            continue
        }
        const stored = own(node, 'params')
        const old = isRecord(stored) ? stored : {}
        const x = split.x + shift(split.x)
        split.steps.forEach((step, i) => {
            // a stored value goes to the first chain node with the key, as its pin does
            const params: Rec = {}
            for (const key of paramKeys(step.type, types)) {
                if (Object.hasOwn(old, key) && split.owner.get(key) === split.ids[i]) params[key] = old[key]
            }
            const next: Rec = { id: split.ids[i], type: step.type, x: x + STEP_X * i, y: own(node, 'y'), params }
            if (i === 0 && Object.hasOwn(node, 'label')) next.label = node.label
            out.push(next)
        })
    }

    // The chain wires come first: `sanitizeGraph` reads only the first `MAX_WIRES` wires.
    const wires: unknown[] = []
    for (const s of found.values()) {
        s.steps.forEach((step, i) => {
            if (i > 0) wires.push({ from: s.ids[i - 1], to: s.ids[i], input: step.input })
        })
    }
    const storedWires = own(raw, 'wires')
    for (const w of Array.isArray(storedWires) ? storedWires.slice(0, MAX_WIRES) : []) {
        const from = isRecord(w) ? own(w, 'from') : undefined
        const split = typeof from === 'string' ? found.get(from) : undefined
        wires.push(isRecord(w) && split ? { ...w, from: split.ids[split.ids.length - 1] } : w)
    }

    const storedExposed = own(raw, 'exposed')
    const exposed = (Array.isArray(storedExposed) ? storedExposed.slice(0, MAX_EXPOSED) : []).map((e: unknown) => {
        if (typeof e !== 'string') return e
        const dot = e.indexOf('.')
        const key = e.slice(dot + 1)
        const owner = dot > 0 ? found.get(e.slice(0, dot))?.owner.get(key) : undefined
        return owner === undefined ? e : `${owner}.${key}`
    })
    return { ...raw, nodes: out, wires, exposed }
}

interface Replaced {
    node: Rec
    sub: SubGraph
    group: string
    name: string
    /** The group that the old node is in. */
    level: unknown
    x: number
    y: number
}

/**
 * An untrusted stored graph with each node of an old type (`subGraphs`) replaced by its sub graph in a group at the
 * place of the node; the rest follows the rules of `expandSplits`. The nodes and groups right of it on its level move,
 * so that there is room when the group is dissolved. null when the id of a new group is taken: the graph is invalid, as
 * with the id of a new node.
 */
export function expandSubGraphs(raw: unknown): unknown {
    if (!isRecord(raw)) return raw
    const nodes = own(raw, 'nodes')
    if (!Array.isArray(nodes) || nodes.length > MAX_NODES) return raw
    const storedGroups = own(raw, 'groups')
    const groups: unknown[] = Array.isArray(storedGroups) ? storedGroups.slice(0, MAX_GROUPS) : []

    const found = new Map<string, Replaced>()
    const names = new Set(groups.map((g) => (isRecord(g) ? own(g, 'name') : undefined)))
    for (const node of nodes) {
        if (!isRecord(node)) continue
        const id = own(node, 'id')
        const type = own(node, 'type')
        const sub = typeof type === 'string' ? subGraphs.get(type) : undefined
        if (typeof id !== 'string' || !sub || found.has(id)) continue
        const label = own(node, 'label')
        let name = typeof label === 'string' ? label : sub.name
        // numbered as the nodes of one type are, or the panel shows two groups as one
        if (typeof label !== 'string') for (let n = 2; names.has(name); n++) name = `${sub.name} ${n}`
        names.add(name)
        const [x, y] = [own(node, 'x'), own(node, 'y')]
        const level = own(node, 'group')
        found.set(id, { node, sub, group: `${id}-group`, name, level, x: finite(x) ? x : 0, y: finite(y) ? y : 0 })
    }
    if (found.size === 0) return raw

    const taken = new Set([...nodes, ...groups].map((item) => (isRecord(item) ? own(item, 'id') : undefined)))
    for (const r of found.values()) {
        if (taken.has(r.group)) return null
        taken.add(r.group)
    }

    /** How far an item at `x` of a level moves right: the room of the sub graphs left of it. */
    const shift = (x: number, level: unknown) => {
        let by = 0
        for (const r of found.values()) {
            if (r.level === level && x > r.x) by += Math.max(...r.sub.nodes.map((n) => n.x))
        }
        return by
    }
    const moved = (item: unknown, levelKey: 'group' | 'parent') => {
        const x = isRecord(item) ? own(item, 'x') : undefined
        if (!isRecord(item) || !finite(x)) return item
        const by = shift(x, own(item, levelKey))
        return by > 0 ? { ...item, x: x + by } : item
    }

    const out: unknown[] = []
    const newGroups: Rec[] = []
    const wires: unknown[] = []
    for (const node of nodes) {
        const id = isRecord(node) ? own(node, 'id') : undefined
        const r = typeof id === 'string' ? found.get(id) : undefined
        if (typeof id !== 'string' || !r || r.node !== node) {
            out.push(moved(node, 'group'))
            continue
        }
        const stored = own(r.node, 'params')
        const old = isRecord(stored) ? stored : {}
        const x = r.x + shift(r.x, r.level)
        for (const n of r.sub.nodes) {
            const params: Rec = {}
            for (const [key, to] of Object.entries(r.sub.keys)) {
                if (to.suffix === n.suffix && Object.hasOwn(old, key)) params[to.key] = old[key]
            }
            out.push({ id: partId(id, n.suffix), type: n.type, x: x + n.x, y: r.y + n.y, group: r.group, params })
        }
        const group: Rec = { id: r.group, name: r.name, x, y: r.y, inputs: [], outputs: [id] }
        if (r.level !== undefined) group.parent = r.level
        newGroups.push(group)
        for (const w of r.sub.wires) wires.push({ from: partId(id, w.from), to: partId(id, w.to), input: w.input })
    }

    // The new wires come first, as in `expandSplits`. The output keeps the old id, so the stored wires stay.
    const storedWires = own(raw, 'wires')
    if (Array.isArray(storedWires)) wires.push(...storedWires.slice(0, MAX_WIRES))

    const storedExposed = own(raw, 'exposed')
    const exposed = (Array.isArray(storedExposed) ? storedExposed.slice(0, MAX_EXPOSED) : []).map((e: unknown) => {
        if (typeof e !== 'string') return e
        const dot = e.indexOf('.')
        const id = e.slice(0, dot)
        const key = e.slice(dot + 1)
        const keys = dot > 0 ? found.get(id)?.sub.keys : undefined
        return keys && Object.hasOwn(keys, key) ? `${partId(id, keys[key].suffix)}.${keys[key].key}` : e
    })
    return { ...raw, nodes: out, wires, exposed, groups: [...groups.map((g) => moved(g, 'parent')), ...newGroups] }
}

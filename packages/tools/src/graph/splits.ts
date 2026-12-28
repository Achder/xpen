import { MAX_EXPOSED, MAX_NODES, MAX_WIRES } from './limits'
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

/** The room between two nodes of a chain. */
const STEP_X = 220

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
        const ids = steps.map((step, i) => (i === 0 ? id : `${id}-${step.suffix}`))
        const owner = new Map<string, string>()
        steps.forEach((step, i) => {
            for (const key of Object.keys(types(step.type)?.params ?? {})) if (!owner.has(key)) owner.set(key, ids[i])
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
            for (const key of Object.keys(types(step.type)?.params ?? {})) {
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

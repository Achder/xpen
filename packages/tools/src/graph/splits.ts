import type { ParamSchema } from '../define'
import { displaceSheet } from '../displace/displace'
import { fabricSheet } from '../fabric/fabric'
import { gridSheet } from '../grid/grid'
import { orbSheet } from '../orb/orb'
import { sanitizeParams } from '../params'
import { ribbonSheet } from '../ribbon/ribbon'
import { wavesSheet } from '../waves/waves'
import { MAX_EXPOSED, MAX_GROUPS, MAX_NODES, MAX_SOCKETS, MAX_WIRES } from './limits'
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
 * `wave-rows` is an old type: `subGraphs` replaces it in turn.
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
 * `displaced-rows` is an old type: `subGraphs` replaces it in turn.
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
 * `orb-slices` is an old type: `subGraphs` replaces it in turn.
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
 * `fabric-sheet` is an old type: `subGraphs` replaces it in turn.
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
 * `ribbon-bands` is an old type: `subGraphs` replaces it in turn.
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
    /** Has each param of the old node: its range and its default. */
    sheet: ParamSchema
    /**
     * `x`, `y`: from the old node. The node with `suffix: ''` keeps the old id and is the output. In the order in which
     * the panel shows their sections.
     */
    nodes: readonly { suffix: string; type: string; x: number; y: number }[]
    /** Between these nodes, by suffix, from the sources down: `panelSchema` follows them in reverse. */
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
            sheet: gridSheet,
            nodes: [
                // Two rows, so that the open group fits the low editor at a readable zoom. Octaves is in the lower one:
                // a wire from Noise to Frequency goes free above it. Frequency is above Grid Points, and Displace Points
                // right of both: the wire between the rows goes forward and through no node.
                { suffix: 'noise', type: 'noise', x: 0, y: 0 },
                { suffix: 'octaves', type: 'octaves', x: 140, y: 80 },
                { suffix: 'freq', type: 'frequency', x: 340, y: 0 },
                { suffix: 'points', type: 'grid-points', x: 340, y: 80 },
                { suffix: 'displace', type: 'displace-points', x: 560, y: 80 },
                { suffix: 'scale', type: 'scale-points', x: 760, y: 80 },
                { suffix: '', type: 'grid-lines', x: 960, y: 80 },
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
    [
        'wave-rows',
        {
            name: 'Wave Rows',
            sheet: wavesSheet,
            nodes: [
                { suffix: '', type: 'wave-lines', x: 180, y: 0 },
                { suffix: 'noise', type: 'row-noise', x: 0, y: 0 },
            ],
            wires: [{ from: 'noise', to: '', input: 'pattern' }],
            // in the order of the old node
            keys: {
                rows: { suffix: '', key: 'rows' },
                detail: { suffix: '', key: 'detail' },
                marginX: { suffix: '', key: 'marginX' },
                marginY: { suffix: '', key: 'marginY' },
                fill: { suffix: '', key: 'fill' },
                shape: { suffix: '', key: 'shape' },
                amplitude: { suffix: '', key: 'amplitude' },
                frequency: { suffix: '', key: 'frequency' },
                phase: { suffix: '', key: 'phase' },
                harmonicAmp: { suffix: '', key: 'harmonicAmp' },
                harmonicRatio: { suffix: '', key: 'harmonicRatio' },
                harmonicPhaseStep: { suffix: '', key: 'harmonicPhaseStep' },
                phaseStep: { suffix: '', key: 'phaseStep' },
                freqMorph: { suffix: '', key: 'freqMorph' },
                ampMorph: { suffix: '', key: 'ampMorph' },
                swell: { suffix: '', key: 'swell' },
                tilt: { suffix: '', key: 'tilt' },
                fan: { suffix: '', key: 'fan' },
                noiseAmp: { suffix: '', key: 'noiseAmp' },
                noiseScale: { suffix: 'noise', key: 'noiseScale' },
                noiseMorph: { suffix: 'noise', key: 'noiseMorph' },
                seed: { suffix: 'noise', key: 'seed' },
                taper: { suffix: '', key: 'taper' },
                focus: { suffix: '', key: 'focus' },
                focusCenter: { suffix: '', key: 'focusCenter' },
            },
        },
    ],
    [
        'displaced-rows',
        {
            name: 'Displaced Rows',
            sheet: displaceSheet,
            nodes: [
                { suffix: '', type: 'lifted-rows', x: 500, y: 0 },
                { suffix: 'hills', type: 'hills', x: 0, y: 0 },
                // in a lower row: a wire from Hills to Frequency goes free above it
                { suffix: 'warp', type: 'warp', x: 140, y: 80 },
                { suffix: 'freq', type: 'frequency', x: 280, y: 0 },
            ],
            wires: [
                { from: 'hills', to: 'warp', input: 'field' },
                { from: 'warp', to: 'freq', input: 'field' },
                { from: 'freq', to: '', input: 'pattern' },
            ],
            // in the order of the old node
            keys: {
                rows: { suffix: '', key: 'rows' },
                detail: { suffix: '', key: 'detail' },
                marginX: { suffix: '', key: 'marginX' },
                marginY: { suffix: '', key: 'marginY' },
                amplitude: { suffix: '', key: 'amplitude' },
                fill: { suffix: '', key: 'fill' },
                flat: { suffix: '', key: 'flat' },
                style: { suffix: 'hills', key: 'style' },
                scale: { suffix: 'freq', key: 'frequency' },
                octaves: { suffix: 'hills', key: 'octaves' },
                warp: { suffix: 'warp', key: 'warp' },
                seed: { suffix: 'hills', key: 'seed' },
                coverage: { suffix: '', key: 'coverage' },
                areaScale: { suffix: '', key: 'areaScale' },
                softness: { suffix: '', key: 'softness' },
            },
        },
    ],
    [
        'fabric-sheet',
        {
            name: 'Fabric Sheet',
            sheet: fabricSheet,
            nodes: [
                { suffix: '', type: 'cloth', x: 540, y: 0 },
                { suffix: 'folds', type: 'folds', x: 0, y: 0 },
                // in a lower row: a wire from Folds to Bend goes free above it
                { suffix: 'ripples', type: 'ripples', x: 140, y: 80 },
                { suffix: 'bend', type: 'bend', x: 340, y: 0 },
            ],
            wires: [
                { from: 'folds', to: 'ripples', input: 'field' },
                { from: 'ripples', to: 'bend', input: 'field' },
                { from: 'bend', to: '', input: 'pattern' },
            ],
            // in the order of the old node
            keys: {
                fill: { suffix: '', key: 'fill' },
                folds: { suffix: 'folds', key: 'folds' },
                foldScale: { suffix: 'folds', key: 'foldScale' },
                foldDepth: { suffix: '', key: 'foldDepth' },
                sharpness: { suffix: 'folds', key: 'sharpness' },
                flowAngle: { suffix: 'folds', key: 'flowAngle' },
                slide: { suffix: 'folds', key: 'slide' },
                warp: { suffix: 'bend', key: 'warp' },
                warpScale: { suffix: 'bend', key: 'warpScale' },
                noise: { suffix: 'ripples', key: 'noise' },
                seed: { suffix: 'folds', key: 'seed' },
                rows: { suffix: '', key: 'rows' },
                detail: { suffix: '', key: 'detail' },
                lines: { suffix: '', key: 'lines' },
                tilt: { suffix: '', key: 'tilt' },
                lightYaw: { suffix: '', key: 'lightYaw' },
                lightPitch: { suffix: '', key: 'lightPitch' },
                sheen: { suffix: '', key: 'sheen' },
                gloss: { suffix: '', key: 'gloss' },
            },
        },
    ],
    [
        'orb-slices',
        {
            name: 'Orb Slices',
            sheet: orbSheet,
            nodes: [
                { suffix: '', type: 'ball-slices', x: 360, y: 0 },
                { suffix: 'bumps', type: 'bumps', x: 0, y: 0 },
                { suffix: 'freq', type: 'frequency', x: 180, y: 0 },
            ],
            wires: [
                { from: 'bumps', to: 'freq', input: 'field' },
                { from: 'freq', to: '', input: 'pattern' },
            ],
            // in the order of the old node
            keys: {
                slices: { suffix: '', key: 'slices' },
                tilt: { suffix: '', key: 'tilt' },
                fill: { suffix: '', key: 'fill' },
                rotation: { suffix: '', key: 'rotation' },
                scale: { suffix: '', key: 'scale' },
                dents: { suffix: '', key: 'dents' },
                grain: { suffix: 'freq', key: 'frequency' },
                seed: { suffix: 'bumps', key: 'seed' },
                stretch: { suffix: '', key: 'stretch' },
                flatten: { suffix: '', key: 'flatten' },
                taper: { suffix: '', key: 'taper' },
                bend: { suffix: '', key: 'bend' },
                twist: { suffix: '', key: 'twist' },
                lobeDepth: { suffix: '', key: 'lobeDepth' },
                lobes: { suffix: '', key: 'lobes' },
            },
        },
    ],
    [
        'ribbon-bands',
        {
            name: 'Ribbon Bands',
            sheet: ribbonSheet,
            nodes: [
                { suffix: '', type: 'ribbon-lines', x: 200, y: 0 },
                { suffix: 'drift', type: 'drift', x: 0, y: 0 },
            ],
            wires: [{ from: 'drift', to: '', input: 'swirl' }],
            // in the order of the old node
            keys: {
                width: { suffix: '', key: 'width' },
                ribbons: { suffix: '', key: 'ribbons' },
                seed: { suffix: 'drift', key: 'seed' },
                size: { suffix: '', key: 'size' },
                curl: { suffix: '', key: 'curl' },
                lean: { suffix: '', key: 'lean' },
                variation: { suffix: '', key: 'variation' },
                sides: { suffix: '', key: 'sides' },
                generations: { suffix: '', key: 'generations' },
                step: { suffix: '', key: 'step' },
                front: { suffix: '', key: 'front' },
                grow: { suffix: '', key: 'grow' },
                shift: { suffix: '', key: 'shift' },
                shiftAngle: { suffix: '', key: 'shiftAngle' },
                shiftEase: { suffix: '', key: 'shiftEase' },
                wobble: { suffix: '', key: 'wobble' },
                wobbleBends: { suffix: '', key: 'wobbleBends' },
            },
        },
    ],
])

/** The id of a node that replaces the node `id`. */
export const partId = (id: string, suffix: string) => (suffix === '' ? id : `${id}-${suffix}`)

/** The id of the group that replaces the node `id`. */
export const subGroupId = (id: string) => `${id}-group`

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
 * place of the node; the rest follows the rules of `expandSplits`, but no other node moves: the group is as wide as the
 * node was. The values are checked with the sheet of the old node first. Number wires and shown sockets go with their
 * param. null when the id of a new group is taken: the graph is invalid, as with the id of a new node.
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
        const stored = own(node, 'label')
        // an empty label is no label
        const label = typeof stored === 'string' && stored !== '' ? stored : undefined
        let name = label ?? sub.name
        // numbered as the nodes of one type are, or the panel shows two groups as one
        if (label === undefined) for (let n = 2; names.has(name); n++) name = `${sub.name} ${n}`
        names.add(name)
        const [x, y] = [own(node, 'x'), own(node, 'y')]
        const level = own(node, 'group')
        found.set(id, { node, sub, group: subGroupId(id), name, level, x: finite(x) ? x : 0, y: finite(y) ? y : 0 })
    }
    if (found.size === 0) return raw

    const taken = new Set([...nodes, ...groups].map((item) => (isRecord(item) ? own(item, 'id') : undefined)))
    for (const r of found.values()) {
        if (taken.has(r.group)) return null
        taken.add(r.group)
    }

    /** The new place of a param of a replaced node; undefined for anything else. */
    const moved = (id: unknown, key: unknown): { node: string; input: string } | undefined => {
        const keys = typeof id === 'string' ? found.get(id)?.sub.keys : undefined
        if (typeof id !== 'string' || typeof key !== 'string' || !keys || !Object.hasOwn(keys, key)) return undefined
        return { node: partId(id, keys[key].suffix), input: keys[key].key }
    }

    const out: unknown[] = []
    const newGroups: Rec[] = []
    const wires: unknown[] = []
    for (const node of nodes) {
        const id = isRecord(node) ? own(node, 'id') : undefined
        const r = typeof id === 'string' ? found.get(id) : undefined
        if (typeof id !== 'string' || !r || r.node !== node) {
            out.push(node)
            continue
        }
        const stored = own(r.node, 'params')
        // the new nodes can have another range and default than the old one
        const old = sanitizeParams(r.sub.sheet, stored)
        const storedSockets = own(r.node, 'sockets')
        const sockets = (Array.isArray(storedSockets) ? storedSockets.slice(0, MAX_SOCKETS) : []).flatMap(
            (key: unknown) => moved(id, key) ?? []
        )
        for (const n of r.sub.nodes) {
            const params: Rec = {}
            for (const [key, to] of Object.entries(r.sub.keys)) {
                if (to.suffix === n.suffix) params[to.key] = old[key]
            }
            const newId = partId(id, n.suffix)
            const next: Rec = { id: newId, type: n.type, x: r.x + n.x, y: r.y + n.y, group: r.group, params }
            const shown = sockets.filter((s) => s.node === newId).map((s) => s.input)
            if (shown.length > 0) next.sockets = shown
            out.push(next)
        }
        const group: Rec = { id: r.group, name: r.name, x: r.x, y: r.y, inputs: sockets, outputs: [id] }
        if (r.level !== undefined) group.parent = r.level
        newGroups.push(group)
        for (const w of r.sub.wires) wires.push({ from: partId(id, w.from), to: partId(id, w.to), input: w.input })
    }

    // The new wires come first, as in `expandSplits`. The output keeps the old id, so a stored wire from it stays.
    const storedWires = own(raw, 'wires')
    for (const w of Array.isArray(storedWires) ? storedWires.slice(0, MAX_WIRES) : []) {
        const to = isRecord(w) ? moved(own(w, 'to'), own(w, 'input')) : undefined
        wires.push(isRecord(w) && to ? { ...w, to: to.node, input: to.input } : w)
    }

    const borders = groups.map((g) => {
        const inputs = isRecord(g) ? own(g, 'inputs') : undefined
        if (!isRecord(g) || !Array.isArray(inputs)) return g
        const next = inputs
            .slice(0, MAX_WIRES)
            .map((s: unknown) => (isRecord(s) ? (moved(own(s, 'node'), own(s, 'input')) ?? s) : s))
        return { ...g, inputs: next }
    })

    const storedExposed = own(raw, 'exposed')
    const exposed = (Array.isArray(storedExposed) ? storedExposed.slice(0, MAX_EXPOSED) : []).map((e: unknown) => {
        if (typeof e !== 'string') return e
        const dot = e.indexOf('.')
        const to = dot > 0 ? moved(e.slice(0, dot), e.slice(dot + 1)) : undefined
        return to ? `${to.node}.${to.input}` : e
    })
    return { ...raw, nodes: out, wires, exposed, groups: [...borders, ...newGroups] }
}

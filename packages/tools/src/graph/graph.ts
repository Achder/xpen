import type { ParamSchema, ParamSpec, ParamValue } from '../define'
import { sanitizeParams } from '../params'
import { MAX_EXPOSED, MAX_GROUP_DEPTH, MAX_GROUPS, MAX_NODES, MAX_SOCKETS, MAX_WIRES } from './limits'
import { getNodeType } from './nodes'
import { coreSplits, expandSplits, expandSubGraphs, own } from './splits'
import type {
    AnyNodeType,
    Graph,
    GraphGroup,
    GraphNode,
    GraphStructure,
    NodeInput,
    NodeLookup,
    SocketType,
    Wire,
} from './types'

export { MAX_NODES }
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/
/** Characters of a node label and of a group name. */
export const MAX_NAME = 40

/** The name of a node or a group in the UI. */
export function nodeName(graph: Graph, id: string, types: NodeLookup = getNodeType): string {
    const node = graph.nodes.find((n) => n.id === id)
    if (!node) return graph.groups?.find((g) => g.id === id)?.name ?? id
    if (node.label !== undefined) return node.label
    const name = types(node.type)?.name ?? node.type
    const same = graph.nodes.filter((n) => n.type === node.type)
    return same[0] === node ? name : `${name} ${same.indexOf(node) + 1}`
}

export function structureOf(graph: Graph): GraphStructure {
    return {
        nodes: graph.nodes.map(({ id, type }) => ({ id, type })),
        wires: graph.wires.map(({ from, to, input }) => ({ from, to, input })),
    }
}

/** The same for graphs of one structure: nodes in order, wires sorted. */
export function structureKey(s: GraphStructure): string {
    const wires = s.wires.map((w) => JSON.stringify([w.from, w.to, w.input])).sort()
    return `[${JSON.stringify(s.nodes.map((n) => [n.id, n.type]))},[${wires.join(',')}]]`
}

/**
 * `structureKey` without the node order: the same for a graph and the template that it still is. Only for this question:
 * the flat keys and the panel of a graph that is no built-in tool follow its node order.
 */
export function unorderedStructureKey({ nodes, wires }: GraphStructure): string {
    return structureKey({ nodes: [...nodes].sort((a, b) => (a.id < b.id ? -1 : 1)), wires })
}

/** The type of a socket of a node type: a declared input, or a number for a `number` or `seed` param. */
export function socketType(type: AnyNodeType, key: string): SocketType | undefined {
    const input = type.inputs.find((i) => i.key === key)
    if (input) return input.type
    const kind = Object.hasOwn(type.params, key) ? type.params[key].kind : undefined
    return kind === 'number' || kind === 'seed' ? 'number' : undefined
}

/**
 * Node id → the input sockets that it shows: its declared inputs, then the params with a number socket that is in
 * `sockets` or has a wire, in param order.
 */
export function shownInputs(graph: Pick<Graph, 'nodes' | 'wires'>, types: NodeLookup): Map<string, NodeInput[]> {
    const wired = new Set(graph.wires.map((w) => `${w.to}.${w.input}`))
    return new Map(
        graph.nodes.map((node) => {
            const type = types(node.type)
            if (!type) return [node.id, []]
            const params = Object.keys(type.params)
                .filter((key) => node.sockets?.includes(key) || wired.has(`${node.id}.${key}`))
                .filter((key) => socketType(type, key) === 'number')
                .map((key): NodeInput => ({ key, label: type.params[key].label, type: 'number' }))
            return [node.id, [...type.inputs, ...params]]
        })
    )
}

/** The first problem of a graph structure as a message, or null. */
export function checkStructure(s: GraphStructure, types: NodeLookup): string | null {
    if (s.nodes.length > MAX_NODES) return `More than ${MAX_NODES} nodes`
    const typeOf = new Map<string, string>()
    for (const { id, type } of s.nodes) {
        if (!ID.test(id)) return `Invalid node id: ${id}`
        if (typeOf.has(id)) return `Duplicate node id: ${id}`
        if (!types(type)) return `Unknown node type: ${type}`
        typeOf.set(id, type)
    }
    if (s.nodes.filter((n) => types(n.type)!.output === null).length !== 1)
        return 'A graph needs exactly one output node'
    const fed = new Set<string>()
    for (const { from, to, input } of s.wires) {
        const source = typeOf.has(from) ? types(typeOf.get(from)!)! : undefined
        const target = typeOf.has(to) ? types(typeOf.get(to)!)! : undefined
        if (!source || !target) return `Wire with an unknown node: ${from} -> ${to}`
        const socket = socketType(target, input)
        if (!socket) return `Unknown input ${input} on ${to}`
        if (source.output === null || source.output !== socket) return `Wire from ${from} does not fit ${to}.${input}`
        if (fed.has(`${to}.${input}`)) return `Two wires into ${to}.${input}`
        fed.add(`${to}.${input}`)
    }
    // Kahn: nodes left over after removing the ones without open inputs are on or behind a cycle.
    const open = new Map(s.nodes.map((n) => [n.id, 0]))
    const next = new Map<string, string[]>(s.nodes.map((n) => [n.id, []]))
    for (const w of s.wires) {
        open.set(w.to, open.get(w.to)! + 1)
        next.get(w.from)!.push(w.to)
    }
    const ready = s.nodes.filter((n) => open.get(n.id) === 0).map((n) => n.id)
    let done = 0
    for (let id = ready.pop(); id !== undefined; id = ready.pop()) {
        done++
        for (const to of next.get(id)!) {
            open.set(to, open.get(to)! - 1)
            if (open.get(to) === 0) ready.push(to)
        }
    }
    return done === s.nodes.length ? null : 'The graph has a cycle'
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** `schema` with the defaults taken from `values` (a template node's values) where they have the key. */
function withDefaults(schema: ParamSchema, values: Record<string, ParamValue>): ParamSchema {
    const out: ParamSchema = {}
    for (const [key, spec] of Object.entries(schema)) {
        out[key] =
            'default' in spec && Object.hasOwn(values, key) ? ({ ...spec, default: values[key] } as ParamSpec) : spec
    }
    return out
}

/** The parents of `groups` with no unknown one, no cycle and no nesting over the limit, in linear time. */
function repairParents(groups: Map<string, GraphGroup>): void {
    /** Group id → how deep it is, from 1; 0 while its parents are followed. */
    const depth = new Map<string, number>()
    for (const start of groups.values()) {
        const path: GraphGroup[] = []
        let at: GraphGroup | undefined = start
        while (at && !depth.has(at.id)) {
            depth.set(at.id, 0)
            path.push(at)
            at = at.parent === undefined ? undefined : groups.get(at.parent)
            if (!at) delete path[path.length - 1].parent
        }
        // back on this path: each group of the cycle loses its parent
        if (at && depth.get(at.id) === 0) for (const g of path.slice(path.indexOf(at))) delete g.parent
        for (const g of path.reverse()) {
            const above = g.parent === undefined ? 0 : depth.get(g.parent)!
            if (above >= MAX_GROUP_DEPTH) delete g.parent
            depth.set(g.id, g.parent === undefined ? 1 : above + 1)
        }
    }
}

/**
 * The valid groups of an untrusted list; the nodes in `out` get their group from the stored nodes `rawNodes`. `wires`
 * and the sockets of `out` are valid already: they say which sockets show.
 */
function sanitizeGroups(
    raw: unknown,
    rawNodes: readonly Record<string, unknown>[],
    out: GraphNode[],
    wires: Wire[],
    types: NodeLookup
): GraphGroup[] {
    const nodeIds = new Set(out.map((n) => n.id))
    const groups = new Map<string, GraphGroup>()
    const borders = new Map<string, { inputs: unknown[]; outputs: unknown[] }>()
    const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, MAX_WIRES) : [])
    const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    for (const g of Array.isArray(raw) ? raw.slice(0, MAX_GROUPS) : []) {
        if (!isRecord(g)) continue
        const id = own(g, 'id')
        if (typeof id !== 'string' || !ID.test(id) || nodeIds.has(id) || groups.has(id)) continue
        const name = own(g, 'name')
        const group: GraphGroup = {
            id,
            name: (typeof name === 'string' && name.trim().slice(0, MAX_NAME).trimEnd()) || 'Group',
            x: finite(own(g, 'x')),
            y: finite(own(g, 'y')),
            inputs: [],
            outputs: [],
        }
        const parent = own(g, 'parent')
        if (typeof parent === 'string') group.parent = parent
        groups.set(id, group)
        borders.set(id, { inputs: listOf(own(g, 'inputs')), outputs: listOf(own(g, 'outputs')) })
    }
    repairParents(groups)

    const shown = shownInputs({ nodes: out, wires }, types)
    /** Node id → the keys of its shown inputs and the groups that it is in. */
    const inside = new Map<string, { inputs: Set<string>; groups: Set<string> }>()
    out.forEach((node, i) => {
        const stored = own(rawNodes[i], 'group')
        if (typeof stored !== 'string' || !groups.has(stored) || types(node.type)!.output === null) return
        node.group = stored
        const all = new Set<string>()
        for (let g = groups.get(stored); g; g = groups.get(g.parent ?? '')) all.add(g.id)
        inside.set(node.id, { inputs: new Set(shown.get(node.id)!.map((i) => i.key)), groups: all })
    })
    for (const [id, border] of borders) {
        const group = groups.get(id)!
        const seen = new Set<string>()
        for (const s of border.inputs) {
            const node = isRecord(s) ? own(s, 'node') : undefined
            const input = isRecord(s) ? own(s, 'input') : undefined
            if (typeof node !== 'string' || typeof input !== 'string' || seen.has(`${node}.${input}`)) continue
            const at = inside.get(node)
            if (!at?.groups.has(id) || !at.inputs.has(input)) continue
            seen.add(`${node}.${input}`)
            group.inputs.push({ node, input })
        }
        const outputs = border.outputs.filter((n): n is string => typeof n === 'string')
        group.outputs = [...new Set(outputs)].filter((n) => inside.get(n)?.groups.has(id))
    }
    return [...groups.values()]
}

/**
 * The wires of an untrusted list that `checkStructure` accepts together with the ones before. It gets one wire at a
 * time: with all of them, a list of 2,000 wires would take most of a second. So the two rules between wires (one wire
 * into a socket, no cycle) are checked here.
 */
function sanitizeWires(raw: unknown, nodes: GraphStructure['nodes'], types: NodeLookup): Wire[] {
    const wires: Wire[] = []
    const fed = new Set<string>()
    const next = new Map<string, string[]>(nodes.map((n) => [n.id, []]))
    const reaches = (from: string, to: string) => {
        // a set gives the nodes that are added during the loop too
        const seen = new Set([from])
        for (const id of seen) for (const n of next.get(id)!) seen.add(n)
        return seen.has(to)
    }
    for (const w of Array.isArray(raw) ? raw.slice(0, MAX_WIRES) : []) {
        if (!isRecord(w) || ![w.from, w.to, w.input].every((v) => typeof v === 'string')) continue
        const wire = { from: w.from as string, to: w.to as string, input: w.input as string }
        const socket = `${wire.to}.${wire.input}`
        if (fed.has(socket) || checkStructure({ nodes, wires: [wire] }, types) !== null) continue
        if (reaches(wire.to, wire.from)) continue
        fed.add(socket)
        next.get(wire.from)!.push(wire.to)
        wires.push(wire)
    }
    return wires
}

/**
 * Coerces an untrusted graph (from storage) to a valid one, or null when its nodes cannot be saved. A split core node
 * (an older build stored it) is replaced by its chain first, a node of an old type by its group.
 * With a `template`, a node whose id and type match a template node takes the template's value for a param that it
 * lacks or whose value is invalid, and a param that it lacks (a later build added it) is pinned when the template pins
 * it. Not for a node of an old type: the sheet of that type fills its params.
 */
export function sanitizeGraph(stored: unknown, types: NodeLookup = getNodeType, template?: Graph): Graph | null {
    // in this order: a chain can have a node of an old type
    const raw = expandSubGraphs(expandSplits(stored, coreSplits, types))
    if (!isRecord(raw) || !Array.isArray(raw.nodes) || raw.nodes.length > MAX_NODES || !raw.nodes.every(isRecord)) {
        return null
    }
    const nodes = raw.nodes
    if (!nodes.every((n) => typeof n.id === 'string' && typeof n.type === 'string')) return null
    const named = nodes.map((n) => ({ id: n.id as string, type: n.type as string }))
    if (checkStructure({ nodes: named, wires: [] }, types) !== null) return null

    const wires = sanitizeWires(raw.wires, named, types)

    /** The template node of each node: same id and type. */
    const bases = named.map((n) => template?.nodes.find((t) => t.id === n.id && t.type === n.type))
    const out: GraphNode[] = nodes.map((n, i) => {
        const schema = types(named[i].type)!.params
        const node: GraphNode = {
            id: named[i].id,
            type: named[i].type,
            x: typeof n.x === 'number' && Number.isFinite(n.x) ? n.x : 0,
            y: typeof n.y === 'number' && Number.isFinite(n.y) ? n.y : 0,
            params: sanitizeParams(bases[i] ? withDefaults(schema, bases[i].params) : schema, n.params),
        }
        if (typeof n.label === 'string') node.label = n.label.slice(0, MAX_NAME)
        const stored = own(n, 'sockets')
        const sockets = new Set<unknown>(Array.isArray(stored) ? stored.slice(0, MAX_SOCKETS) : [])
        // as after `connect`: the socket of a number wire stays when the wire goes
        for (const w of wires) if (w.to === node.id) sockets.add(w.input)
        const valid = [...sockets].filter(
            (key): key is string => typeof key === 'string' && socketType(types(node.type)!, key) === 'number'
        )
        if (valid.length > 0) node.sockets = valid
        return node
    })

    const exposed = new Set<string>()
    for (const e of Array.isArray(raw.exposed) ? raw.exposed.slice(0, MAX_EXPOSED) : []) {
        if (typeof e !== 'string') continue
        const dot = e.indexOf('.')
        const node = out.find((n) => n.id === e.slice(0, dot))
        if (dot > 0 && node && Object.hasOwn(types(node.type)!.params, e.slice(dot + 1))) exposed.add(e)
    }
    if (template) {
        const pinned = new Set(template.exposed)
        out.forEach((node, i) => {
            if (!bases[i]) return
            const stored = isRecord(nodes[i].params) ? nodes[i].params : {}
            for (const key of Object.keys(types(node.type)!.params)) {
                const pin = `${node.id}.${key}`
                if (!Object.hasOwn(stored, key) && pinned.has(pin) && exposed.size < MAX_EXPOSED) exposed.add(pin)
            }
        })
    }
    const groups = sanitizeGroups(own(raw, 'groups'), nodes, out, wires, types)
    return { version: 1, nodes: out, wires, exposed: [...exposed], ...(groups.length > 0 && { groups }) }
}

/** The graph with every `file` and `image` value null: those are never saved. */
export function withoutFiles(graph: Graph, types: NodeLookup = getNodeType): Graph {
    return {
        ...graph,
        nodes: graph.nodes.map((node) => {
            const schema = types(node.type)?.params ?? {}
            const files = Object.keys(node.params).filter(
                (k) => schema[k]?.kind === 'file' || schema[k]?.kind === 'image'
            )
            if (files.length === 0) return node
            const params = { ...node.params }
            for (const k of files) params[k] = null
            return { ...node, params }
        }),
    }
}

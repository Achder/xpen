import type { ParamSchema, ParamSpec, ParamValue } from '../define'
import { sanitizeParams } from '../params'
import { MAX_EXPOSED, MAX_NODES, MAX_WIRES } from './limits'
import { getNodeType } from './nodes'
import { coreSplits, expandSplits } from './splits'
import type { Graph, GraphNode, GraphStructure, NodeLookup, Wire } from './types'

export { MAX_NODES }
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/
const MAX_LABEL = 40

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
        const socket = target.inputs.find((i) => i.key === input)
        if (!socket) return `Unknown input ${input} on ${to}`
        if (source.output === null || source.output !== socket.type)
            return `Wire from ${from} does not fit ${to}.${input}`
        if (fed.has(`${to}.${input}`)) return `Two wires into ${to}.${input}`
        fed.add(`${to}.${input}`)
    }
    // Kahn: nodes left over after removing the ones without open inputs are on or behind a cycle.
    const open = new Map(s.nodes.map((n) => [n.id, 0]))
    const next = new Map<string, string[]>()
    for (const w of s.wires) {
        open.set(w.to, open.get(w.to)! + 1)
        next.set(w.from, [...(next.get(w.from) ?? []), w.to])
    }
    const ready = s.nodes.filter((n) => open.get(n.id) === 0).map((n) => n.id)
    let done = 0
    for (let id = ready.pop(); id !== undefined; id = ready.pop()) {
        done++
        for (const to of next.get(id) ?? []) {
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

/**
 * Coerces an untrusted graph (from storage) to a valid one, or null when its nodes cannot be saved. A split core node
 * (an older build stored it) is replaced by its chain first.
 * With a `template`, a node whose id and type match a template node takes the template's value for a param that it
 * lacks or whose value is invalid, and a param that it lacks (a later build added it) is pinned when the template pins
 * it.
 */
export function sanitizeGraph(stored: unknown, types: NodeLookup = getNodeType, template?: Graph): Graph | null {
    const raw = expandSplits(stored, coreSplits, types)
    if (!isRecord(raw) || !Array.isArray(raw.nodes) || raw.nodes.length > MAX_NODES || !raw.nodes.every(isRecord)) {
        return null
    }
    const nodes = raw.nodes
    if (!nodes.every((n) => typeof n.id === 'string' && typeof n.type === 'string')) return null
    const named = nodes.map((n) => ({ id: n.id as string, type: n.type as string }))
    if (checkStructure({ nodes: named, wires: [] }, types) !== null) return null

    // A valid graph has at most one wire per input socket.
    const sockets = named.reduce((sum, n) => sum + types(n.type)!.inputs.length, 0)
    const wires: Wire[] = []
    const rawWires = Array.isArray(raw.wires) ? raw.wires.slice(0, MAX_WIRES) : []
    for (const w of rawWires) {
        if (wires.length >= sockets) break
        if (!isRecord(w) || ![w.from, w.to, w.input].every((v) => typeof v === 'string')) continue
        const wire = { from: w.from as string, to: w.to as string, input: w.input as string }
        if (checkStructure({ nodes: named, wires: [...wires, wire] }, types) === null) wires.push(wire)
    }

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
        if (typeof n.label === 'string') node.label = n.label.slice(0, MAX_LABEL)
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
    return { version: 1, nodes: out, wires, exposed: [...exposed] }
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

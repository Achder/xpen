import { sanitizeParams } from '../params'
import { getNodeType } from './nodes'
import type { Graph, GraphNode, GraphStructure, NodeLookup, Wire } from './types'

export const MAX_NODES = 200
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
    const wires = s.wires
        .map((w) => [w.from, w.to, w.input])
        .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
    return JSON.stringify([s.nodes.map((n) => [n.id, n.type]), wires])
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
    for (const w of s.wires) open.set(w.to, open.get(w.to)! + 1)
    const ready = s.nodes.filter((n) => open.get(n.id) === 0).map((n) => n.id)
    let done = 0
    for (let id = ready.pop(); id !== undefined; id = ready.pop()) {
        done++
        for (const w of s.wires)
            if (w.from === id && open.set(w.to, open.get(w.to)! - 1).get(w.to) === 0) ready.push(w.to)
    }
    return done === s.nodes.length ? null : 'The graph has a cycle'
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Coerces an untrusted graph (from storage) to a valid one, or null when its nodes cannot be saved. */
export function sanitizeGraph(raw: unknown, types: NodeLookup = getNodeType): Graph | null {
    if (!isRecord(raw) || !Array.isArray(raw.nodes) || !raw.nodes.every(isRecord)) return null
    const nodes = raw.nodes
    const named = nodes.map((n) => ({ id: String(n.id), type: String(n.type) }))
    if (checkStructure({ nodes: named, wires: [] }, types) !== null) return null

    const wires: Wire[] = []
    for (const w of Array.isArray(raw.wires) ? raw.wires : []) {
        if (!isRecord(w)) continue
        const wire = { from: String(w.from), to: String(w.to), input: String(w.input) }
        if (checkStructure({ nodes: named, wires: [...wires, wire] }, types) === null) wires.push(wire)
    }

    const out: GraphNode[] = nodes.map((n, i) => {
        const node: GraphNode = {
            id: named[i].id,
            type: named[i].type,
            x: typeof n.x === 'number' && Number.isFinite(n.x) ? n.x : 0,
            y: typeof n.y === 'number' && Number.isFinite(n.y) ? n.y : 0,
            params: sanitizeParams(types(named[i].type)!.params, n.params),
        }
        if (typeof n.label === 'string') node.label = n.label.slice(0, MAX_LABEL)
        return node
    })

    const exposed: string[] = []
    for (const e of Array.isArray(raw.exposed) ? raw.exposed : []) {
        if (typeof e !== 'string' || exposed.includes(e)) continue
        const dot = e.indexOf('.')
        const node = out.find((n) => n.id === e.slice(0, dot))
        if (dot > 0 && node && Object.hasOwn(types(node.type)!.params, e.slice(dot + 1))) exposed.push(e)
    }
    return { version: 1, nodes: out, wires, exposed }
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

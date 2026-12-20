import type { ParamSchema } from '../define'
import { MAX_NODES } from './graph'
import { getNodeType } from './nodes'
import type { Graph, NodeLookup } from './types'
import { toolOf } from './values'

const MAX_MISSING = 5
const MAX_TYPE_LENGTH = 40

/** The name of a node in the UI. */
export function nodeName(graph: Graph, id: string, types: NodeLookup = getNodeType): string {
    const node = graph.nodes.find((n) => n.id === id)
    if (!node) return id
    if (node.label !== undefined) return node.label
    const name = types(node.type)?.name ?? node.type
    const same = graph.nodes.filter((n) => n.type === node.type)
    return same[0] === node ? name : `${name} ${same.indexOf(node) + 1}`
}

/** The params the panel shows, with flat keys, in the order of the tool: the exposed ones, or all of one node. */
export function panelSchema(graph: Graph, selected: string | null): ParamSchema {
    const { params, owners } = toolOf(graph)
    const all = selected !== null && graph.nodes.some((n) => n.id === selected)
    const exposed = new Set(graph.exposed)
    const keys = Object.keys(params).filter((flat) =>
        all ? owners[flat].node === selected : exposed.has(`${owners[flat].node}.${owners[flat].key}`)
    )
    // Nodes of one type that both show params get their name in the section.
    const shown = new Map<string, string[]>()
    for (const flat of keys) {
        const node = graph.nodes.find((n) => n.id === owners[flat].node)!
        shown.set(node.type, [...(shown.get(node.type) ?? []), node.id])
    }
    const out: ParamSchema = {}
    for (const flat of keys) {
        const { node: id } = owners[flat]
        const type = graph.nodes.find((n) => n.id === id)!.type
        if (new Set(shown.get(type)).size < 2) {
            out[flat] = params[flat]
        } else {
            const spec = params[flat]
            out[flat] = { ...spec, section: `${spec.section ?? 'Parameters'} · ${nodeName(graph, id)}` }
        }
    }
    return out
}

/** `<nodeId>.<paramKey>` of a flat key of the graph's tool; null: no such key. */
export function exposedKey(graph: Graph, flatKey: string): string | null {
    const { owners } = toolOf(graph)
    return Object.hasOwn(owners, flatKey) ? `${owners[flatKey].node}.${owners[flatKey].key}` : null
}

/** The node types of a stored graph that this build does not have: at most 5, each cut to 40 characters. */
export function missingNodeTypes(raw: unknown, types: NodeLookup = getNodeType): string[] {
    if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { nodes?: unknown }).nodes)) return []
    const missing = new Set<string>()
    for (const node of (raw as { nodes: unknown[] }).nodes.slice(0, MAX_NODES)) {
        const type = typeof node === 'object' && node !== null ? (node as { type?: unknown }).type : undefined
        if (typeof type === 'string' && !types(type)) missing.add(type.slice(0, MAX_TYPE_LENGTH))
        if (missing.size >= MAX_MISSING) break
    }
    return [...missing]
}

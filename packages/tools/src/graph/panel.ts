import type { ParamSchema } from '../define'
import { MAX_NODES } from './graph'
import { getNodeType } from './nodes'
import { coreSplits } from './splits'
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
    // A node gets its name in all its sections when another node of its type shows params, or when it is a source (no
    // inputs) and another source shows params: sources share sections and labels ("Background", "Bg Angle"). A section
    // alone gets the name when another node shows a param with the same section and label.
    const typeOf = new Map(graph.nodes.map((n) => [n.id, n.type]))
    const isSource = (type: string) => getNodeType(type)?.inputs.length === 0
    const shownOf = new Map<string, Set<string>>()
    const shownSources = new Set<string>()
    const sectionOf = (flat: string) => (params[flat] as { section?: string }).section ?? 'Parameters'
    const nodesOfLabel = new Map<string, Set<string>>()
    for (const flat of keys) {
        const id = owners[flat].node
        const type = typeOf.get(id)!
        shownOf.set(type, (shownOf.get(type) ?? new Set()).add(id))
        if (isSource(type)) shownSources.add(id)
        const label = `${sectionOf(flat)}\0${params[flat].label}`
        nodesOfLabel.set(label, (nodesOfLabel.get(label) ?? new Set()).add(id))
    }
    // `<node id>\0<section>` of the sections that share a label with another node
    const clashing = new Set<string>()
    for (const flat of keys) {
        if (nodesOfLabel.get(`${sectionOf(flat)}\0${params[flat].label}`)!.size > 1) {
            clashing.add(`${owners[flat].node}\0${sectionOf(flat)}`)
        }
    }
    const out: ParamSchema = {}
    for (const flat of keys) {
        const { node: id } = owners[flat]
        const type = typeOf.get(id)!
        const named = shownOf.get(type)!.size > 1 || (shownSources.has(id) && shownSources.size > 1)
        if (!named && !clashing.has(`${id}\0${sectionOf(flat)}`)) {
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

/**
 * The node types of a stored graph that this build does not have, not counting split core types: at most 5, each cut
 * to 40 characters.
 */
export function missingNodeTypes(raw: unknown, types: NodeLookup = getNodeType): string[] {
    if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { nodes?: unknown }).nodes)) return []
    const missing = new Set<string>()
    for (const node of (raw as { nodes: unknown[] }).nodes.slice(0, MAX_NODES)) {
        const type = typeof node === 'object' && node !== null ? (node as { type?: unknown }).type : undefined
        if (typeof type === 'string' && !types(type) && !coreSplits.has(type))
            missing.add(type.slice(0, MAX_TYPE_LENGTH))
        if (missing.size >= MAX_MISSING) break
    }
    return [...missing]
}

import type { ParamValue } from '../define'
import { sanitizeParams } from '../params'
import { toolFor } from '../registry'
import { structureOf } from './graph'
import type { CompiledTool, Graph } from './types'

const tools = new WeakMap<Graph, CompiledTool>()
const values = new WeakMap<Graph, Record<string, ParamValue>>()

/** The compiled tool of a graph, kept per graph object. */
export function toolOf(graph: Graph): CompiledTool {
    let tool = tools.get(graph)
    if (!tool) tools.set(graph, (tool = toolFor(structureOf(graph))))
    return tool
}

/** The values of a graph under the flat keys of its tool; the same object for the same graph object. */
export function valuesOf(graph: Graph): Record<string, ParamValue> {
    let out = values.get(graph)
    if (!out) {
        const { params, owners } = toolOf(graph)
        out = {}
        for (const key of Object.keys(params)) {
            out[key] = graph.nodes.find((n) => n.id === owners[key].node)!.params[owners[key].key]
        }
        values.set(graph, out)
    }
    return out
}

/** The graph with one flat value set; only the owner node is new. The graph itself for an unknown key or the same value. */
export function withValue(graph: Graph, key: string, value: ParamValue): Graph {
    const { owners } = toolOf(graph)
    if (!Object.hasOwn(owners, key) || Object.is(valuesOf(graph)[key], value)) return graph
    const { node: id, key: paramKey } = owners[key]
    const next = {
        ...graph,
        nodes: graph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, [paramKey]: value } } : n)),
    }
    tools.set(next, toolOf(graph))
    return next
}

/** The graph with untrusted flat values (old stored values) coerced to its schema and put on the owner nodes. */
export function graphFromValues(graph: Graph, raw: unknown): Graph {
    const tool = toolOf(graph)
    const flat = sanitizeParams(tool.params, raw)
    const next = {
        ...graph,
        nodes: graph.nodes.map((n) => {
            const params = { ...n.params }
            for (const key of Object.keys(flat)) {
                if (tool.owners[key].node === n.id) params[tool.owners[key].key] = flat[key]
            }
            return { ...n, params }
        }),
    }
    tools.set(next, tool)
    return next
}

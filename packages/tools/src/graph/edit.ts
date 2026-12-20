import { defaultParams } from '../params'
import { checkStructure, MAX_NODES, structureOf } from './graph'
import { getNodeType } from './nodes'
import type { Graph, NodeLookup, Wire } from './types'

const sameWire = (a: Wire, b: Wire) => a.from === b.from && a.to === b.to && a.input === b.input
const sameSocket = (a: Wire, b: Wire) => a.to === b.to && a.input === b.input

/** The graph with a new node of `type` at `at`; the graph itself for an unknown type, the output type or no room. */
export function addNode(
    graph: Graph,
    type: string,
    at: { x: number; y: number },
    types: NodeLookup = getNodeType
): Graph {
    const nodeType = types(type)
    if (!nodeType || nodeType.output === null || graph.nodes.length >= MAX_NODES) return graph
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return graph
    const ids = new Set(graph.nodes.map((n) => n.id))
    let n = 1
    while (ids.has(`n${n}`)) n++
    const node = { id: `n${n}`, type, x: at.x, y: at.y, params: defaultParams(nodeType.params) }
    return { ...graph, nodes: [...graph.nodes, node] }
}

/** The graph without the nodes `ids`, their wires and pins; the output node stays. */
export function removeNodes(graph: Graph, ids: readonly string[], types: NodeLookup = getNodeType): Graph {
    const gone = new Set(
        graph.nodes.filter((n) => ids.includes(n.id) && types(n.type)?.output !== null).map((n) => n.id)
    )
    if (gone.size === 0) return graph
    return {
        ...graph,
        nodes: graph.nodes.filter((n) => !gone.has(n.id)),
        wires: graph.wires.filter((w) => !gone.has(w.from) && !gone.has(w.to)),
        exposed: graph.exposed.filter((e) => !gone.has(e.slice(0, e.indexOf('.')))),
    }
}

/** The graph with nodes moved; the graph itself when no position changes. */
export function moveNodes(graph: Graph, moves: readonly { id: string; x: number; y: number }[]): Graph {
    const to = new Map(moves.filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y)).map((m) => [m.id, m]))
    let changed = false
    const nodes = graph.nodes.map((n) => {
        const m = to.get(n.id)
        if (!m || (m.x === n.x && m.y === n.y)) return n
        changed = true
        return { ...n, x: m.x, y: m.y }
    })
    return changed ? { ...graph, nodes } : graph
}

/** The graph's wires with `wire` in place of the one into the same socket. */
const rewired = (graph: Graph, wire: Wire): Wire[] => [...graph.wires.filter((w) => !sameSocket(w, wire)), wire]

/** Whether the graph stays valid with `wire`, replacing the wire into the same socket. */
export function canConnect(graph: Graph, wire: Wire, types: NodeLookup = getNodeType): boolean {
    return checkStructure({ ...structureOf(graph), wires: rewired(graph, wire) }, types) === null
}

/** The graph with `wire`; it replaces the wire into the same socket. The graph itself when it cannot be added. */
export function connect(graph: Graph, wire: Wire, types: NodeLookup = getNodeType): Graph {
    if (graph.wires.some((w) => sameWire(w, wire)) || !canConnect(graph, wire, types)) return graph
    const { from, to, input } = wire
    return { ...graph, wires: rewired(graph, { from, to, input }) }
}

/** The graph without the wires equal to `wires`. */
export function removeWires(graph: Graph, wires: readonly Wire[]): Graph {
    const rest = graph.wires.filter((w) => !wires.some((x) => sameWire(w, x)))
    return rest.length === graph.wires.length ? graph : { ...graph, wires: rest }
}

/** The graph with `keys` (`<nodeId>.<paramKey>`) pinned or unpinned; unknown keys are ignored when pinning. */
export function setExposed(graph: Graph, keys: readonly string[], on: boolean, types: NodeLookup = getNodeType): Graph {
    const known = (key: string) => {
        const dot = key.indexOf('.')
        const node = graph.nodes.find((n) => n.id === key.slice(0, dot))
        return dot > 0 && !!node && Object.hasOwn(types(node.type)?.params ?? {}, key.slice(dot + 1))
    }
    const exposed = on
        ? [...new Set([...graph.exposed, ...keys.filter(known)])]
        : graph.exposed.filter((e) => !keys.includes(e))
    return exposed.length === graph.exposed.length ? graph : { ...graph, exposed }
}

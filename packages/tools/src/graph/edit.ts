import { defaultParams, sanitizeParams, sliderRange } from '../params'
import { checkStructure, MAX_NODES, socketType, structureOf } from './graph'
import { freeId, groupPath, groupsIn, idsOf, withBorders, withGroups, type Limit } from './groups'
import { MAX_EXPOSED, MAX_GROUP_DEPTH, MAX_GROUPS, MAX_WIRES } from './limits'
import { getNodeType } from './nodes'
import { expandSubGraphs, partId, subGraphs, subGroupId } from './splits'
import type { Graph, GraphNode, NodeLookup, Wire } from './types'
import { toolOf, valuesOf } from './values'

const sameWire = (a: Wire, b: Wire) => a.from === b.from && a.to === b.to && a.input === b.input
const sameSocket = (a: Wire, b: Wire) => a.to === b.to && a.input === b.input

/** Whether a new node or sub graph of `type` has room in `group` (none: the top level). */
export function hasRoom(graph: Graph, type: string, group?: string | null): boolean {
    const sub = subGraphs.get(type)
    if (!sub) return graph.nodes.length < MAX_NODES
    return (
        graph.nodes.length + sub.nodes.length <= MAX_NODES &&
        (graph.groups?.length ?? 0) < MAX_GROUPS &&
        // `expandSubGraphs` drops the pins and wires over these limits
        graph.exposed.length + Object.keys(sub.keys).length <= MAX_EXPOSED &&
        graph.wires.length + sub.wires.length <= MAX_WIRES &&
        groupPath(graph, group ?? null).length < MAX_GROUP_DEPTH
    )
}

/**
 * The graph with a new node of `type` at `at`, in `group` (none: the top level); the graph itself for an unknown type
 * or group, the output type or no room.
 */
export function addNode(
    graph: Graph,
    type: string,
    at: { x: number; y: number },
    types: NodeLookup = getNodeType,
    group?: string | null
): Graph {
    const nodeType = types(type)
    if (!nodeType || nodeType.output === null || !hasRoom(graph, type, group)) return graph
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return graph
    const inGroup = typeof group === 'string'
    if (inGroup && !graph.groups?.some((g) => g.id === group)) return graph
    const id = freeId(idsOf(graph), 'n')
    const node: GraphNode = { id, type, x: at.x, y: at.y, params: defaultParams(nodeType.params) }
    if (inGroup) node.group = group
    if (nodeType.sockets?.length) node.sockets = [...nodeType.sockets]
    return { ...graph, nodes: [...graph.nodes, node] }
}

/**
 * The graph with a new group of the nodes of a sub graph (`subGraphs`), at the values of its sheet, all its params
 * pinned. The graph itself when there is no room, and for an unknown type or group.
 */
export function addSubGraph(graph: Graph, type: string, at: { x: number; y: number }, group?: string | null): Graph {
    const sub = subGraphs.get(type)
    if (!sub || !Number.isFinite(at.x) || !Number.isFinite(at.y) || !hasRoom(graph, type, group)) return graph
    const inGroup = typeof group === 'string'
    if (inGroup && !graph.groups?.some((g) => g.id === group)) return graph

    // A deleted node can leave the rest of its group: all the new ids must be free, not only the first.
    const used = idsOf(graph)
    const tried = new Set(used)
    let id: string
    do id = freeId(tried, 'n')
    while (used.has(subGroupId(id)) || sub.nodes.some((n) => used.has(partId(id, n.suffix))))

    // One node of the old type, replaced as in a stored graph. The result needs no `sanitizeGraph`, which would clear
    // the loaded files.
    const node: GraphNode = { id, type, x: at.x, y: at.y, params: defaultParams(sub.sheet) }
    if (inGroup) node.group = group
    const pins = Object.keys(sub.keys).map((key) => `${id}.${key}`)
    return expandSubGraphs({
        ...graph,
        nodes: [...graph.nodes, node],
        exposed: [...graph.exposed, ...pins],
    }) as Graph
}

/**
 * The graph without the nodes and groups `ids`, the content of these groups, and the wires, pins and border sockets of
 * the nodes; the output node stays.
 */
export function removeNodes(graph: Graph, ids: readonly string[], types: NodeLookup = getNodeType): Graph {
    const goneGroups = new Set(groupsIn(graph, new Set(ids)).map((g) => g.id))
    const gone = new Set(
        graph.nodes
            .filter((n) => (ids.includes(n.id) || goneGroups.has(n.group ?? '')) && types(n.type)?.output !== null)
            .map((n) => n.id)
    )
    if (gone.size + goneGroups.size === 0) return graph
    const next = {
        ...graph,
        nodes: graph.nodes.filter((n) => !gone.has(n.id)),
        wires: graph.wires.filter((w) => !gone.has(w.from) && !gone.has(w.to)),
        exposed: graph.exposed.filter((e) => !gone.has(e.slice(0, e.indexOf('.')))),
    }
    if (!graph.groups) return next
    return withGroups(
        next,
        graph.groups
            .filter((g) => !goneGroups.has(g.id))
            .map((g) => ({
                ...g,
                inputs: g.inputs.filter((s) => !gone.has(s.node)),
                outputs: g.outputs.filter((id) => !gone.has(id)),
            }))
    )
}

/** The graph with nodes and groups moved; the graph itself when no position changes. */
export function moveNodes(graph: Graph, moves: readonly { id: string; x: number; y: number }[]): Graph {
    const to = new Map(moves.filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y)).map((m) => [m.id, m]))
    let changed = false
    const move = <T extends { id: string; x: number; y: number }>(n: T): T => {
        const m = to.get(n.id)
        if (!m || (m.x === n.x && m.y === n.y)) return n
        changed = true
        return { ...n, x: m.x, y: m.y }
    }
    const next = { ...graph, nodes: graph.nodes.map(move) }
    if (graph.groups) next.groups = graph.groups.map(move)
    return changed ? next : graph
}

/** The graph's wires with `wire` in place of the one into the same socket. */
const rewired = (graph: Graph, wire: Wire): Wire[] => [...graph.wires.filter((w) => !sameSocket(w, wire)), wire]

const hasWireRoom = (graph: Graph, wire: Wire) => rewired(graph, wire).length <= MAX_WIRES
const isValidWith = (graph: Graph, wire: Wire, types: NodeLookup) =>
    checkStructure({ ...structureOf(graph), wires: rewired(graph, wire) }, types) === null

/**
 * Whether the graph stays valid with `wire`, replacing the wire into the same socket, and keeps all its wires in
 * storage.
 */
export function canConnect(graph: Graph, wire: Wire, types: NodeLookup = getNodeType): boolean {
    return hasWireRoom(graph, wire) && isValidWith(graph, wire, types)
}

/** The limit that stops `connect` for a wire that is valid otherwise. */
export function wireLimit(graph: Graph, wire: Wire, types: NodeLookup = getNodeType): Limit | null {
    return !hasWireRoom(graph, wire) && isValidWith(graph, wire, types) ? 'wires' : null
}

/**
 * The graph with `wire`; it replaces the wire into the same socket, and each group border that it crosses keeps its
 * socket. The socket of a number stays shown when the wire goes. The graph itself when it cannot be added.
 */
export function connect(graph: Graph, wire: Wire, types: NodeLookup = getNodeType): Graph {
    if (graph.wires.some((w) => sameWire(w, wire)) || !canConnect(graph, wire, types)) return graph
    const added = { from: wire.from, to: wire.to, input: wire.input }
    const next = withBorders({ ...graph, wires: rewired(graph, added) }, [added])
    return showSocket(next, added.to, added.input, true, types)
}

/**
 * `connect`, and the number node takes the value that the param has now, so that the drawing stays the same. Number also
 * gets the slider range of the param. Only a node that is as it was added: at its defaults, with no wire.
 */
export function connectWithValue(graph: Graph, wire: Wire): Graph {
    const next = connect(graph, wire)
    const source = graph.nodes.find((n) => n.id === wire.from)
    const type = source && getNodeType(source.type)
    if (next === graph || type?.output !== 'number') return next
    if (graph.wires.some((w) => w.from === source!.id || w.to === source!.id)) return next
    if (Object.entries(defaultParams(type.params)).some(([key, value]) => source!.params[key] !== value)) return next

    const tool = toolOf(graph)
    const values = tool.resolve(valuesOf(graph))
    const key = tool.flatKey(wire.to, wire.input)
    const spec = tool.params[key]
    const range = spec.kind === 'number' ? sliderRange(spec, values) : { min: 0, max: 1 }
    const taken = type.type === 'math' ? { a: values[key] } : { value: values[key], ...range }
    const params = sanitizeParams(type.params, { ...source!.params, ...taken })
    return { ...next, nodes: next.nodes.map((n) => (n.id === source!.id ? { ...n, params } : n)) }
}

/** The graph without the wires equal to `wires`. */
export function removeWires(graph: Graph, wires: readonly Wire[]): Graph {
    const rest = graph.wires.filter((w) => !wires.some((x) => sameWire(w, x)))
    return rest.length === graph.wires.length ? graph : { ...graph, wires: rest }
}

/**
 * The graph with the socket of a number param shown or hidden; the same graph for another param, or when a wired socket
 * would be hidden. A hidden socket leaves the borders of all groups.
 */
export function showSocket(
    graph: Graph,
    node: string,
    key: string,
    on: boolean,
    types: NodeLookup = getNodeType
): Graph {
    const target = graph.nodes.find((n) => n.id === node)
    const type = target && types(target.type)
    if (!type || socketType(type, key) !== 'number') return graph
    const sockets = target.sockets ?? []
    if (sockets.includes(key) === on) return graph
    if (!on && graph.wires.some((w) => w.to === node && w.input === key)) return graph
    const changed = { ...target, sockets: on ? [...sockets, key] : sockets.filter((k) => k !== key) }
    if (changed.sockets.length === 0) delete (changed as GraphNode).sockets
    const next = { ...graph, nodes: graph.nodes.map((n) => (n === target ? changed : n)) }
    if (on || !graph.groups) return next
    const isIt = (s: { node: string; input: string }) => s.node === node && s.input === key
    const groups = graph.groups.map((g) =>
        g.inputs.some(isIt) ? { ...g, inputs: g.inputs.filter((s) => !isIt(s)) } : g
    )
    return { ...next, groups }
}

/** The `keys` (`<nodeId>.<paramKey>`) of params that are not pinned yet, each once. */
function newPins(graph: Graph, keys: readonly string[], types: NodeLookup): string[] {
    const known = (key: string) => {
        const dot = key.indexOf('.')
        const node = graph.nodes.find((n) => n.id === key.slice(0, dot))
        return dot > 0 && !!node && Object.hasOwn(types(node.type)?.params ?? {}, key.slice(dot + 1))
    }
    return [...new Set(keys)].filter((key) => known(key) && !graph.exposed.includes(key))
}

/** The limit that stops `setExposed` when it pins `keys`. */
export function pinLimit(graph: Graph, keys: readonly string[], types: NodeLookup = getNodeType): Limit | null {
    // most graphs are far below it: the panel asks for each of its buttons
    if (graph.exposed.length + keys.length <= MAX_EXPOSED) return null
    return graph.exposed.length + newPins(graph, keys, types).length > MAX_EXPOSED ? 'pins' : null
}

/**
 * The graph with `keys` (`<nodeId>.<paramKey>`) pinned or unpinned; unknown keys are ignored when pinning. The graph
 * itself when not all of them have room.
 */
export function setExposed(graph: Graph, keys: readonly string[], on: boolean, types: NodeLookup = getNodeType): Graph {
    if (on && pinLimit(graph, keys, types)) return graph
    const exposed = on
        ? [...graph.exposed, ...newPins(graph, keys, types)]
        : graph.exposed.filter((e) => !keys.includes(e))
    return exposed.length === graph.exposed.length ? graph : { ...graph, exposed }
}

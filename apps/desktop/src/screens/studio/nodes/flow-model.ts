import { getNodeType, nodeName, type Graph, type NodeInput, type SocketType, type Wire } from '@xpen/tools'
import type { Edge, Node } from '@xyflow/react'

/** A graph node as the library shows it: its name and sockets, no params. */
export type FlowNode = Node<{ name: string; inputs: readonly NodeInput[]; outputType: SocketType | null }, 'graph'>

const NO_INPUTS: readonly NodeInput[] = []

export const edgeId = (w: Wire) => `${w.from}>${w.to}.${w.input}`

/**
 * The library nodes for a graph. A node of `prev` with the same id keeps its view state (selected, measured); a node
 * that is dragged keeps its position. A node of `prev` where nothing changed stays the same object.
 */
export function flowNodes(prev: readonly FlowNode[], graph: Graph): FlowNode[] {
    const before = new Map(prev.map((n) => [n.id, n]))
    return graph.nodes.map((n) => {
        const type = getNodeType(n.type)
        const name = nodeName(graph, n.id)
        const inputs = type?.inputs ?? NO_INPUTS
        const outputType = type?.output ?? null
        const p = before.get(n.id)
        const position = p?.dragging ? p.position : { x: n.x, y: n.y }
        if (
            p &&
            p.position.x === position.x &&
            p.position.y === position.y &&
            p.data.name === name &&
            p.data.inputs === inputs &&
            p.data.outputType === outputType
        )
            return p
        // Only the Plot node (no output) cannot be deleted; a node of an unknown type can.
        const deletable = type?.output !== null
        return { ...p, id: n.id, type: 'graph', position, data: { name, inputs, outputType }, deletable }
    })
}

/** The library edges for a graph. An edge of `prev` with the same id (the same wire) stays, with its selection. */
export function flowEdges(prev: readonly Edge[], graph: Graph): Edge[] {
    const before = new Map(prev.map((e) => [e.id, e]))
    return graph.wires.map((w) => {
        const id = edgeId(w)
        return before.get(id) ?? { id, source: w.from, target: w.to, targetHandle: w.input }
    })
}

/** The box a new node keeps free, px; a node of the graph counts as a box of this size too. */
const SPOT_W = 160
const SPOT_H = 72
const SPOT_STEP = 80

/** `at`, moved down by 80 px while a node of the graph overlaps a 160 x 72 box there: a new node does not hide one. */
export function freeSpot(graph: Graph, at: { x: number; y: number }): { x: number; y: number } {
    let y = at.y
    const taken = (n: { x: number; y: number }) =>
        n.x < at.x + SPOT_W && at.x < n.x + SPOT_W && n.y < y + SPOT_H && y < n.y + SPOT_H
    while (graph.nodes.some(taken)) y += SPOT_STEP
    return { x: at.x, y }
}

/** The wire of a library connection; null when it has no target handle. */
export function wireOf(c: { source: string; target: string; targetHandle?: string | null }): Wire | null {
    return c.targetHandle ? { from: c.source, to: c.target, input: c.targetHandle } : null
}

/**
 * Whether the delete key may delete: the focus is in the editor or on nothing (the body, after a box selection). The
 * library listens on the whole document, so a Backspace on a control elsewhere must not delete a selected node.
 */
export function deleteAllowed(container: Element | null, active: Element | null): boolean {
    return active === null || active === document.body || (container !== null && container.contains(active))
}

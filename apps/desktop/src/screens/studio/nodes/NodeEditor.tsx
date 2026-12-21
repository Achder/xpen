import { canConnect, type Graph } from '@xpen/tools'
import {
    Background,
    Controls,
    MiniMap,
    Panel,
    ReactFlow,
    type Connection,
    type Edge,
    type EdgeChangeset,
    type NodeChangeset,
    type OnBeforeDelete,
    type OnNodeDrag,
    type OnSelectionChangeFunc,
    useReactFlow,
} from '@xyflow/react'
import { useCallback, useRef, useState, type RefObject } from 'react'
import { useStudio } from '../../../state/studio'
import { AddNodeMenu } from './AddNodeMenu'
import { deleteAllowed, flowEdges, flowNodes, freeSpot, wireOf, type FlowNode } from './flow-model'
import { flowNodeTypes } from './GraphNodeView'
import { TemplateActions } from './TemplateActions'

export interface NodeEditorProps {
    templateId: string
    graph: Graph
    /** The node whose params the panel shows; null for the pinned params. */
    selected: string | null
    onSelect(id: string | null): void
}

const FIT_VIEW_OPTIONS = { maxZoom: 1 }
/** The library deletes on Backspace only by default; a keyboard with a Delete key must work too. */
const DELETE_KEYS = ['Backspace', 'Delete']

/** The one selected node; null when none or several are selected. */
function singleSelected(nodes: readonly FlowNode[]): string | null {
    const ids = nodes.filter((n) => n.selected).map((n) => n.id)
    return ids.length === 1 ? ids[0] : null
}

/** The nodes with only `id` selected (none for null); the same array when that is already the selection. */
function withSelection(nodes: FlowNode[], id: string | null): FlowNode[] {
    if (singleSelected(nodes) === id) return nodes
    return nodes.map((n) => (!!n.selected === (n.id === id) ? n : { ...n, selected: n.id === id }))
}

/**
 * The add-node menu; a new node goes to the centre of the visible flow area (below the nodes there), and is selected, so
 * that the panel and the delete key act on it.
 */
function AddNode({
    templateId,
    graph,
    container,
    onSelect,
}: {
    templateId: string
    graph: Graph
    container: RefObject<HTMLDivElement | null>
    onSelect(id: string): void
}) {
    const { screenToFlowPosition } = useReactFlow()
    return (
        <AddNodeMenu
            onAdd={(type) => {
                const rect = container.current?.getBoundingClientRect()
                const at = screenToFlowPosition({
                    x: rect ? rect.left + rect.width / 2 : 0,
                    y: rect ? rect.top + rect.height / 2 : 0,
                })
                useStudio.getState().addNode(templateId, type, freeSpot(graph, at))
                const nodes = useStudio.getState().graphs[templateId]?.nodes ?? []
                if (nodes.length > graph.nodes.length) onSelect(nodes[nodes.length - 1].id)
            }}
        />
    )
}

/**
 * The graph of a template as nodes and wires. The store owns the graph: the library only shows it and reports the
 * gestures, which become store actions; its own changes (selection, sizes, a drag in progress) stay in the view.
 */
export default function NodeEditor({ templateId, graph, selected, onSelect }: NodeEditorProps) {
    const [nodes, setNodes] = useState(() => withSelection(flowNodes([], graph), selected))
    const [edges, setEdges] = useState(() => flowEdges([], graph))
    // The view follows a new graph, and a selection made outside (the panel), while rendering: no extra frame.
    const [shown, setShown] = useState({ graph, selected })
    if (shown.graph !== graph || shown.selected !== selected) {
        setShown({ graph, selected })
        let next = shown.graph === graph ? nodes : flowNodes(nodes, graph)
        if (shown.selected !== selected) next = withSelection(next, selected)
        setNodes(next)
        if (shown.graph !== graph) setEdges(flowEdges(edges, graph))
    }

    const container = useRef<HTMLDivElement>(null)
    // Set while a drag is open: a cancelled drag ends through onNodesChange and never calls onNodeDragStop.
    const dragging = useRef(false)

    const onNodesChange = useCallback(
        (changes: NodeChangeset<FlowNode>) => {
            setNodes((nds) => changes.applyTo(nds))
            // A move that ends (the end of a drag, an arrow key on a node) goes to the graph.
            const moves = changes
                .getByType('position')
                .flatMap((c) => (c.dragging === false && c.position ? [{ id: c.id, ...c.position }] : []))
            if (moves.length > 0) {
                const s = useStudio.getState()
                s.moveNodes(templateId, moves)
                if (dragging.current) {
                    dragging.current = false
                    s.endEdit()
                }
            }
        },
        [templateId]
    )
    const onEdgesChange = useCallback((changes: EdgeChangeset) => setEdges((eds) => changes.applyTo(eds)), [])

    const onNodeDragStart = useCallback<OnNodeDrag<FlowNode>>(() => {
        dragging.current = true
        useStudio.getState().beginEdit()
    }, [])
    const onNodeDragStop = useCallback<OnNodeDrag<FlowNode>>(
        (_event, _node, dragged) => {
            dragging.current = false
            const s = useStudio.getState()
            s.moveNodes(
                templateId,
                dragged.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }))
            )
            s.endEdit()
        },
        [templateId]
    )

    const isValidConnection = useCallback(
        (c: Edge | Connection) => {
            const wire = wireOf(c)
            return wire !== null && canConnect(graph, wire)
        },
        [graph]
    )
    const onConnect = useCallback(
        (c: Connection) => {
            const wire = wireOf(c)
            if (wire) useStudio.getState().connect(templateId, wire)
        },
        [templateId]
    )

    // The library deletes nothing itself: the store removes the nodes and wires, and the view follows the graph.
    const onBeforeDelete = useCallback<OnBeforeDelete<FlowNode, Edge>>(
        async ({ nodes: gone, edges: cut }) => {
            // Its delete key listens on the whole document: leave a key that was meant for a control elsewhere.
            if (!deleteAllowed(container.current, document.activeElement)) return false
            const wires = cut.flatMap((e) => wireOf(e) ?? [])
            if (gone.length > 0 || wires.length > 0)
                useStudio.getState().removeElements(
                    templateId,
                    gone.map((n) => n.id),
                    wires
                )
            return false
        },
        [templateId]
    )

    const onSelectionChange = useCallback<OnSelectionChangeFunc<FlowNode, Edge>>(
        ({ nodes: picked }) => onSelect(picked.length === 1 ? picked[0].id : null),
        [onSelect]
    )

    // A size container (its height comes from the section around it): the Add node list fits its height (cqh).
    return (
        <div ref={container} className="size-full [container-type:size]">
            <ReactFlow<FlowNode, Edge>
                nodes={nodes}
                edges={edges}
                nodeTypes={flowNodeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeDragStart={onNodeDragStart}
                onNodeDragStop={onNodeDragStop}
                isValidConnection={isValidConnection}
                onConnect={onConnect}
                onBeforeDelete={onBeforeDelete}
                deleteKeyCode={DELETE_KEYS}
                onSelectionChange={onSelectionChange}
                fitView
                fitViewOptions={FIT_VIEW_OPTIONS}
                // the default 0.5 cannot fit the 8-node chain of Swirly at the default editor height
                minZoom={0.25}
                forceColorMode="dark"
            >
                {/* The toolbar: Panels sit outside the zoom pane, so typing, clicking and scrolling in them do not pan or zoom. */}
                {/* Above the zoom controls and the minimap (all panels have z-index 5). */}
                <Panel position="top-left" className="z-10">
                    <AddNode templateId={templateId} graph={graph} container={container} onSelect={onSelect} />
                </Panel>
                <Panel position="top-right" className="z-10">
                    <TemplateActions templateId={templateId} graph={graph} />
                </Panel>
                <Background />
                <Controls showInteractive={false} />
                <MiniMap position="bottom-right" width={120} height={80} pannable />
            </ReactFlow>
        </div>
    )
}

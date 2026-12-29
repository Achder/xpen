import {
    canConnect,
    editorLevel,
    groupPath,
    wireLimit,
    type Graph,
    type LevelItem,
    type Limit,
    type Wire,
} from '@xpen/tools'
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
    type NodeMouseHandler,
    type OnBeforeDelete,
    type OnConnectEnd,
    type OnNodeDrag,
    type OnSelectionChangeFunc,
    useReactFlow,
    useReactFlowStoreApi,
} from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useStudio } from '../../../state/studio'
import { findTemplate } from '../../../state/templates'
import { AddNodeMenu } from './AddNodeMenu'
import {
    deleteAllowed,
    flowEdges,
    flowNodes,
    freeSpot,
    MIN_ZOOM,
    revealView,
    wireOf,
    type FlowNode,
    type Level,
} from './flow-model'
import { flowNodeTypes } from './GraphNodeView'
import { GroupActions, type GroupKeys } from './GroupActions'
import { GroupPath } from './GroupPath'
import { limitText } from './limit-text'
import { TemplateActions } from './TemplateActions'

export interface NodeEditorProps {
    templateId: string
    graph: Graph
    /** The node or group whose params the panel shows; null for the pinned params. */
    selected: string | null
    onSelect(id: string | null): void
    /** The group whose content shows; null for the top level. */
    open: string | null
    /** Keep it the same between renders: see `openLevel`. */
    onOpen(id: string | null): void
}

/** The view starts below the toolbar: the buttons, and in a group the line of its path. */
const FIT_TOP_LEVEL = { maxZoom: 1, padding: { top: '52px', x: '5%', bottom: '5%' } } as const
const FIT_GROUP = { maxZoom: 1, padding: { top: '84px', x: '5%', bottom: '5%' } } as const
const fitOptions = (open: string | null) => (open === null ? FIT_TOP_LEVEL : FIT_GROUP)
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
    return selectOnly(nodes, id === null ? [] : [id])
}

/** The nodes with exactly `ids` selected. */
function selectOnly(nodes: FlowNode[], ids: readonly string[]): FlowNode[] {
    return nodes.map((n) => (!!n.selected === ids.includes(n.id) ? n : { ...n, selected: !n.selected }))
}

interface Edited {
    made: readonly LevelItem[]
    others: readonly LevelItem[]
}

/**
 * The buttons of a level. What an action makes comes into view when it is outside: a new node only when no place in view
 * is free (`freeSpot`).
 */
function LevelToolbar({
    templateId,
    graph,
    level,
    open,
    ids,
    edit,
    onLimit,
    container,
    actionsRef,
}: {
    templateId: string
    graph: Graph
    level: Level
    open: string | null
    /** The selected items. */
    ids: readonly string[]
    /** Runs a store action and selects the items that it brings to this level: `made`, and `others` are the rest. */
    edit(action: () => void): Edited
    onLimit(limit: Limit): void
    container: RefObject<HTMLDivElement | null>
    actionsRef: RefObject<GroupKeys | null>
}) {
    const { getViewport, setViewport } = useReactFlow()
    const { optionsStore } = useReactFlowStoreApi()

    /** What the editor shows now; the size is 0 without a layout. */
    function viewNow() {
        const { clientWidth: width, clientHeight: height } = container.current ?? { clientWidth: 0, clientHeight: 0 }
        return { ...getViewport(), width, height, top: parseInt(fitOptions(open).padding.top) }
    }
    function run(action: () => void) {
        const edited = edit(action)
        // The frame of a box selection would stay above the new items and take their clicks.
        if (edited.made.length > 0) optionsStore.setState({ nodesSelectionActive: false })
        const now = viewNow()
        if (edited.made.length === 0 || now.width === 0 || now.height === 0) return
        const { x, y, zoom } = revealView(edited.made, edited.others, now)
        if (x !== now.x || y !== now.y || zoom !== now.zoom) void setViewport({ x, y, zoom })
    }

    return (
        // An opaque ground: a disabled button is see-through, and nodes can be under it.
        <div className="flex gap-2 rounded-sm bg-surface">
            <AddNodeMenu
                graph={graph}
                group={open}
                onAdd={(type) => {
                    const at = freeSpot(level.items, type, viewNow())
                    run(() => useStudio.getState().addNode(templateId, type, at, open))
                }}
            />
            <GroupActions
                ref={actionsRef}
                templateId={templateId}
                graph={graph}
                ids={ids}
                run={run}
                onLimit={onLimit}
            />
        </div>
    )
}

/** Whether a key goes to a text field, which has its own use for it. */
const inTextField = (target: Element) => target.matches('input, textarea, select, [contenteditable]')

/**
 * The graph of a template as nodes and wires, one level at a time: the top level or the content of the open group.
 * Double-click or Enter on a group opens it, Escape goes one level up. Mod+G groups the selected items, Mod+Shift+G
 * dissolves the selected group, Mod+D duplicates the selected items. When a limit stops a shortcut or a wire, a line
 * below the buttons says so until the next key or click, or until the graph changes.
 */
export default function NodeEditor(props: NodeEditorProps) {
    const { templateId, graph, open, onOpen } = props
    const container = useRef<HTMLDivElement>(null)
    /** The actions of the open level: it has the selection. */
    const actions = useRef<GroupKeys>(null)
    /** What stopped the last shortcut or wire, in which graph; `count`: a new one for each refusal. */
    const [refused, setRefused] = useState<{ limit: Limit; graph: Graph; count: number } | null>(null)
    const refusals = useRef(0)
    // An edit elsewhere (the panel, undo) can have made room. Cleared, not hidden: a redo can bring the same graph back.
    if (refused && refused.graph !== graph) setRefused(null)
    const onLimit = useCallback(
        (limit: Limit | null) => setRefused(limit && { limit, graph, count: ++refusals.current }),
        [graph]
    )

    // The item with the focus goes away with its level: the editor itself takes the focus, so that its keys still work.
    // The same function until `onOpen` changes: the library passes it to every node, and a new one renders them all.
    const openLevel = useCallback(
        (id: string | null) => {
            container.current?.focus({ preventScroll: true })
            onOpen(id)
        },
        [onOpen]
    )

    function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        // a shortcut that is held down keeps its message
        if (!e.repeat) setRefused(null)
        // React also reports the keys of a dialog that is opened from here but sits elsewhere in the document.
        if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return
        const letter = e.key.toLowerCase()
        const isAction = letter === 'g' || (letter === 'd' && !e.shiftKey)
        if (isAction && (e.metaKey || e.ctrlKey) && !e.altKey) {
            // the add menu is a dialog
            if (inTextField(e.target) || e.target.closest('[role="dialog"]')) return
            // also when there is nothing to do: the browser would search or set a bookmark
            e.preventDefault()
            if (e.repeat) return
            if (letter === 'd') actions.current?.duplicate()
            else if (e.shiftKey) actions.current?.ungroup()
            else actions.current?.group()
        } else if (e.key === 'Escape' && open !== null && !inTextField(e.target)) {
            openLevel(groupPath(graph, open).at(-2)?.id ?? null)
        } else if (e.key === 'Enter' && e.target.matches('.react-flow__node')) {
            // The library selects the node with this key too; that selection goes away with the level.
            const id = e.target.getAttribute('data-id')
            if (id !== null && graph.groups?.some((g) => g.id === id)) openLevel(id)
        }
    }

    // A size container (its height comes from the section around it): the Add node list fits its height (cqh).
    return (
        <div
            ref={container}
            tabIndex={-1}
            className="relative size-full [container-type:size] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            onKeyDown={onKeyDown}
            onPointerDownCapture={() => setRefused(null)}
        >
            {/* A new flow for each level: it measures the items and fits the view as on opening the editor. */}
            <LevelFlow
                key={open ?? ''}
                {...props}
                onOpen={openLevel}
                refused={refused}
                onLimit={onLimit}
                containerRef={container}
                actionsRef={actions}
            />
            {/* Not part of the level: a name typed here stays when another level opens. Above the panels of the flow. */}
            <Panel position="top-right" className="z-10">
                <TemplateActions templateId={templateId} graph={graph} />
            </Panel>
        </div>
    )
}

/**
 * One level. The store owns the graph: the library only shows it and reports the gestures, which become store actions;
 * its own changes (selection, sizes, a drag in progress) stay in the view.
 */
function LevelFlow({
    templateId,
    graph,
    selected,
    onSelect,
    open,
    onOpen,
    refused,
    onLimit,
    containerRef,
    actionsRef,
}: NodeEditorProps & {
    /** The limit to show a message for; another `count` is another message. */
    refused: { limit: Limit; count: number } | null
    onLimit(limit: Limit | null): void
    containerRef: RefObject<HTMLDivElement | null>
    actionsRef: RefObject<GroupKeys | null>
}) {
    const level = useMemo(() => editorLevel(graph, open), [graph, open])
    const [nodes, setNodes] = useState(() => withSelection(flowNodes([], level), selected))
    const [edges, setEdges] = useState(() => flowEdges([], level))
    // The view follows a new graph, and a selection made outside (the panel), while rendering: no extra frame.
    const [shown, setShown] = useState({ level, selected })
    if (shown.level !== level || shown.selected !== selected) {
        setShown({ level, selected })
        let next = shown.level === level ? nodes : flowNodes(nodes, level)
        if (shown.selected !== selected) next = withSelection(next, selected)
        setNodes(next)
        if (shown.level !== level) setEdges(flowEdges(edges, level))
    }

    // Set while a drag is open: a cancelled drag ends through onNodesChange and never calls onNodeDragStop.
    const dragging = useRef(false)
    // A level that goes away during a drag (Escape, undo) ends it.
    useEffect(
        () => () => {
            if (dragging.current) useStudio.getState().endEdit()
        },
        []
    )

    /**
     * Runs a store action, selects the items that it brings to this level (the group, its content, the copies or a new
     * node) and gives them back, with the others.
     */
    function editItems(action: () => void): Edited {
        const none = { made: [], others: [] }
        // a dragged item that goes away would leave the undo step of the drag open
        if (dragging.current) return none
        action()
        const after = useStudio.getState().graphs[templateId]
        if (!after || after === graph) return none
        const before = new Set(level.items.map((i) => i.id))
        const next = editorLevel(after, open)
        const made = next.items.filter((i) => i.kind !== 'outside' && !before.has(i.id))
        const ids = made.map((i) => i.id)
        setNodes((nds) => selectOnly(flowNodes(nds, next), ids))
        // a box selection holds wires too: the delete key must not remove them with the new items
        setEdges((eds) => eds.map((e) => (e.selected ? { ...e, selected: false } : e)))
        onSelect(ids.length === 1 ? ids[0] : null)
        // the element with the focus can be gone or disabled now: the next shortcut needs the focus in the editor
        containerRef.current?.focus({ preventScroll: true })
        return { made, others: next.items.filter((i) => !made.includes(i)) }
    }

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

    /** The wire that the library asked about last. It does not say at the end of a wire by two clicks which one it was. */
    const tried = useRef<Wire | null>(null)
    const isValidConnection = useCallback(
        (c: Edge | Connection) => {
            const wire = wireOf(level, c)
            tried.current = wire
            return wire !== null && canConnect(graph, wire)
        },
        [graph, level]
    )
    const onConnect = useCallback(
        (c: Connection) => {
            const wire = wireOf(level, c)
            if (wire) useStudio.getState().connect(templateId, wire)
        },
        [templateId, level]
    )

    /** After a wire by hand, valid or not. */
    const onClickConnectEnd = useCallback(() => {
        const wire = tried.current
        tried.current = null
        onLimit(wire && wireLimit(graph, wire))
    }, [graph, onLimit])
    const onConnectEnd = useCallback<OnConnectEnd>(
        (_event, { fromHandle, toHandle }) => {
            // It asks only about a socket of the other side: for any other end, the last question was about another one.
            if (!toHandle || toHandle.type === fromHandle.type) tried.current = null
            onClickConnectEnd()
        },
        [onClickConnectEnd]
    )

    // The library deletes nothing itself: the store removes the nodes, groups and wires, and the view follows the graph.
    const onBeforeDelete = useCallback<OnBeforeDelete<FlowNode, Edge>>(
        async ({ nodes: gone, edges: cut }) => {
            // Its delete key listens on the whole document: leave a key that was meant for a control elsewhere.
            if (!deleteAllowed(containerRef.current, document.activeElement)) return false
            const wires = cut.flatMap((e) => wireOf(level, e) ?? [])
            if (gone.length > 0 || wires.length > 0)
                useStudio.getState().removeElements(
                    templateId,
                    gone.map((n) => n.id),
                    wires
                )
            return false
        },
        [templateId, level, containerRef]
    )

    const onSelectionChange = useCallback<OnSelectionChangeFunc<FlowNode, Edge>>(
        ({ nodes: picked }) => onSelect(picked.length === 1 ? picked[0].id : null),
        [onSelect]
    )
    const onNodeDoubleClick = useCallback<NodeMouseHandler<FlowNode>>(
        (_event, node) => {
            if (node.data.kind === 'group') onOpen(node.id)
        },
        [onOpen]
    )

    return (
        <ReactFlow<FlowNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={flowNodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStart={onNodeDragStart}
            onNodeDragStop={onNodeDragStop}
            onNodeDoubleClick={onNodeDoubleClick}
            isValidConnection={isValidConnection}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            onClickConnectEnd={onClickConnectEnd}
            onBeforeDelete={onBeforeDelete}
            deleteKeyCode={DELETE_KEYS}
            // a double-click opens a group: it must not zoom beside one
            zoomOnDoubleClick={false}
            onSelectionChange={onSelectionChange}
            fitView
            fitViewOptions={fitOptions(open)}
            minZoom={MIN_ZOOM}
            forceColorMode="dark"
        >
            {/* The toolbar: Panels sit outside the zoom pane, so typing, clicking and scrolling in them do not pan or zoom. */}
            {/* Above the zoom controls and the minimap (all panels have z-index 5). */}
            {/* The path always has a line of its own: beside the buttons there is no room for it in a narrow editor. */}
            <Panel position="top-left" className="z-10 flex flex-col items-start gap-1.5">
                <LevelToolbar
                    templateId={templateId}
                    graph={graph}
                    level={level}
                    open={open}
                    ids={nodes.flatMap((n) => (n.selected ? [n.id] : []))}
                    edit={editItems}
                    onLimit={onLimit}
                    container={containerRef}
                    actionsRef={actionsRef}
                />
                <GroupPath
                    root={findTemplate(templateId)?.name ?? 'Template'}
                    path={groupPath(graph, open)}
                    onOpen={onOpen}
                />
                {/* Always there: a screen reader reads a text that changes in it, not one that comes with it. */}
                <div role="status">
                    {refused && (
                        <p
                            key={refused.count}
                            className="max-w-[calc(100cqw-30px)] rounded-sm border border-line bg-surface px-2 py-1 text-xs text-muted"
                        >
                            {limitText[refused.limit]}
                        </p>
                    )}
                </div>
            </Panel>
            <Background />
            {/* In a very low editor nearer to the bottom: its top would be behind the path of an open group. */}
            <Controls
                showInteractive={false}
                fitViewOptions={fitOptions(open)}
                className="[@container_(height<175px)]:mb-[3px]!"
            />
            <MiniMap position="bottom-right" width={120} height={80} pannable />
        </ReactFlow>
    )
}

import {
    getNodeType,
    itemSize,
    roomBelow,
    type ItemBox,
    type editorLevel,
    type LevelItem,
    type LevelWire,
    type SocketType,
    type Wire,
} from '@xpen/tools'
import type { Edge, Node } from '@xyflow/react'

/** What the editor shows: the items and wires of the open group, or of the top level. */
export type Level = ReturnType<typeof editorLevel>
export interface FlowSocket {
    handle: string
    label: string
    type: SocketType
}
/** An item of the level as the library shows it: its name and sockets, no params. */
export type FlowNode = Node<
    { kind: LevelItem['kind']; name: string; inputs: readonly FlowSocket[]; outputs: readonly FlowSocket[] },
    'graph'
>

export const edgeId = (w: Wire) => `${w.from}>${w.to}.${w.input}`

const sameSockets = (a: readonly FlowSocket[], b: readonly FlowSocket[]) =>
    a.length === b.length &&
    a.every((s, i) => s.handle === b[i].handle && s.label === b[i].label && s.type === b[i].type)

/** What the user can do with an item. Only the Plot node (a node with no output) and the outside items must stay. */
function limits({ kind, outputs }: LevelItem): Partial<FlowNode> {
    if (kind === 'outside') return { draggable: false, selectable: false, focusable: false, deletable: false }
    return { deletable: kind === 'group' || outputs.length > 0 }
}

/**
 * The library nodes for a level. A node of `prev` (the same level before) with the same id keeps its view state
 * (selected, measured); a node that is dragged keeps its position. A node of `prev` where nothing changed stays the
 * same object.
 */
export function flowNodes(prev: readonly FlowNode[], level: Level): FlowNode[] {
    const before = new Map(prev.map((n) => [n.id, n]))
    return level.items.map((item) => {
        const { id, kind, name, inputs, outputs } = item
        const p = before.get(id)
        const position = p?.dragging ? p.position : { x: item.x, y: item.y }
        if (
            p &&
            p.position.x === position.x &&
            p.position.y === position.y &&
            p.data.name === name &&
            sameSockets(p.data.inputs, inputs) &&
            sameSockets(p.data.outputs, outputs)
        )
            return p
        return {
            ...p,
            id,
            type: 'graph',
            position,
            data: { kind, name, inputs, outputs },
            ...limits(item),
            ...(kind === 'group' && { ariaLabel: `${name}, group` }),
        }
    })
}

/**
 * The library edges for a level. An edge of `prev` with the same id (the same wire) between the same sockets stays; one
 * whose end is now in a group keeps its selection.
 */
export function flowEdges(prev: readonly Edge[], level: Level): Edge[] {
    const before = new Map(prev.map((e) => [e.id, e]))
    const typeOf = new Map(level.items.flatMap((i) => i.outputs.map((o) => [`${i.id}\0${o.handle}`, o.type])))
    return level.wires.map(({ wire, source, sourceHandle, target, targetHandle }: LevelWire) => {
        const id = edgeId(wire)
        const p = before.get(id)
        if (
            p &&
            p.source === source &&
            p.sourceHandle === sourceHandle &&
            p.target === target &&
            p.targetHandle === targetHandle
        )
            return p
        const className = `wire-${typeOf.get(`${source}\0${sourceHandle}`)}`
        return { ...p, id, source, sourceHandle, target, targetHandle, className }
    })
}

/** The viewport of the library with the size of the editor, and where the free area below the toolbar starts, in px. */
export interface View {
    x: number
    y: number
    zoom: number
    width: number
    height: number
    top: number
}

/** The default of the library, 0.5, cannot fit the 8-node chain of Swirly at the default editor height. */
export const MIN_ZOOM = 0.25

/** The bottom corners that the zoom buttons (left) and the minimap (right) cover, with their margin of 15 px. */
const CORNERS = { height: 95, left: 41, right: 135 }

interface Bounds {
    x: number
    y: number
    right: number
    bottom: number
}

/** Whether a place in the flow is all in view: inside the editor, not under the toolbar or behind another panel. */
export function inView(box: Bounds, view: View): boolean {
    const [left, right] = [box.x, box.right].map((x) => x * view.zoom + view.x)
    const [top, bottom] = [box.y, box.bottom].map((y) => y * view.zoom + view.y)
    // 0.5: a place that was made to fit can be a rounding error outside
    const inCorner =
        bottom > view.height - CORNERS.height + 0.5 &&
        (left < CORNERS.left - 0.5 || right > view.width - CORNERS.right + 0.5)
    return (
        !inCorner && left >= -0.5 && right <= view.width + 0.5 && top >= view.top - 0.5 && bottom <= view.height + 0.5
    )
}

function boundsOf(items: readonly ItemBox[]): Bounds {
    const sizes = items.map((i) => ({ ...itemSize(i), x: i.x, y: i.y }))
    return {
        x: Math.min(...sizes.map((s) => s.x)),
        y: Math.min(...sizes.map((s) => s.y)),
        right: Math.max(...sizes.map((s) => s.x + s.width)),
        bottom: Math.max(...sizes.map((s) => s.y + s.height)),
    }
}

/** What is in the middle of `view` stays there with another zoom. */
function zoomed(view: View, zoom: number): View {
    const [x, y] = [view.width / 2, view.height / 2]
    return {
        ...view,
        x: x - ((x - view.x) / view.zoom) * zoom,
        y: y - ((y - view.y) / view.zoom) * zoom,
        zoom,
    }
}

/**
 * The view with all `items` in view, without a margin and with the largest zoom up to the one of now; null when there
 * is none. The items start at the toolbar: there the corners cover the least of them. A smaller zoom never makes less
 * room there, so the search can halve the range.
 */
function tightView(items: readonly ItemBox[], view: View): View | null {
    const boxes = items.map((i) => boundsOf([i]))
    const topmost = Math.min(...boxes.map((b) => b.y))
    const at = (zoom: number): View | null => {
        const y = view.top - topmost * zoom
        const isLow = (b: Bounds) => b.bottom * zoom + y > view.height - CORNERS.height
        const min = Math.max(...boxes.map((b) => (isLow(b) ? CORNERS.left : 0) - b.x * zoom))
        const max = Math.min(...boxes.map((b) => view.width - (isLow(b) ? CORNERS.right : 0) - b.right * zoom))
        const next = { ...zoomed(view, zoom), y }
        next.x = Math.max(min, Math.min(next.x, max))
        return boxes.every((b) => inView(b, next)) ? next : null
    }
    const now = at(view.zoom)
    if (now) return now
    let best = at(MIN_ZOOM)
    let [low, high] = [MIN_ZOOM, view.zoom]
    // 10 halvings: nearer to the largest zoom than anyone can see
    for (let i = 0; best && i < 10; i++) {
        const zoom = (low + high) / 2
        const next = at(zoom)
        if (next) [best, low] = [next, zoom]
        else high = zoom
    }
    return best
}

/**
 * The view that shows the new items `made`: `view` itself when it does, else the one that keeps the most of `others` in
 * view, with a smaller zoom only when there is no room.
 */
export function revealView(made: readonly ItemBox[], others: readonly ItemBox[], view: View): View {
    const shows = (items: readonly ItemBox[], v: View) => items.every((i) => inView(boundsOf([i]), v))
    if (shows(made, view)) return view
    const { width, height, top } = view
    const all = { left: width * 0.05, right: width * 0.95, bottom: height * 0.95 }
    // the free areas: all below the toolbar, above the corners, and between them
    const areas = [
        all,
        { ...all, bottom: height - CORNERS.height },
        { ...all, left: CORNERS.left, right: width - CORNERS.right },
    ]
    /** The shortest way to a view that has the items in the area, with the largest zoom up to the one of now. */
    const viewOf = (items: readonly ItemBox[], area: typeof all): View => {
        const b = boundsOf(items)
        const fit = Math.min((area.right - area.left) / (b.right - b.x), (area.bottom - top) / (b.bottom - b.y))
        const zoom = Math.max(MIN_ZOOM, Math.min(view.zoom, fit))
        const { x, y } = zoomed(view, zoom)
        return {
            ...view,
            x: Math.max(Math.min(x, area.right - b.right * zoom), area.left - b.x * zoom),
            y: Math.max(Math.min(y, area.bottom - b.bottom * zoom), top - b.y * zoom),
            zoom,
        }
    }
    const seen = others.filter((i) => shows([i], view))
    const kept = (v: View) => seen.filter((i) => shows([i], v)).length
    const views = [[...made, ...seen], made].flatMap((items) => areas.map((area) => viewOf(items, area)))
    const [best] = views.filter((v) => shows(made, v)).sort((a, b) => kept(b) - kept(a) || b.zoom - a.zoom)
    // The areas take all items as one box with margins; with each item on its own there can still be room for all.
    const tight = best && kept(best) === seen.length ? null : tightView([...made, ...seen], view)
    return tight ?? best ?? viewOf(made, all)
}

/** From one column of new nodes to the next: a bit more than the width of an item, one step of a chain. */
const COLUMN_STEP = 220

/**
 * The place for a new node of `type`: the centre of the view, or the first free place below it. When that is out of
 * view, the first one in view in the columns right of it, then left of it, then above it, each from the toolbar down.
 * With no free place in view it is the one below the centre.
 */
export function freeSpot(items: readonly ItemBox[], type: string, view: View): { x: number; y: number } {
    // a sub graph is no node type: its group shows one output, which takes no room
    const { inputs = [], sockets = [], output = null } = getNodeType(type) ?? {}
    const numbers = sockets.map(() => ({ label: '', type: 'number' as const }))
    const box = { inputs: [...inputs, ...numbers], outputs: output === null ? [] : [output] }
    const { width, height } = itemSize(box)
    const below = (x: number, y: number) => ({ x, y: y + roomBelow([{ ...box, x, y }], items) })
    const fits = ({ x, y }: { x: number; y: number }) => inView({ x, y, right: x + width, bottom: y + height }, view)

    // the middle of the node: with its left side there, a column less fits beside it
    const x = (view.width / 2 - view.x) / view.zoom - width / 2
    const first = below(x, (view.height / 2 - view.y) / view.zoom)
    if (fits(first)) return first
    const count = Math.ceil(view.width / 2 / view.zoom / COLUMN_STEP)
    const right = Array.from({ length: count }, (_, i) => i + 1)
    const columns = [...right, ...right.map((n) => -n), 0]
    const top = (view.top - view.y) / view.zoom
    return columns.map((n) => below(x + n * COLUMN_STEP, top)).find(fits) ?? first
}

/**
 * The wire between the real nodes for a library connection or edge of this level. null for an unknown socket, and for
 * a wire that this level would not show: between two outside items, or from a group into itself.
 */
export function wireOf(
    level: Level,
    c: { source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null }
): Wire | null {
    const source = level.items.find((i) => i.id === c.source)
    const target = level.items.find((i) => i.id === c.target)
    const output = source?.outputs.find((o) => o.handle === c.sourceHandle)
    const input = target?.inputs.find((i) => i.handle === c.targetHandle)
    if (!source || !target || !output || !input || source === target) return null
    if (source.kind === 'outside' && target.kind === 'outside') return null
    return { from: output.from, ...input.wire }
}

/**
 * Whether the delete key may delete: the focus is in the editor or on nothing (the body, after a box selection). The
 * library listens on the whole document, so a Backspace on a control elsewhere must not delete a selected node.
 */
export function deleteAllowed(container: Element | null, active: Element | null): boolean {
    return active === null || active === document.body || (container !== null && container.contains(active))
}

import { MAX_NAME, MAX_NODES, nodeName, shownInputs } from './graph'
import { MAX_EXPOSED, MAX_GROUP_DEPTH, MAX_GROUPS, MAX_WIRES } from './limits'
import { getNodeType } from './nodes'
import type { Graph, GraphGroup, GraphNode, NodeLookup, SocketType, Wire } from './types'

// A group is data beside the flat node list: it changes what the editor shows, never the compiled tool.

/** From the content of an open group to the outside items: one step of a chain, more than the width of an item. */
const OUTSIDE_GAP = 220
/** The height that an outside item is given: its title and gap, and each input. */
const OUTSIDE_HEIGHT = 56
const OUTSIDE_INPUT_HEIGHT = 24
/** The size that an item is given when it needs a free place: the largest width in the editor, about its height. */
const ITEM_WIDTH = 200
const ITEM_HEIGHT = 32
const ITEM_ROW_HEIGHT = 22
/** The room below an item that others move away from. */
export const MOVE_GAP = 40

/** The groups that `group` is in, from the outermost, and the group itself; none for null or an unknown group. */
export function groupPath(graph: Graph, group: string | null): GraphGroup[] {
    const path: GraphGroup[] = []
    const find = (id: string | null | undefined) => graph.groups?.find((g) => g.id === id)
    for (let g = find(group); g; g = find(g.parent)) path.unshift(g)
    return path
}

/** Node id → the ids of the groups that it is in, from the innermost. */
function groupsOfNodes(graph: Graph): Map<string, string[]> {
    const paths = new Map(
        (graph.groups ?? []).map((g) => [
            g.id,
            groupPath(graph, g.id)
                .map((x) => x.id)
                .reverse(),
        ])
    )
    return new Map(graph.nodes.map((n) => [n.id, paths.get(n.group ?? '') ?? []]))
}

/** The nodes in `group` and in the groups in it, in node order. */
export function nodesIn(graph: Graph, group: string): string[] {
    const groupsOf = groupsOfNodes(graph)
    return graph.nodes.filter((n) => groupsOf.get(n.id)!.includes(group)).map((n) => n.id)
}

/** The groups that `ids` names, and the groups in them, in group order. */
export function groupsIn(graph: Graph, ids: ReadonlySet<string>): GraphGroup[] {
    return (graph.groups ?? []).filter((g) => groupPath(graph, g.id).some((x) => ids.has(x.id)))
}

/** The graph with these groups; no `groups` when there is none. */
export function withGroups(graph: Graph, groups: GraphGroup[]): Graph {
    const next = { ...graph, groups }
    if (groups.length === 0) delete (next as Graph).groups
    return next
}

const inGroup = (node: GraphNode, group: string | undefined): GraphNode => {
    const next = { ...node, group }
    if (group === undefined) delete next.group
    return next
}
const inParent = (g: GraphGroup, parent: string | undefined): GraphGroup => {
    const next = { ...g, parent }
    if (parent === undefined) delete next.parent
    return next
}

const sameInput = (a: { node: string; input: string }, b: { node: string; input: string }) =>
    a.node === b.node && a.input === b.input

/**
 * The graph with the sockets of `wires` stored on every border that they cross. A full border stores no more: the socket
 * then shows only as long as it has the wire.
 */
export function withBorders(graph: Graph, wires: readonly Wire[]): Graph {
    if (!graph.groups) return graph
    const groupsOf = groupsOfNodes(graph)
    const groups = graph.groups.map((g) => {
        const inputs = [...g.inputs]
        const outputs = [...g.outputs]
        for (const w of wires) {
            const from = groupsOf.get(w.from)!.includes(g.id)
            const to = groupsOf.get(w.to)!.includes(g.id)
            const socket = { node: w.to, input: w.input }
            const isNew = to && !from && !inputs.some((s) => sameInput(s, socket))
            if (isNew && inputs.length < MAX_WIRES) inputs.push(socket)
            if (from && !to && !outputs.includes(w.from)) outputs.push(w.from)
        }
        const same = inputs.length === g.inputs.length && outputs.length === g.outputs.length
        return same ? g : { ...g, inputs, outputs }
    })
    return { ...graph, groups }
}

/** The first `<prefix>1`, `<prefix>2`, … that no node and no group has; `taken` gets it. */
export function freeId(taken: Set<string>, prefix: string): string {
    let n = 1
    while (taken.has(`${prefix}${n}`)) n++
    taken.add(`${prefix}${n}`)
    return `${prefix}${n}`
}
/** `name`, or its first free numbered form: "Grid", "Grid 2", "Grid 3"; `taken` gets it. */
function freeName(taken: Set<string>, name: string): string {
    // at most 4 digits: a very large number does not change when 1 is added
    const [, base, number] = /^(.+) (\d{1,4})$/.exec(name) ?? [undefined, name, '1']
    let free = name
    for (let n = Number(number) + 1; taken.has(free); n++) {
        free = `${base.slice(0, MAX_NAME - ` ${n}`.length).trimEnd()} ${n}`
    }
    taken.add(free)
    return free
}

export const idsOf = (graph: Graph) => new Set([...graph.nodes, ...(graph.groups ?? [])].map((x) => x.id))

/**
 * What has no room for an edit; `depth`: groups in groups, `sockets`: the border of a group. The function that finds it
 * for an edit gives null when there is room, and when the edit is refused at any size of the graph.
 */
export type Limit = 'nodes' | 'wires' | 'pins' | 'groups' | 'depth' | 'sockets'

/** The nodes and groups `ids`, when they can be one group: all of one level, and no output node. */
function groupable(graph: Graph, ids: readonly string[], types: NodeLookup) {
    const items = new Set(ids)
    const nodes = graph.nodes.filter((n) => items.has(n.id))
    const inner = (graph.groups ?? []).filter((g) => items.has(g.id))
    const all = [...nodes, ...inner]
    if (all.length === 0 || all.length < items.size) return null
    if (nodes.some((n) => types(n.type)?.output === null)) return null
    const levels = new Set([...nodes.map((n) => n.group), ...inner.map((g) => g.parent)])
    if (levels.size > 1) return null
    const [parent] = levels
    return { items, all, parent }
}

/** The limit that stops `groupItems`. */
export function groupLimit(graph: Graph, ids: readonly string[], types: NodeLookup = getNodeType): Limit | null {
    const found = groupable(graph, ids, types)
    if (!found) return null
    if ((graph.groups?.length ?? 0) >= MAX_GROUPS) return 'groups'
    const deepest = Math.max(
        groupPath(graph, found.parent ?? null).length,
        ...groupsIn(graph, found.items).map((g) => groupPath(graph, g.id).length)
    )
    return deepest >= MAX_GROUP_DEPTH ? 'depth' : null
}

/**
 * The graph with the nodes and groups `ids`, all of one level, in a new group. The graph itself for no item, an
 * unknown one, the output node, items of several levels, too many groups or too deep a nesting.
 */
export function groupItems(graph: Graph, ids: readonly string[], types: NodeLookup = getNodeType): Graph {
    const found = groupable(graph, ids, types)
    if (!found || groupLimit(graph, ids, types)) return graph
    const { items, all, parent } = found
    const groups = graph.groups ?? []

    const id = freeId(idsOf(graph), 'g')
    const name = freeName(new Set(groups.map((g) => g.name)), 'Group')
    // divided first: the sum of far positions can be infinite
    const mean = (axis: 'x' | 'y') => all.reduce((sum, item) => sum + item[axis] / all.length, 0)
    const group: GraphGroup = { id, name, x: mean('x'), y: mean('y'), inputs: [], outputs: [] }
    const next: Graph = {
        ...graph,
        nodes: graph.nodes.map((n) => (items.has(n.id) ? inGroup(n, id) : n)),
        groups: [...groups.map((g) => (items.has(g.id) ? inParent(g, id) : g)), inParent(group, parent)],
    }
    // only the new border changes
    const stored = withBorders(next, graph.wires).groups!
    return { ...next, groups: [...next.groups!.slice(0, -1), stored[stored.length - 1]] }
}

/**
 * The graph without the group `id`: its content goes to the parent, at its own positions. When it would cover other
 * items there, it moves down as a block until it is free.
 */
export function ungroup(graph: Graph, id: string, types: NodeLookup = getNodeType): Graph {
    const group = graph.groups?.find((g) => g.id === id)
    if (!group) return graph
    const content = new Set([
        ...graph.nodes.filter((n) => n.group === id).map((n) => n.id),
        ...graph.groups!.filter((g) => g.parent === id).map((g) => g.id),
    ])
    const nodes = graph.nodes.map((n) => (content.has(n.id) ? inGroup(n, group.parent) : n))
    const groups = graph.groups!.filter((g) => g !== group)
    const next = withGroups(
        { ...graph, nodes },
        groups.map((g) => (content.has(g.id) ? inParent(g, group.parent) : g))
    )
    return movedClear(next, group.parent, content, types)
}

/** The graph with the items `ids` of one level moved down as a block, when they cover other items there. */
function movedClear(graph: Graph, level: string | undefined, ids: ReadonlySet<string>, types: NodeLookup): Graph {
    const items = levelOf(graph, level ?? null, types).items.filter((i) => i.kind !== 'outside')
    const down = roomBelow(
        items.filter((i) => ids.has(i.id)),
        items.filter((i) => !ids.has(i.id))
    )
    if (down === 0) return graph
    const lower = <T extends { id: string; y: number }>(x: T): T => (ids.has(x.id) ? { ...x, y: x.y + down } : x)
    return withGroups({ ...graph, nodes: graph.nodes.map(lower) }, (graph.groups ?? []).map(lower))
}

/** The name of each socket type in the UI. */
export const socketNames: Record<SocketType, string> = {
    art: 'Art',
    shapes: 'Shapes',
    field: 'Field',
    points: 'Points',
    number: 'Number',
}

/** What the place of an item needs: where it is and which sockets it shows. */
export interface ItemBox {
    x: number
    y: number
    inputs: readonly { label: string; type: SocketType }[]
    outputs: readonly unknown[]
}

/**
 * Whether the inputs of an item have a row each, with a label. A single one is beside the name when its label only says
 * its type; a number always has a row: only its label says which param it sets.
 */
export const hasInputRows = (inputs: ItemBox['inputs']) =>
    inputs.length > 1 || inputs.some((i) => i.type === 'number' || i.label !== socketNames[i.type])

/** About the size that the editor draws an item with. */
export function itemSize({ inputs, outputs }: Pick<ItemBox, 'inputs' | 'outputs'>): { width: number; height: number } {
    // one output is beside the name, several have a row each
    const rows = (hasInputRows(inputs) ? inputs.length : 0) + (outputs.length > 1 ? outputs.length : 0)
    return { width: ITEM_WIDTH, height: ITEM_HEIGHT + ITEM_ROW_HEIGHT * rows }
}

/** How far `block` moves down until it covers none of `others`; 0 when it covers none now. */
export function roomBelow(block: readonly ItemBox[], others: readonly ItemBox[]): number {
    const height = (i: ItemBox) => itemSize(i).height
    const freeFrom = (gap: number) => {
        // each pair forbids the moves between `from` and `to`
        const forbidden = block
            .flatMap((b) =>
                others
                    .filter((o) => Math.abs(o.x - b.x) < ITEM_WIDTH)
                    .map((o) => ({ from: o.y - height(b) - gap - b.y, to: o.y + height(o) + gap - b.y }))
            )
            .sort((a, b) => a.from - b.from)
        let down = 0
        for (const { from, to } of forbidden) if (from < down && down < to) down = to
        return down
    }
    return freeFrom(0) === 0 ? 0 : freeFrom(MOVE_GAP)
}

/** The graph with another group name, cut to 40 characters; the graph itself for an empty or the same name. */
export function renameGroup(graph: Graph, id: string, name: string): Graph {
    const next = name.trim().slice(0, MAX_NAME).trimEnd()
    const group = graph.groups?.find((g) => g.id === id)
    if (!group || next === '' || next === group.name) return graph
    return { ...graph, groups: graph.groups!.map((g) => (g === group ? { ...g, name: next } : g)) }
}

/** The limit that stops `showOnGroup` for a socket that the border of `group` does not store yet. */
export function borderLimit(graph: Graph, group: string, socket: { node: string; input?: string }): Limit | null {
    const { node, input } = socket
    if (input === undefined) return null
    const inputs = graph.groups?.find((g) => g.id === group)?.inputs ?? []
    return inputs.length >= MAX_WIRES && !inputs.some((s) => sameInput(s, { node, input })) ? 'sockets' : null
}

/**
 * The graph with a socket (`input`, or the output when absent) stored on the border of `group` or taken away. The node
 * is in `group` itself, or the socket already shows on the border of the group in `group` that the node is in. The
 * graph itself for any other socket (also of a param whose socket does not show), for an input on a full border, and
 * for hiding a socket whose wire crosses the border.
 */
export function showOnGroup(
    graph: Graph,
    group: string,
    socket: { node: string; input?: string },
    on: boolean,
    types: NodeLookup = getNodeType
): Graph {
    const { node: id, input } = socket
    const node = graph.nodes.find((n) => n.id === id)
    const type = node && types(node.type)
    const real =
        input === undefined
            ? !!type && type.output !== null
            : shownInputs(graph, types)
                  .get(id)
                  ?.some((i) => i.key === input)
    const groupsOf = groupsOfNodes(graph)
    const path = groupsOf.get(id) ?? []
    const level = path.indexOf(group)
    if (!real || level < 0) return graph

    const target = graph.groups!.find((g) => g.id === group)!
    const isStored = (g: GraphGroup) =>
        input === undefined ? g.outputs.includes(id) : g.inputs.some((s) => sameInput(s, { node: id, input }))
    const isWired = (border: string) =>
        graph.wires.some((w) =>
            input === undefined
                ? w.from === id && !groupsOf.get(w.to)!.includes(border)
                : w.to === id && w.input === input && !groupsOf.get(w.from)!.includes(border)
        )
    if (isStored(target) === on) return graph
    if (!on && isWired(group)) return graph
    if (on && borderLimit(graph, group, socket)) return graph
    if (on && level > 0) {
        const inner = path[level - 1]
        if (!isStored(graph.groups!.find((g) => g.id === inner)!) && !isWired(inner)) return graph
    }
    const next = { ...target }
    if (input === undefined) next.outputs = on ? [...target.outputs, id] : target.outputs.filter((o) => o !== id)
    else {
        const entry = { node: id, input }
        next.inputs = on ? [...target.inputs, entry] : target.inputs.filter((s) => !sameInput(s, entry))
    }
    return { ...graph, groups: graph.groups!.map((g) => (g === target ? next : g)) }
}

/** What `duplicateItems` copies: the groups and nodes `ids` and their content, not the output node. */
function copiedItems(graph: Graph, ids: readonly string[], types: NodeLookup) {
    const items = new Set(ids)
    const groups = groupsIn(graph, items)
    const copied = new Set(groups.map((g) => g.id))
    const nodes = graph.nodes.filter(
        (n) => (items.has(n.id) || copied.has(n.group ?? '')) && types(n.type)?.output !== null
    )
    return { groups, copied, nodes }
}

/** The limit that stops `duplicateItems`. */
export function duplicateLimit(graph: Graph, ids: readonly string[], types: NodeLookup = getNodeType): Limit | null {
    const { groups, nodes } = copiedItems(graph, ids, types)
    if (nodes.length + groups.length === 0) return null
    const copied = new Set(nodes.map((n) => n.id))
    if (graph.nodes.length + nodes.length > MAX_NODES) return 'nodes'
    if ((graph.groups?.length ?? 0) + groups.length > MAX_GROUPS) return 'groups'
    if (graph.wires.length + graph.wires.filter((w) => copied.has(w.to)).length > MAX_WIRES) return 'wires'
    const pins = graph.exposed.filter((e) => copied.has(e.slice(0, e.indexOf('.'))))
    return graph.exposed.length + pins.length > MAX_EXPOSED ? 'pins' : null
}

/**
 * The graph with copies of the nodes and groups `ids`, with their content, values, pins and labels, the wires between
 * them and the wires that come in from outside. The items are of one level; the copies go below them, to a free
 * place. A copied group gets a free name. The output node is not copied. The graph itself when there is
 * nothing to copy or no room.
 */
export function duplicateItems(graph: Graph, ids: readonly string[], types: NodeLookup = getNodeType): Graph {
    const { groups, copied, nodes } = copiedItems(graph, ids, types)
    if (nodes.length + groups.length === 0 || duplicateLimit(graph, ids, types)) return graph

    const taken = idsOf(graph)
    const newId = new Map<string, string>()
    for (const n of nodes) newId.set(n.id, freeId(taken, 'n'))
    for (const g of groups) newId.set(g.id, freeId(taken, 'g'))
    /** The copy of an item, or the item itself when it is not copied. */
    const to = (id: string) => newId.get(id) ?? id
    const wires = graph.wires
        .filter((w) => newId.has(w.to))
        .map((w) => ({ from: to(w.from), to: to(w.to), input: w.input }))
    const exposed = graph.exposed.flatMap((e) => {
        const dot = e.indexOf('.')
        const id = newId.get(e.slice(0, dot))
        return id === undefined ? [] : [id + e.slice(dot)]
    })
    const next: Graph = {
        ...graph,
        nodes: [
            ...graph.nodes,
            ...nodes.map((n) => inGroup({ ...n, id: to(n.id), params: { ...n.params } }, n.group && to(n.group))),
        ],
        wires: [...graph.wires, ...wires],
        exposed: [...graph.exposed, ...exposed],
    }
    // the copies that show on the level: not the content of a copied group
    const top = [
        ...nodes.map((n) => ({ id: n.id, level: n.group })),
        ...groups.map((g) => ({ id: g.id, level: g.parent })),
    ].filter((i) => !copied.has(i.level ?? ''))
    // each copy is on its original now: this always moves them
    const placed = (g: Graph) => movedClear(g, top[0].level, new Set(top.map((i) => to(i.id))), types)
    if (groups.length === 0) return placed(withBorders(next, wires))
    const names = new Set(graph.groups!.map((g) => g.name))
    const copies = groups.map((g) => {
        const copy = {
            ...g,
            id: to(g.id),
            name: freeName(names, g.name),
            inputs: g.inputs.map((s) => ({ node: to(s.node), input: s.input })),
            outputs: g.outputs.map(to),
        }
        return inParent(copy, g.parent && to(g.parent))
    })
    return placed(withBorders({ ...next, groups: [...graph.groups!, ...copies] }, wires))
}

export interface LevelItem {
    /** Node id, group id, or `out:<node id>` for a node outside that is wired to this level. */
    id: string
    kind: 'node' | 'group' | 'outside'
    name: string
    x: number
    y: number
    /** `wire`: the socket of the real node. */
    inputs: { handle: string; label: string; type: SocketType; wire: { to: string; input: string } }[]
    outputs: { handle: string; label: string; type: SocketType; from: string }[]
}
export interface LevelWire {
    wire: Wire
    source: string
    sourceHandle: string
    target: string
    targetHandle: string
}

/**
 * What the editor shows for the open group; null: the top level. An unknown group gives the top level. `labelOf`: the
 * label of a number socket; absent: the one of the node type.
 */
export function levelOf(
    graph: Graph,
    open: string | null,
    types: NodeLookup = getNodeType,
    labelOf?: (node: string, key: string) => string
): { items: LevelItem[]; wires: LevelWire[] } {
    const groups = graph.groups ?? []
    const level = groups.some((g) => g.id === open) ? open! : undefined
    const groupsOf = groupsOfNodes(graph)
    const nodeOf = new Map(graph.nodes.map((n) => [n.id, n]))
    /** The item that shows a node here. */
    const itemOf = (id: string): Pick<LevelItem, 'id' | 'kind'> => {
        const path = groupsOf.get(id)!
        const at = level === undefined ? path.length : path.indexOf(level)
        if (at < 0) return { id: `out:${id}`, kind: 'outside' }
        return at === 0 ? { id, kind: 'node' } : { id: path[at - 1], kind: 'group' }
    }

    const wires: LevelWire[] = []
    /** The sockets of wires by item, for groups and outside items: the wired inputs and the nodes of wired outputs. */
    const wired = new Map<string, { inputs: { node: string; input: string }[]; outputs: Set<string> }>()
    const wiredOf = (item: string) => {
        if (!wired.has(item)) wired.set(item, { inputs: [], outputs: new Set() })
        return wired.get(item)!
    }
    for (const w of graph.wires) {
        const source = itemOf(w.from)
        const target = itemOf(w.to)
        if (source.id === target.id || (source.kind === 'outside' && target.kind === 'outside')) continue
        wiredOf(source.id).outputs.add(w.from)
        wiredOf(target.id).inputs.push({ node: w.to, input: w.input })
        wires.push({
            wire: w,
            source: source.id,
            sourceHandle: source.kind === 'group' ? w.from : 'out',
            target: target.id,
            targetHandle: target.kind === 'group' ? `${w.to}.${w.input}` : w.input,
        })
    }

    const typeOf = (id: string) => types(nodeOf.get(id)!.type)
    const shown = shownInputs(graph, types)
    const inputsOf = (id: string) =>
        shown.get(id)!.map(({ key, label, type }) => ({
            handle: key,
            label: (type === 'number' && labelOf?.(id, key)) || label,
            type,
            wire: { to: id, input: key },
        }))
    const outputsOf = (id: string) => {
        const type = typeOf(id)?.output
        return type ? [{ handle: 'out', label: 'Output', type, from: id }] : []
    }

    const items: LevelItem[] = graph.nodes
        .filter((n) => n.group === level)
        .map((n) => ({
            id: n.id,
            kind: 'node',
            name: nodeName(graph, n.id, types),
            x: n.x,
            y: n.y,
            inputs: inputsOf(n.id),
            outputs: outputsOf(n.id),
        }))
    for (const g of groups) {
        if (g.parent !== level) continue
        const crossing = wiredOf(g.id)
        const free = crossing.inputs.filter((s) => !g.inputs.some((x) => sameInput(x, s)))
        items.push({
            id: g.id,
            kind: 'group',
            name: g.name,
            x: g.x,
            y: g.y,
            inputs: [...g.inputs, ...free].flatMap((s) =>
                inputsOf(s.node)
                    .filter((i) => i.handle === s.input)
                    .map((i) => ({
                        ...i,
                        handle: `${s.node}.${s.input}`,
                        // the editor cuts the end of a long label: the node is the less important part
                        label: `${i.label} · ${nodeName(graph, s.node, types)}`,
                    }))
            ),
            outputs: [...new Set([...g.outputs, ...crossing.outputs])].flatMap((id) =>
                outputsOf(id).map((o) => ({ ...o, handle: id, label: nodeName(graph, id, types) }))
            ),
        })
    }

    // The outside items in node order: sources left of the content, targets right of it, from its top down.
    const xs = items.map((i) => i.x)
    const top = Math.min(...items.map((i) => i.y))
    const next = { left: top, right: top }
    for (const n of graph.nodes) {
        const used = wired.get(`out:${n.id}`)
        if (!used) continue
        const side = used.outputs.size > 0 ? 'left' : 'right'
        const inputs = inputsOf(n.id).filter((i) => used.inputs.some((s) => s.input === i.handle))
        items.push({
            id: `out:${n.id}`,
            kind: 'outside',
            name: nodeName(graph, n.id, types),
            x: side === 'left' ? Math.min(...xs) - OUTSIDE_GAP : Math.max(...xs) + OUTSIDE_GAP,
            y: next[side],
            inputs,
            outputs: used.outputs.size > 0 ? outputsOf(n.id) : [],
        })
        next[side] += OUTSIDE_HEIGHT + OUTSIDE_INPUT_HEIGHT * Math.max(1, inputs.length)
    }
    return { items, wires }
}

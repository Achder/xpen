import type { ParamSchema } from '../define'
import { MAX_NODES, nodeName } from './graph'
import { groupPath, levelOf, nodesIn } from './groups'
import { getNodeType } from './nodes'
import { coreSplits, subGraphs } from './splits'
import type { CompiledTool, Graph, NodeLookup } from './types'
import { toolOf } from './values'

export { nodeName }

const MAX_MISSING = 5
const MAX_TYPE_LENGTH = 40

/**
 * `keys` with those of each sub graph (`subGraphs`) in the order of the old node, in the places that they have in the
 * list; the other keys stay where they are. A copy has other ids, so the parts are found by their wires, from the
 * output node up. A part that no wire leads to is the only free node of its type in the group of the output node, when
 * no other sub graph there lacks it too; a node that feeds a part of another sub graph is not free. A part that is not
 * found is left out.
 */
function inSubGraphOrder(keys: string[], graph: Graph, { flatKey }: CompiledTool): string[] {
    const typeOf = new Map(graph.nodes.map((n) => [n.id, n.type]))
    const sourceOf = new Map(graph.wires.map((w) => [`${w.to}.${w.input}`, w.from]))
    const targetsOf = new Map(graph.nodes.map((n) => [n.id, [] as string[]]))
    for (const w of graph.wires) targetsOf.get(w.from)!.push(w.to)
    const placeOf = new Map(keys.map((flat, i) => [flat, i]))
    const found = graph.nodes.flatMap(({ id, type, group }) =>
        [...subGraphs.values()]
            .filter((sub) => sub.nodes.some((n) => n.suffix === '' && n.type === type))
            .map((sub) => ({
                group,
                moved: sub.keys,
                // the wires are listed from the sources down
                steps: [...sub.wires].reverse().map((w) => ({
                    ...w,
                    type: sub.nodes.find((n) => n.suffix === w.from)!.type,
                })),
                /** Suffix → node id. */
                parts: new Map([['', id]]),
            }))
    )
    type Found = (typeof found)[number]
    /** Node id → the sub graph that it is a part of. */
    const partOf = new Map<string, Found>()
    for (const sub of found) partOf.set(sub.parts.get('')!, sub)
    /** Finds the parts of all sub graphs by wire, and where no wire leads to one, with `free`. */
    const findParts = (free: (type: string, sub: Found) => string | undefined) => {
        for (const sub of found) {
            const { steps, parts } = sub
            for (const { from, to, input, type } of steps) {
                if (parts.has(from)) continue
                const source = parts.has(to) ? sourceOf.get(`${parts.get(to)}.${input}`) : undefined
                const id = source !== undefined && typeOf.get(source) === type ? source : free(type, sub)
                if (id === undefined || partOf.has(id)) continue
                partOf.set(id, sub)
                parts.set(from, id)
            }
        }
    }
    // first the wires of all: a node that one of them leads to is not free
    findParts(() => undefined)
    findParts((type, sub) => {
        const lacking = found.filter(
            (f) => f.group === sub.group && f.steps.some((s) => s.type === type && !f.parts.has(s.from))
        )
        if (lacking.length !== 1) return undefined
        const free = graph.nodes.filter(
            (n) =>
                n.type === type &&
                n.group === sub.group &&
                !partOf.has(n.id) &&
                targetsOf.get(n.id)!.every((to) => (partOf.get(to) ?? sub) === sub)
        )
        return free.length === 1 ? free[0].id : undefined
    })

    const out = [...keys]
    for (const { moved, parts } of found) {
        const ordered = Object.values(moved)
            .filter((to) => parts.has(to.suffix))
            .map((to) => flatKey(parts.get(to.suffix)!, to.key))
            .filter((flat) => placeOf.has(flat))
        const places = ordered.map((flat) => placeOf.get(flat)!).sort((a, b) => a - b)
        ordered.forEach((flat, i) => (out[places[i]] = flat))
    }
    return out
}

/**
 * The params the panel shows, with flat keys, in the order of the tool (`inSubGraphOrder`): the exposed ones, all of
 * one selected node, or the exposed ones in a selected group.
 */
export function panelSchema(graph: Graph, selected: string | null): ParamSchema {
    const tool = toolOf(graph)
    const { owners } = tool
    const all = selected !== null && graph.nodes.some((n) => n.id === selected)
    // a node alone shows its params also when nothing uses its output
    const params = all ? tool.nodeParams : tool.params
    const inside =
        selected !== null && graph.groups?.some((g) => g.id === selected) ? new Set(nodesIn(graph, selected)) : null
    const exposed = new Set(graph.exposed)
    const shown = Object.keys(params).filter((flat) => {
        const { node, key } = owners[flat]
        return all ? node === selected : (!inside || inside.has(node)) && exposed.has(`${node}.${key}`)
    })
    // one node alone keeps its own order
    const keys = all ? shown : inSubGraphOrder(shown, graph, tool)
    // A node gets its name in all its sections when another node of its type shows params, or when it is a source (no
    // inputs) and another source shows params: sources share sections and labels ("Background", "Bg Angle"). A number
    // node is no source: it has a section of its own. A section alone gets the name when another node shows a param with
    // the same section and label.
    // The nodes of an outermost group count as one source, and the name is the one of the group. Two of its nodes that
    // share a type or a label get their own names.
    const typeOf = new Map(graph.nodes.map((n) => [n.id, n.type]))
    /** Node id → its outermost group, else the node itself. */
    const unitOf = new Map(graph.nodes.map((n) => [n.id, groupPath(graph, n.group ?? null)[0]?.id ?? n.id]))
    const sourceUnits = new Set(
        graph.nodes
            .filter((n) => {
                const type = getNodeType(n.type)
                return type?.inputs.length === 0 && type.output !== 'number'
            })
            .map((n) => unitOf.get(n.id)!)
    )
    const shownOf = new Map<string, Set<string>>()
    const shownSources = new Set<string>()
    const sectionOf = (flat: string) => params[flat].section ?? 'Parameters'
    const labelOf = (flat: string) => `${sectionOf(flat)}\0${params[flat].label}`
    const nodesOfLabel = new Map<string, Set<string>>()
    for (const flat of keys) {
        const id = owners[flat].node
        const type = typeOf.get(id)!
        shownOf.set(type, (shownOf.get(type) ?? new Set()).add(id))
        if (sourceUnits.has(unitOf.get(id)!)) shownSources.add(unitOf.get(id)!)
        nodesOfLabel.set(labelOf(flat), (nodesOfLabel.get(labelOf(flat)) ?? new Set()).add(id))
    }
    /** What `<node id>\0<section>` is named after because of a label that another node shows too: a node or group id. */
    const clashing = new Map<string, string>()
    /** The id that names `id` apart from `others`: the node in one group with them, else its group; undefined: none. */
    const nameOf = (id: string, others: Set<string>) => {
        const units = [...others].filter((other) => other !== id).map((other) => unitOf.get(other)!)
        if (units.length === 0) return undefined
        return units.includes(unitOf.get(id)!) ? id : unitOf.get(id)!
    }
    for (const flat of keys) {
        const { node: id } = owners[flat]
        const at = `${id}\0${sectionOf(flat)}`
        const name = nameOf(id, nodesOfLabel.get(labelOf(flat))!)
        if (name !== undefined && clashing.get(at) !== id) clashing.set(at, name)
    }
    const out: ParamSchema = {}
    for (const flat of keys) {
        const { node: id } = owners[flat]
        const unit = unitOf.get(id)!
        const names = [
            nameOf(id, shownOf.get(typeOf.get(id)!)!),
            clashing.get(`${id}\0${sectionOf(flat)}`),
            shownSources.has(unit) && shownSources.size > 1 ? unit : undefined,
        ]
        // the name of the node says more than the one of its group
        const name = names.includes(id) ? id : names.find((n) => n !== undefined)
        out[flat] =
            name === undefined
                ? params[flat]
                : { ...params[flat], section: `${sectionOf(flat)} · ${nodeName(graph, name)}` }
    }
    return out
}

/** What the editor shows for the open group (see `levelOf`): the socket of a param has the label that the panel shows. */
export function editorLevel(graph: Graph, open: string | null): ReturnType<typeof levelOf> {
    const { params, flatKey } = toolOf(graph)
    return levelOf(graph, open, getNodeType, (node, key) => params[flatKey(node, key)].label)
}

/** `<nodeId>.<paramKey>` of a flat key of the graph's tool; null: no such key. */
export function exposedKey(graph: Graph, flatKey: string): string | null {
    const { owners } = toolOf(graph)
    return Object.hasOwn(owners, flatKey) ? `${owners[flatKey].node}.${owners[flatKey].key}` : null
}

/**
 * The node types of a stored graph that this build does not have, not counting old types that are replaced: at most
 * 5, each cut to 40 characters.
 */
export function missingNodeTypes(raw: unknown, types: NodeLookup = getNodeType): string[] {
    if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { nodes?: unknown }).nodes)) return []
    const missing = new Set<string>()
    for (const node of (raw as { nodes: unknown[] }).nodes.slice(0, MAX_NODES)) {
        const type = typeof node === 'object' && node !== null ? (node as { type?: unknown }).type : undefined
        if (typeof type === 'string' && !types(type) && !coreSplits.has(type) && !subGraphs.has(type))
            missing.add(type.slice(0, MAX_TYPE_LENGTH))
        if (missing.size >= MAX_MISSING) break
    }
    return [...missing]
}

import type { ParamSchema } from '../define'
import { MAX_NODES, nodeName } from './graph'
import { groupPath, levelOf, nodesIn } from './groups'
import { getNodeType } from './nodes'
import { coreSplits, subGraphs } from './splits'
import type { CompiledTool, Graph, NodeLookup, Wire } from './types'
import { toolOf } from './values'

export { nodeName }

const MAX_MISSING = 5
const MAX_TYPE_LENGTH = 40

/**
 * Node type → id of the nodes next to the one at `at` that stand in the order of `types`, in one group: a deleted one
 * leaves no gap.
 */
function runAt(nodes: Graph['nodes'], at: number, types: string[]): Map<string, string> {
    const run = new Map<string, string>()
    for (const step of [1, -1]) {
        let place = types.indexOf(nodes[at].type)
        for (let i = at + step; nodes[i] !== undefined && nodes[i].group === nodes[at].group; i += step) {
            const next = types.indexOf(nodes[i].type)
            if (next < 0 || (next - place) * step <= 0) break
            place = next
            run.set(nodes[i].type, nodes[i].id)
        }
    }
    return run
}

/**
 * `keys` with those of each sub graph (`subGraphs`) in the order of the old node, in the places that they have in the
 * list; the other keys stay where they are. A copy has other ids, so the parts are found by their wires, from the
 * output node up, also through other nodes; a part that no wire leads to by its run (see `runOf`). A part that is not
 * found is left out.
 */
function inSubGraphOrder(keys: string[], graph: Graph, { flatKey }: CompiledTool): string[] {
    const typeOf = new Map(graph.nodes.map((n) => [n.id, n.type]))
    const wiresTo = new Map(graph.nodes.map((n) => [n.id, [] as Wire[]]))
    const targetsOf = new Map(graph.nodes.map((n) => [n.id, [] as string[]]))
    for (const w of graph.wires) {
        wiresTo.get(w.to)!.push(w)
        targetsOf.get(w.from)!.push(w.to)
    }
    const placeOf = new Map(keys.map((flat, i) => [flat, i]))
    const found = graph.nodes.flatMap(({ id, type }, at) =>
        [...subGraphs.values()]
            .filter((sub) => sub.nodes.some((n) => n.suffix === '' && n.type === type))
            .map((sub) => ({
                moved: sub.keys,
                // the wires are listed from the sources down
                steps: [...sub.wires].reverse().map((w) => ({
                    ...w,
                    type: sub.nodes.find((n) => n.suffix === w.from)!.type,
                })),
                /** Suffix → node id. */
                parts: new Map([['', id]]),
                /** Node type → the node of the run of the output node (see `runOf`). */
                run: runAt(
                    graph.nodes,
                    at,
                    sub.nodes.map((n) => n.type)
                ),
            }))
    )
    type Found = (typeof found)[number]
    type Step = Found['steps'][number]
    /** Node id → the sub graph that it is a part of. */
    const partOf = new Map<string, Found>()
    for (const sub of found) partOf.set(sub.parts.get('')!, sub)
    /**
     * Node id → the sub graph in whose run it stands: the nodes of a sub graph are added one after the other, also those
     * of a copy. A node added by hand can stand in a run too, so a run is only a guess and a wire wins over it.
     */
    const runOf = new Map(found.flatMap((sub) => [...sub.run.values()].map((id) => [id, sub] as const)))

    /**
     * The nearest node of the type of a part above the part that it feeds; when that one is deleted, above the next. Not
     * through parts of other sub graphs, and not through a node in the run of another one while the own run has such a
     * node. `shared` false: through no node in the run of another one.
     */
    const byWire = (sub: Found, step: Step, shared: boolean) => {
        let { to, input } = step
        while (!sub.parts.has(to)) {
            const missing = sub.steps.find((s) => s.from === to)!
            // it is there without its wire: nothing says what is above it
            if (sub.run.has(missing.type)) return undefined
            ;({ to, input } = missing)
        }
        const canHave = (id: string) => {
            if ((partOf.get(id) ?? sub) !== sub) return false
            return (runOf.get(id) ?? sub) === sub || (shared && !sub.run.has(typeOf.get(id)!))
        }
        const wires = wiresTo.get(sub.parts.get(to)!)!.filter((w) => w.input === input)
        const seen = new Set(wires.map((w) => w.from))
        // a Set also gives what is added while it is read: nearest first
        for (const id of seen) {
            if (!canHave(id)) continue
            if (typeOf.get(id) === step.type) return id
            for (const w of wiresTo.get(id)!) seen.add(w.from)
        }
        return undefined
    }
    /** The node in the own run, when it is no part and feeds no part of another sub graph. */
    const byRun = (sub: Found, { type }: Step) => {
        const id = sub.run.get(type)
        if (id === undefined) return undefined
        return [id, ...targetsOf.get(id)!].every((at) => (partOf.get(at) ?? sub) === sub) ? id : undefined
    }
    // First the wires of all. A node that feeds two sub graphs goes with the one in whose run it stands.
    const ways = [
        (sub: Found, step: Step) => byWire(sub, step, false),
        (sub: Found, step: Step) => byWire(sub, step, true),
        (sub: Found, step: Step) => byWire(sub, step, true) ?? byRun(sub, step),
    ]
    for (const way of ways) {
        for (const sub of found) {
            for (const step of sub.steps) {
                const id = sub.parts.has(step.from) ? undefined : way(sub, step)
                if (id === undefined) continue
                partOf.set(id, sub)
                sub.parts.set(step.from, id)
            }
        }
    }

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

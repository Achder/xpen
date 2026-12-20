import type { Geometry } from '@xpen/vector/geometry'
import type { Size, VectorTarget } from '@xpen/vector/types'
import type {
    CanvasGesture,
    GestureAxis,
    ParamSchema,
    ParamSpec,
    ParamValue,
    ToolContext,
    ToolMessage,
} from '../define'
import { checkStructure, structureKey } from './graph'
import { getNodeType } from './nodes'
import type { CompiledTool, Draw, GraphStructure, NodeLookup, NodeOptions, NodeType } from './types'

type Values = Record<string, ParamValue>
type Data = Record<string, unknown> | undefined

/**
 * The tool that a graph structure stands for: one flat param schema for all nodes, evaluated from the output node.
 * Throws when the structure is not valid.
 */
export function compileGraph(
    structure: GraphStructure,
    types: NodeLookup = getNodeType,
    opts: { id?: string; name?: string } = {}
): CompiledTool {
    const problem = checkStructure(structure, types)
    if (problem !== null) throw new Error(problem)

    const typeOf = new Map(structure.nodes.map((n) => [n.id, types(n.type)!] as const))
    const node = (id: string): NodeType<any, any> => typeOf.get(id)!
    const outId = structure.nodes.find((n) => node(n.id).output === null)!.id
    /** The node wired to each input of a node, in declared input order; undefined: no wire. */
    const inputsOf = new Map(
        structure.nodes.map((n) => [
            n.id,
            node(n.id).inputs.map((i) => ({
                key: i.key,
                from: structure.wires.find((w) => w.to === n.id && w.input === i.key)?.from,
            })),
        ])
    )

    // Flat keys: the first node with a key keeps it bare; a later one gets `<nodeId>.<key>`.
    const owners: Record<string, { node: string; key: string }> = {}
    const flatKeys = new Map<string, Map<string, string>>()
    for (const { id } of structure.nodes) {
        const keys = new Map<string, string>()
        for (const key of Object.keys(node(id).params)) {
            const flat = Object.hasOwn(owners, key) ? `${id}.${key}` : key
            owners[flat] = { node: id, key }
            keys.set(key, flat)
        }
        flatKeys.set(id, keys)
    }
    const flatKey = (id: string, key: string): string => {
        const flat = flatKeys.get(id)?.get(key)
        if (flat === undefined) throw new Error(`Unknown param: ${id}.${key}`)
        return flat
    }
    const penModeKey = flatKeys.get(outId)!.get('penMode')
    /** The flat key a node's param reads; `penMode` is the output node's. */
    const depKey = (id: string, key: string) => (key === 'penMode' ? penModeKey : flatKey(id, key))

    // A node's local values: its own values plus the pen mode of the output node, built one time per values object.
    // They are kept per values object: a caller must not change a values object after its first use.
    const locals = new WeakMap<object, Map<string, Values>>()
    const local = (P: Values, id: string): any => {
        let byNode = locals.get(P)
        if (!byNode) locals.set(P, (byNode = new Map()))
        let values = byNode.get(id)
        if (!values) {
            values = {}
            for (const [key, flat] of flatKeys.get(id)!) values[key] = P[flat]
            values.penMode = (penModeKey === undefined ? undefined : P[penModeKey]) as ParamValue
            byNode.set(id, values)
        }
        return values
    }

    const params: ParamSchema = {}
    for (const [flat, { node: id, key }] of Object.entries(owners)) params[flat] = flatSpec(node(id).params[key], id)
    function flatSpec(spec: ParamSpec, id: string): ParamSpec {
        const out = { ...spec }
        if (out.kind === 'number' && out.tint) out.tint = out.tint.map((k) => flatKey(id, k))
        if (out.kind === 'number' && out.pair) out.pair = { ...out.pair, y: flatKey(id, out.pair.y) }
        const when = spec.visibleWhen
        if (when) out.visibleWhen = (P) => when(local(P, id))
        return out
    }

    // The walk: depth first from the output node, inputs in declared order. `parent` is the node that reached a node
    // first: its frame decides the node's frame.
    const order: string[] = []
    const parent = new Map<string, string>()
    const children = new Map<string, string[]>()
    const visit = (id: string) => {
        order.push(id)
        children.set(id, [])
        for (const { from } of inputsOf.get(id)!) {
            if (from === undefined || parent.has(from)) continue
            parent.set(from, id)
            children.get(id)!.push(from)
            visit(from)
        }
    }
    visit(outId)
    const reached = order.map(node)
    const heavy = order.filter((id) => node(id).prepare)
    const sources = reached.filter((t) => t.inputs.length === 0)

    /** The context of each reached node, for the frame of the output node: a node sets the context of its inputs. */
    function contextsOf(P: Values, frame: Size): Map<string, ToolContext> {
        const contexts = new Map<string, ToolContext>()
        const inner = new Map<string, ToolContext>()
        for (const id of order) {
            const ctx = id === outId ? { frame } : inner.get(parent.get(id)!)!
            const t = node(id)
            contexts.set(id, ctx)
            const next: ToolContext = { ...ctx }
            if (t.inputFrame) next.frame = t.inputFrame(local(P, id), ctx.frame)
            if (t.inputPlacement) {
                const own = t.inputPlacement(local(P, id))
                const after = ctx.placement ?? { scale: 1, rotation: 0 }
                next.placement = { scale: own.scale * after.scale, rotation: own.rotation + after.rotation }
            }
            inner.set(id, next)
        }
        return contexts
    }

    const prepareDeps: string[] = []
    for (const id of heavy) {
        const t = node(id)
        const deps = (t.prepareDeps ?? []).map((k: string) => depKey(id, k))
        // The frame of a heavy node depends on the params of the nodes that change the frame on its way to the output.
        if (t.prepareUsesFrame) {
            for (let at = parent.get(id); at !== undefined; at = parent.get(at)) {
                deps.push(...(node(at).inputFrameDeps ?? []).map((k: string) => depKey(at!, k)))
            }
        }
        for (const k of deps) if (k !== undefined && !prepareDeps.includes(k)) prepareDeps.push(k)
    }

    /** The prepared data of a node; an id like `constructor` must not reach an inherited member. */
    const dataOf = (data: Data, id: string) => (data && Object.hasOwn(data, id) ? data[id] : undefined)

    function lineArt(P: Values, ctx: { frame: Size }, data: Data): Geometry {
        const contexts = contextsOf(P, ctx.frame)
        const memo = new Map<string, Geometry>()
        const art = (id: string): Geometry => {
            const done = memo.get(id)
            if (done) return done
            const inputs: Record<string, Geometry> = {}
            for (const { key, from } of inputsOf.get(id)!) inputs[key] = from === undefined ? [] : art(from)
            const out = node(id).lineArt(local(P, id), contexts.get(id)!, inputs, dataOf(data, id))
            memo.set(id, out)
            return out
        }
        return art(outId)
    }

    function color(target: VectorTarget, P: Values, ctx: { frame: Size }, data: Data): void {
        const contexts = contextsOf(P, ctx.frame)
        const draw = (id: string, target: VectorTarget) => {
            const t = node(id)
            const inputs: Record<string, Draw> = {}
            for (const { key, from } of inputsOf.get(id)!) {
                inputs[key] = from === undefined ? () => {} : (target) => draw(from, target)
            }
            if (t.color) t.color(target, local(P, id), contexts.get(id)!, inputs, dataOf(data, id))
            else for (const { key } of t.inputs) inputs[key](target)
        }
        draw(outId, target)
    }

    function prepare(P: Values, ctx: { frame: Size }): Data | Promise<Data> {
        const contexts = contextsOf(P, ctx.frame)
        // Every prepare starts here, so a draft covers the synchronous part of each. The heavy step gets the frame
        // only: a placement is not in `prepareDeps`.
        const results = heavy.map((id) => node(id).prepare!(local(P, id), { frame: contexts.get(id)!.frame }))
        const byNode = (values: unknown[]) => Object.fromEntries(heavy.map((id, i) => [id, values[i]]))
        return results.some((r) => r instanceof Promise) ? Promise.all(results).then(byNode) : byNode(results)
    }

    /** A node's gestures with flat keys. */
    function ownGestures(id: string, gestures: CanvasGesture[]): CanvasGesture[] {
        const axis = (a: GestureAxis | undefined) => a && { ...a, key: flatKey(id, a.key) }
        return gestures.map((g) => {
            if (g.kind !== 'drag') return { ...g, key: flatKey(id, g.key) }
            const out = { ...g }
            if (g.x) out.x = axis(g.x)
            if (g.y) out.y = axis(g.y)
            return out
        })
    }

    function canvas(P: Values, frame: Size, data: Data): CanvasGesture[] {
        const contexts = contextsOf(P, frame)
        const gestures = (id: string): CanvasGesture[] => {
            const t = node(id)
            const f = contexts.get(id)!.frame
            const own = t.canvas ? ownGestures(id, t.canvas(local(P, id), f, dataOf(data, id))) : []
            const upstream = children.get(id)!.flatMap(gestures)
            return [...own, ...(t.mapGestures ? t.mapGestures(local(P, id), f, upstream) : upstream)]
        }
        return gestures(outId)
    }

    function messages(P: Values, data: Data): ToolMessage[] {
        return order.flatMap((id) => node(id).messages?.(local(P, id), dataOf(data, id)) ?? [])
    }

    function dynamicOptions(data: Data): NodeOptions {
        const out: NodeOptions = {}
        for (const id of order) {
            const options = node(id).dynamicOptions?.(dataOf(data, id)) ?? {}
            for (const [key, list] of Object.entries(options)) out[flatKey(id, key)] = list
        }
        return out
    }

    const nodes = structure.nodes.map((n) => node(n.id))
    const outFirst = inputsOf.get(outId)![0]?.from
    const tool: CompiledTool = {
        id: opts.id ?? 'graph:' + structureKey(structure),
        name: opts.name ?? 'Graph',
        params,
        structure,
        owners,
        flatKey,
        fixedInCopies: new Set(
            structure.nodes.flatMap((n) => (node(n.id).fixedInCopies ? [...flatKeys.get(n.id)!.values()] : []))
        ),
        worker: heavy.length > 0 && heavy.every((id) => node(id).worker === true),
        prepareDeps,
        prepareUsesFrame: heavy.some((id) => node(id).prepareUsesFrame),
        gpuPreview: sources.every((t) => t.gpuPreview === true) && !reached.some((t) => t.gpuPreview === false),
        // Only the node that feeds the output clips the art.
        clipRect: (P, frame) => {
            const t = outFirst === undefined ? undefined : node(outFirst)
            return t?.clipRect ? t.clipRect(local(P, outFirst!), frame) : null
        },
        lineArt,
    }
    if (reached.some((t) => t.clipToFrame === false)) tool.clipToFrame = false
    if (heavy.length > 0) tool.prepare = prepare
    if (sources.length > 0 && sources.every((t) => t.color)) tool.color = color
    if (nodes.some((t) => t.canvas)) tool.canvas = canvas
    if (nodes.some((t) => t.messages)) tool.messages = messages
    if (nodes.some((t) => t.dynamicOptions)) tool.dynamicOptions = dynamicOptions
    return tool
}

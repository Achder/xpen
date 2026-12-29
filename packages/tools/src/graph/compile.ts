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
import { hidingBudget } from '../occlude'
import { keyValue, sanitizeParams } from '../params'
import { NO_POINTS, workBudget, ZERO_FIELD, type Field, type Points } from './field'
import { checkStructure, structureKey } from './graph'
import { getNodeType } from './nodes'
import type {
    AnyNodeType,
    ColorValues,
    CompiledTool,
    Draw,
    GraphStructure,
    LineValues,
    NodeInput,
    NodeLookup,
    NodeOptions,
    ShapePaints,
    SocketType,
    SpecOverride,
} from './types'

type Values = Record<string, ParamValue>
type Data = Record<string, unknown> | undefined
type Contexts = Map<string, ToolContext>

/** The value of an input with no wire. No input has the type `number`: such a wire goes into a param. */
function emptyLine(type: SocketType): LineValues[SocketType] {
    if (type === 'field') return ZERO_FIELD
    if (type === 'points') return NO_POINTS
    return type === 'art' ? [] : { count: 0, lines: [], hides: false }
}
const noPaints = (): ShapePaints => ({ strokeUnit: 0, shapes: [] })
function emptyColor(type: SocketType): ColorValues[SocketType] {
    if (type === 'field') return ZERO_FIELD
    if (type === 'points') return NO_POINTS
    return type === 'art' ? () => {} : noPaints()
}
/** The socket types that are drawn; the others are only read. */
const isDrawn = (type: SocketType | null) => type === 'art' || type === 'shapes'

/** The number of a wire as a value of the param that it goes to; `stored` when the number is not finite. */
function fitted(spec: ParamSpec, value: number, stored: ParamValue): ParamValue {
    if (!Number.isFinite(value)) return stored
    if (spec.kind === 'number') return sanitizeParams({ value: spec }, { value }).value
    // the default of a seed can be outside 0 to 1 (Displace: 7)
    if (spec.kind === 'seed' && value === spec.default) return value
    // a seed: the part after the decimal point; for a number just below 0 it rounds to 1, which is no seed
    const part = value - Math.floor(value)
    return part < 1 ? part : 0
}

/**
 * The tool that a graph structure stands for: one flat param schema for all nodes, evaluated from the output node.
 * Throws when the structure is not valid.
 */
export function compileGraph(
    structure: GraphStructure,
    types: NodeLookup = getNodeType,
    opts: {
        id?: string
        name?: string
        specs?: Record<string, SpecOverride>
        order?: readonly string[]
    } = {}
): CompiledTool {
    const problem = checkStructure(structure, types)
    if (problem !== null) throw new Error(problem)

    const typeOf = new Map(structure.nodes.map((n) => [n.id, types(n.type)!] as const))
    const node = (id: string): AnyNodeType => typeOf.get(id)!
    const outId = structure.nodes.find((n) => node(n.id).output === null)!.id
    /** The node wired to each input of a node, in declared input order; undefined: no wire. */
    const inputsOf = new Map(
        structure.nodes.map((n) => [
            n.id,
            node(n.id).inputs.map((i) => ({
                key: i.key,
                type: i.type,
                from: structure.wires.find((w) => w.to === n.id && w.input === i.key)?.from,
            })),
        ])
    )

    const sheet = opts.specs ?? {}
    const overOf = (id: string, key: string): SpecOverride =>
        Object.hasOwn(sheet, `${id}.${key}`) ? sheet[`${id}.${key}`] : {}

    // Flat keys: the ones that the sheet gives go first. Of the other params, the first node with a key keeps it bare;
    // a later one gets `<nodeId>.<key>`.
    const reserved = new Set(
        structure.nodes.flatMap(({ id }) => Object.keys(node(id).params).flatMap((key) => overOf(id, key).key ?? []))
    )
    const owners: Record<string, { node: string; key: string }> = {}
    const flatKeys = new Map<string, Map<string, string>>()
    for (const { id } of structure.nodes) {
        const keys = new Map<string, string>()
        for (const key of Object.keys(node(id).params)) {
            const taken = Object.hasOwn(owners, key) || reserved.has(key)
            const flat = overOf(id, key).key ?? (taken ? `${id}.${key}` : key)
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

    /** Flat key of each param with a number wire → the node that the wire comes from. */
    const wired = new Map<string, string>()
    for (const { from, to, input } of structure.wires) {
        if (node(from).output === 'number') wired.set(flatKey(to, input), from)
    }
    /** The params that only set an end of a slider. */
    const sliderEnds = new Set(
        Object.values(owners).flatMap(({ node: id, key }) => {
            const spec: ParamSpec = node(id).params[key]
            const ends = spec.kind === 'number' && spec.slider ? [spec.slider.min, spec.slider.max] : []
            return ends.flatMap((at) => (typeof at === 'string' ? flatKey(id, at) : []))
        })
    )
    /**
     * Adds a param to a set. A wired one brings the params of its number node, and so on upstream. A slider end stays
     * out: it changes no number.
     */
    const addWithDrivers = (set: Set<string>, flat: string) => {
        if (set.has(flat) || sliderEnds.has(flat)) return
        set.add(flat)
        const from = wired.get(flat)
        if (from !== undefined) for (const up of flatKeys.get(from)!.values()) addWithDrivers(set, up)
    }
    const resolved = new WeakMap<object, Values>()
    /** See `CompiledTool.resolve`. Everything below that reads a flat value reads it from here. */
    function resolve(P: Values): Values {
        if (wired.size === 0) return P
        const kept = resolved.get(P)
        if (kept) return kept
        const numbers = new Map<string, number>()
        const valueOf = (flat: string): ParamValue => {
            const from = wired.get(flat)
            return from === undefined ? P[flat] : fitted(params[flat], numberOf(from), P[flat])
        }
        /** The number of a node, after the nodes upstream of it; kept, as one node can feed many. */
        const numberOf = (id: string): number => {
            let value = numbers.get(id)
            if (value === undefined) {
                const own = Object.fromEntries([...flatKeys.get(id)!].map(([key, flat]) => [key, valueOf(flat)]))
                value = node(id).lineArt(own, { frame: { w: 0, h: 0 } }, {}, undefined) as number
                numbers.set(id, value)
            }
            return value
        }
        const out = { ...P }
        for (const flat of wired.keys()) out[flat] = valueOf(flat)
        resolved.set(P, out)
        // resolved values given again stay as they are
        resolved.set(out, out)
        return out
    }

    // A node's local values: its own values plus the pen mode of the output node, built one time per values object.
    // They are kept per values object: a caller must not change a values object after its first use.
    const locals = new WeakMap<object, Map<string, Values>>()
    const local = (P: Values, id: string): any => {
        let byNode = locals.get(P)
        if (!byNode) locals.set(P, (byNode = new Map()))
        let values = byNode.get(id)
        if (!values) {
            const all = resolve(P)
            // fromEntries, not one store per key: in V8 an object that gets more than about 16 keys by keyed stores
            // turns into a slow dictionary, and a source reads its values in its inner loops
            values = Object.fromEntries([...flatKeys.get(id)!].map(([key, flat]) => [key, all[flat]]))
            values.penMode = (penModeKey === undefined ? undefined : all[penModeKey]) as ParamValue
            byNode.set(id, values)
        }
        return values
    }

    /** Node id → the inputs that its output goes to. */
    const targets = new Map(structure.nodes.map((n) => [n.id, [] as { to: string; when: NodeInput['usedWhen'] }[]]))
    for (const { from, to, input } of structure.wires) {
        targets.get(from)!.push({ to, when: node(to).inputs.find((i) => i.key === input)?.usedWhen })
    }
    /**
     * Is a node used? True when it feeds nothing, or when an input that `reads` accepts takes it and that node is used.
     * Each node is asked one time, however many ways lead from it.
     */
    const usedBy = (reads: (to: string, when: NodeInput['usedWhen']) => boolean) => {
        const memo = new Map<string, boolean>()
        const isUsed = (id: string): boolean => {
            let used = memo.get(id)
            if (used === undefined) {
                const all = targets.get(id)!
                used = all.length === 0 || all.some(({ to, when }) => reads(to, when) && isUsed(to))
                memo.set(id, used)
            }
            return used
        }
        return isUsed
    }
    const alwaysUsed = usedBy((_to, when) => when === undefined)
    const usedFor = new WeakMap<object, (id: string) => boolean>()
    const isUsed = (P: Values, id: string): boolean => {
        let used = usedFor.get(P)
        if (!used) usedFor.set(P, (used = usedBy((to, when) => !when || when(local(P, to)))))
        return used(id)
    }

    // The params: the `order` entries first, in that order; then the others in node order.
    const params: ParamSchema = {}
    const nodeParams: ParamSchema = {}
    const flatOf = (ref: string) =>
        Object.keys(owners).find((flat) => `${owners[flat].node}.${owners[flat].key}` === ref)
    const flats = [...(opts.order ?? []).flatMap((ref) => flatOf(ref) ?? []), ...Object.keys(owners)]
    for (const flat of new Set(flats)) {
        const { node: id, key } = owners[flat]
        const spec = flatSpec(node(id).params[key], id, overOf(id, key))
        nodeParams[flat] = spec
        params[flat] = alwaysUsed(id)
            ? spec
            : { ...spec, visibleWhen: (P) => isUsed(P, id) && spec.visibleWhen?.(P) !== false }
    }
    function flatSpec(spec: ParamSpec, id: string, over: SpecOverride): ParamSpec {
        const out: ParamSpec = { ...spec }
        if (over.default !== undefined && 'default' in out) (out as { default: ParamValue }).default = over.default
        if (over.label !== undefined) out.label = over.label
        if (over.section !== undefined) out.section = over.section
        if (over.hint !== undefined) out.hint = over.hint
        if (out.kind === 'number') {
            if (over.reset !== undefined) out.reset = over.reset
            if (over.min !== undefined) out.min = over.min
            if (over.max !== undefined) out.max = over.max
            // the slider of a sheet with a range of its own goes over that range
            if (over.min !== undefined && over.max !== undefined) delete out.slider
            if (over.step !== undefined) out.step = over.step
            if (over.visual !== undefined) out.visual = over.visual
        }
        if (out.kind === 'number' && out.tint) out.tint = out.tint.map((k) => flatKey(id, k))
        if (out.kind === 'number' && out.slider) {
            const end = (at: number | string) => (typeof at === 'string' ? flatKey(id, at) : at)
            out.slider = { min: end(out.slider.min), max: end(out.slider.max) }
        }
        if (out.kind === 'number' && out.pair) out.pair = { ...out.pair, y: flatKey(id, out.pair.y) }
        // the rule of a sheet reads the flat values of the tool; the node's own rule reads the values of the node
        const when = spec.visibleWhen
        const rule = over.visibleWhen
        if (rule) out.visibleWhen = wired.size === 0 ? rule : (P) => rule(resolve(P))
        else if (when) out.visibleWhen = (P) => when(local(P, id))
        return out
    }

    // The walk: depth first from the output node, inputs in declared order. `parent` is the node that reached a node
    // first: its frame decides the node's frame. `after` lists each node after the nodes upstream of it.
    const order: string[] = []
    const after: string[] = []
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
        after.push(id)
    }
    visit(outId)
    const reached = order.map(node)
    const heavy = after.filter((id) => node(id).prepare)
    /** Where the art and shapes start: the reached nodes that draw and have no input that draws. */
    const sources = reached.filter((t) => isDrawn(t.output) && !t.inputs.some((i) => isDrawn(i.type)))
    /** The first reached node that has inputs and no wire on any of them: a gap in the chain. A field is optional. */
    const open = order.find((id) => {
        const needed = inputsOf.get(id)!.filter((i) => i.type !== 'field')
        return needed.length > 0 && needed.every((i) => i.from === undefined)
    })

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
            if (t.inputPointScale) next.pointScale = t.inputPointScale(local(P, id)) * (ctx.pointScale ?? 1)
            inner.set(id, next)
        }
        return contexts
    }

    /** Every node upstream of a node, through the wires: depth first, inputs in declared order. */
    function upstreamOf(id: string): string[] {
        const seen = new Set<string>()
        const visit = (at: string) => {
            for (const { from } of inputsOf.get(at)!) {
                if (from === undefined || seen.has(from)) continue
                seen.add(from)
                visit(from)
            }
        }
        visit(id)
        return [...seen]
    }
    const upstream = new Map(heavy.map((id) => [id, upstreamOf(id)]))

    /**
     * The params of the nodes that change the frame (or the point scale) on the way of a node to the output (through
     * `parent`).
     */
    const depsAfter = (id: string, field: 'inputFrameDeps' | 'inputPointScaleDeps') => {
        const deps: (string | undefined)[] = []
        for (let at = parent.get(id); at !== undefined; at = parent.get(at)) {
            deps.push(...(node(at)[field] ?? []).map((k: string) => depKey(at!, k)))
        }
        return deps
    }
    // A Set keeps the order of first insertion: `prepareKey` reads the deps in this order. A wired dep stays in it too:
    // its stored value counts when the number is not finite.
    const prepareDeps = new Set<string>()
    for (const id of heavy) {
        const t = node(id)
        const deps = (t.prepareDeps ?? []).map((k: string) => depKey(id, k))
        if (t.prepareUsesFrame) deps.push(...depsAfter(id, 'inputFrameDeps'))
        deps.push(...depsAfter(id, 'inputPointScaleDeps'))
        // `prepare` reads the line art of its inputs: every param upstream that line art may read, and the frame of
        // each node upstream, which the node that reached it first decides (that can be on another branch).
        for (const up of upstream.get(id)!) {
            deps.push(...depsAfter(up, 'inputFrameDeps'), ...depsAfter(up, 'inputPointScaleDeps'))
            for (const [key, flat] of flatKeys.get(up)!) if (node(up).params[key].only !== 'color') deps.push(flat)
        }
        for (const k of deps) if (k !== undefined) addWithDrivers(prepareDeps, k)
    }

    /** The prepared data of a node; an id like `constructor` must not reach an inherited member. */
    const dataOf = (data: Data, id: string) => (data && Object.hasOwn(data, id) ? data[id] : undefined)

    /** The inputs of a node as getters: an input is computed at its first read, one time. */
    function lazyInputs<V>(id: string, valueOf: (from: string | undefined, type: SocketType) => V): Record<string, V> {
        const inputs: Record<string, V> = {}
        for (const { key, from, type } of inputsOf.get(id)!) {
            let done: { value: V } | undefined
            const get = () => (done ??= { value: valueOf(from, type) }).value
            Object.defineProperty(inputs, key, { enumerable: true, get })
        }
        return inputs
    }

    /** The line art of nodes, each evaluated one time, and the inputs of a node with that line art. */
    function lineArtOf(P: Values, contexts: Contexts, dataFor: (id: string) => unknown) {
        const memo = new Map<string, LineValues[SocketType]>()
        const inputs = (id: string) =>
            lazyInputs(id, (from, type) => (from === undefined ? emptyLine(type) : art(from)))
        const art = (id: string): LineValues[SocketType] => {
            const done = memo.get(id)
            if (done) return done
            const out = node(id).lineArt(local(P, id), contexts.get(id)!, inputs(id), dataFor(id))
            memo.set(id, out)
            return out
        }
        return { art, inputs }
    }

    function lineArt(P: Values, ctx: { frame: Size }, data: Data): Geometry {
        return lineArtOf(P, contextsOf(P, ctx.frame), (id) => dataOf(data, id)).art(outId) as Geometry
    }

    function color(target: VectorTarget, P: Values, ctx: { frame: Size }, data: Data): void {
        const contexts = contextsOf(P, ctx.frame)
        const memo = new Map<string, ShapePaints>()
        /** Fields and points have no colour: they are the line art, one for the whole call, made at the first need. */
        let lines: ReturnType<typeof lineArtOf> | undefined
        const inputs = (id: string) =>
            lazyInputs(id, (from, type): ColorValues[SocketType] => {
                if (from === undefined) return emptyColor(type)
                if (!isDrawn(type)) {
                    lines ??= lineArtOf(P, contexts, (id) => dataOf(data, id))
                    return lines.art(from) as Field | Points
                }
                return type === 'art' ? (target: VectorTarget) => draw(from, target) : paints(from)
            })
        const draw = (id: string, target: VectorTarget) => {
            const t = node(id)
            const own = inputs(id)
            if (t.color) t.color(target, local(P, id), contexts.get(id)!, own, dataOf(data, id))
            else for (const { key, type } of t.inputs) if (type === 'art') (own[key] as Draw)(target)
        }
        // The paints of a node with a `shapes` output; with no `paints`: the paints of its first `shapes` input.
        const paints = (id: string): ShapePaints => {
            const done = memo.get(id)
            if (done) return done
            const t = node(id)
            const own = inputs(id)
            const first = t.inputs.find((i) => i.type === 'shapes')
            let out = noPaints()
            if (t.paints) out = t.paints(local(P, id), contexts.get(id)!, own, dataOf(data, id))
            else if (first) out = own[first.key] as ShapePaints
            memo.set(id, out)
            return out
        }
        draw(outId, target)
    }

    /**
     * The key of an input of a node (see `NodeType.prepare`): its distinct upstream nodes, each one time, with the
     * position in this list of the node wired to each of their inputs.
     */
    function keyOf(P: Values, id: string, input: string): string {
        const socket = inputsOf.get(id)!.find((i) => i.key === input)
        if (!socket) throw new Error(`${id} has no input ${input}`)
        const { from } = socket
        if (from === undefined) return ''
        const ids = [from, ...upstreamOf(from)]
        const index = new Map(ids.map((at, i) => [at, i]))
        const all = resolve(P)
        return JSON.stringify(
            ids.map((at) => [
                node(at).type,
                inputsOf.get(at)!.map((i) => (i.from === undefined ? -1 : index.get(i.from))),
                [...flatKeys.get(at)!.values()].map((flat) => keyValue(all[flat])),
            ])
        )
    }

    function prepare(P: Values, ctx: { frame: Size }): Data | Promise<Data> {
        // The heavy step gets no placement, also for the line art of its inputs: a placement is not in `prepareDeps`.
        const contexts: Contexts = new Map()
        for (const [id, { placement: _, ...c }] of contextsOf(P, ctx.frame)) contexts.set(id, c)
        const done = new Map<string, unknown>()
        const pending = new Map<string, Promise<void>>()
        const byNode = () => Object.fromEntries(heavy.map((id) => [id, done.get(id)]))
        // One line art for the whole call, so a node upstream of two heavy nodes runs once. It reads the live `done`.
        // Safe only because heavy nodes run in dependency order (below): when a node runs, the data that any line
        // art upstream of it reads is final, so a remembered line art is never stale.
        const { inputs } = lineArtOf(P, contexts, (id) => done.get(id))
        const spend = workBudget()
        const spendHiding = hidingBudget()
        const run = (id: string) =>
            node(id).prepare!(local(P, id), contexts.get(id)!, inputs(id), {
                keyOf: (input) => keyOf(P, id, input),
                spend,
                spendHiding,
            })
        // A heavy node runs after the heavy nodes upstream of it. It waits only for a Promise upstream, so the other
        // nodes start here and a draft covers the synchronous part of each.
        for (const id of heavy) {
            const waits = upstream.get(id)!.flatMap((up) => pending.get(up) ?? [])
            const result = waits.length > 0 ? Promise.all(waits).then(() => run(id)) : run(id)
            const settle = (value: unknown) => void done.set(id, value)
            if (result instanceof Promise) pending.set(id, result.then(settle))
            else settle(result)
        }
        return pending.size > 0 ? Promise.all(pending.values()).then(byNode) : byNode()
    }

    /** A node's gestures with flat keys, without what would set a wired param: a drag cannot move it. */
    function ownGestures(id: string, gestures: CanvasGesture[]): CanvasGesture[] {
        const isFree = (key: string) => !wired.has(flatKey(id, key))
        const axis = (a: GestureAxis) => ({ ...a, key: flatKey(id, a.key) })
        return gestures.flatMap((g): CanvasGesture[] => {
            if (g.kind !== 'drag') return isFree(g.key) ? [{ ...g, key: flatKey(id, g.key) }] : []
            const { x, y, ...out }: Extract<CanvasGesture, { kind: 'drag' }> = g
            const free = { ...(x && isFree(x.key) && { x: axis(x) }), ...(y && isFree(y.key) && { y: axis(y) }) }
            return free.x || free.y ? [{ ...out, ...free }] : []
        })
    }

    function canvas(P: Values, frame: Size, data: Data): CanvasGesture[] {
        const contexts = contextsOf(P, frame)
        const gestures = (id: string): CanvasGesture[] => {
            const t = node(id)
            const f = contexts.get(id)!.frame
            const own = t.canvas ? ownGestures(id, t.canvas(local(P, id), f, dataOf(data, id))) : []
            const upstream = children.get(id)!.flatMap(gestures)
            const mapped = t.mapGestures ? t.mapGestures(local(P, id), f, upstream) : upstream
            return t.canvasAfter ? [...mapped, ...own] : [...own, ...mapped]
        }
        return gestures(outId)
    }

    function messages(P: Values, data: Data): ToolMessage[] {
        const all = order.flatMap((id) => node(id).messages?.(local(P, id), dataOf(data, id)) ?? [])
        return open === undefined ? all : [`${node(open).name} has no input. Connect a node to it.`, ...all]
    }

    function dynamicOptions(data: Data): NodeOptions {
        const out: NodeOptions = {}
        for (const id of order) {
            const options = node(id).dynamicOptions?.(dataOf(data, id)) ?? {}
            for (const [key, list] of Object.entries(options)) out[flatKey(id, key)] = list
        }
        return out
    }

    const fixedInCopies = new Set<string>()
    for (const { id } of structure.nodes) {
        if (node(id).fixedInCopies) for (const flat of flatKeys.get(id)!.values()) addWithDrivers(fixedInCopies, flat)
    }
    // a copy with another seed would be another drawing
    for (const flat of wired.keys()) if (params[flat].kind === 'seed') addWithDrivers(fixedInCopies, flat)
    for (const flat of [...wired.keys(), ...sliderEnds]) fixedInCopies.add(flat)

    const nodes = structure.nodes.map((n) => node(n.id))
    const outFirst = inputsOf.get(outId)![0]?.from
    const tool: CompiledTool = {
        id: opts.id ?? 'graph:' + structureKey(structure),
        name: opts.name ?? 'Graph',
        params,
        nodeParams,
        structure,
        owners,
        flatKey,
        fixedInCopies,
        wired: Object.fromEntries(wired),
        resolve,
        worker: heavy.length > 0 && heavy.every((id) => node(id).worker === true),
        prepareDeps: [...prepareDeps],
        // the line art of the inputs of a heavy node depends on the frame
        prepareUsesFrame: heavy.some((id) => node(id).prepareUsesFrame || upstream.get(id)!.length > 0),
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
    // A source draws colour with `color` (output `art`) or `paints` (output `shapes`).
    if (sources.length > 0 && sources.every((t) => (t.output === 'shapes' ? t.paints : t.color))) tool.color = color
    if (nodes.some((t) => t.canvas)) tool.canvas = canvas
    if (open !== undefined || nodes.some((t) => t.messages)) tool.messages = messages
    if (nodes.some((t) => t.dynamicOptions)) tool.dynamicOptions = dynamicOptions
    return tool
}

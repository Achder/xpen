import type { Geometry, Rect } from '@xpen/vector/geometry'
import type { Paint, Size, VectorTarget } from '@xpen/vector/types'
import type {
    CanvasGesture,
    ParamSchema,
    ParamValue,
    ParamValues,
    Placement,
    Tool,
    ToolContext,
    ToolMessage,
    Visual,
} from '../define'
import type { SpendHiding } from '../occlude'
import type { Field, Points, Spend } from './field'

export type { Field, FieldContext, Places, Points } from './field'

/**
 * What a wire carries. `number`: only into a `number` or `seed` param (`Wire.input` is then the param key), so no node
 * type declares an input of this type.
 */
export type SocketType = 'art' | 'shapes' | 'field' | 'points' | 'number'
export interface NodeInput<T extends SocketType = SocketType> {
    key: string
    label: string
    type: T
    /**
     * When the node reads this input, by its own values; absent: always. The panel hides the params of the nodes that
     * only feed inputs that are not read.
     */
    usedWhen?: (values: Record<string, ParamValue>) => boolean
}
/** Draws the art of an input on a target. */
export type Draw = (target: VectorTarget) => void
export type NodeOptions = Record<string, { value: string; label: string; defaultPen?: number }[]>

/**
 * `shapes` in line art: numbered shapes (rings, copies), back to front. The lines carry their part: the number that
 * pens and colours go by. With no `shape` on the lines, the part is also the shape: the lines of shape i have `part: i`.
 */
export interface ShapeLines {
    /** The number of parts (the numbers that pens and colours go by), also those that draw nothing. */
    count: number
    /**
     * What plots, in drawing order. Read only: it can be a getter. `shape`: the shape that the line belongs to for
     * hiding, back to front, and the index of `fills`; absent: its part.
     */
    readonly lines: { part: number; points: number[]; shape?: number }[]
    /** Present when lines carry `shape`: the number of shapes that hide, also those with no lines. */
    shapeCount?: number
    /** True while a shape still hides what is behind it (the source fills its shapes; Hidden Lines has not run). */
    hides: boolean
    /** The pen of each part (Spread Pens); absent: pen 1. */
    pens?: number[]
    /**
     * The outlines that shape i hides with (nonzero rule), index = shape. Absent: the lines of the shape. With `hides`
     * false they are only the areas of the shape, which Hatch fills.
     */
    fills?: number[][][]
    /**
     * True when each shape hides the area below it, down past the frame: its lines (or `fills`) are open rows. Hidden
     * Lines and Fill Below close them. Only read with `hides` true.
     */
    below?: boolean
    /** True after Hidden Lines removed hidden lines: the lines are pieces. */
    cut?: boolean
    /**
     * True when the lines are whole lines that Join Edges must leave as they are (Connect Rows still connects them when
     * its switch is on). A source that sets it also sets `prepared`.
     */
    whole?: boolean
    /**
     * True when the lines come from the prepared data of the source: they can be unpacked at the first read. A node
     * that changes the lines at a cost must drop the flag.
     */
    prepared?: boolean
    /**
     * How many points the lines of a draft, and the outlines that its shapes hide with, have less than those of the full
     * result. Hidden Lines counts them, so that it refuses a draft when it refuses the full result.
     */
    leftOut?: { lines: number; fills: number }
}
export interface FillStyle {
    fill: string
    fillOpacity: number
}
export interface StrokeStyle {
    stroke: Paint
    strokeOpacity: number
    strokeWidth: number
}
/** `shapes` in colour mode: what Ramp Colours paints, in paint order. */
export interface ShapePaints {
    /** The stroke width in mm that the stroke width value 1 stands for. */
    strokeUnit: number
    shapes: {
        t: number
        /** How far the shape is from the viewer (larger = nearer), for a colour node that fades far shapes. */
        depth?: number
        /** `ramp`: the fill ramp of the colour node, for a shape that paints more than one fill colour. */
        paint(target: VectorTarget, fill: FillStyle, stroke: StrokeStyle, ramp?: (t: number) => string): void
    }[]
}
/** What a wire of each socket type carries in line art and in colour mode. */
export interface LineValues {
    art: Geometry
    shapes: ShapeLines
    field: Field
    points: Points
    number: number
}
export interface ColorValues {
    art: Draw
    shapes: ShapePaints
    /** Fields, points and numbers have no colour: the same values as in line art. */
    field: Field
    points: Points
    number: number
}
/** The inputs of a node by key, each with the value (`V`) of its socket type. */
export type InputValues<In extends readonly NodeInput[], V extends LineValues | ColorValues> = {
    [K in In[number] as K['key']]: V[K['type']]
}

/** `In`: the inputs of the node; `O`: the socket type of its output. */
export interface NodeType<
    S extends ParamSchema = ParamSchema,
    D = unknown,
    In extends readonly NodeInput[] = readonly NodeInput<'art'>[],
    O extends SocketType = 'art',
> {
    /** Permanent: saved graphs name it. */
    type: string
    name: string
    category: 'source' | 'pattern' | 'points' | 'number' | 'modify' | 'output'
    inputs: In
    /** null: the output node (Plot). A graph has exactly one. */
    output: O | null
    params: S
    /** The params whose sockets show on a new node; absent: none. */
    sockets?: readonly (keyof S & string)[]
    worker?: boolean
    prepareDeps?: readonly (keyof S & string)[]
    prepareUsesFrame?: boolean
    clipToFrame?: boolean
    gpuPreview?: boolean
    /** Offset copies never change this node's params. */
    fixedInCopies?: boolean
    /**
     * The heavy step (see `Tool.prepare`). `inputs`: the line art of the inputs, for the frame of this node; the nodes
     * upstream get the frame and the point scale only (no placement) and the data prepared before. Every param of a
     * node upstream that is not `only: 'color'` is a prepare dep, except one that only sets an end of a slider;
     * `penMode` is not, so the line art of a node upstream of a heavy node must not depend on `penMode`.
     * `run.keyOf(input)`: a cache key of an input. It is equal for two calls only when the nodes upstream of that input
     * have the same types, wiring and values; `''` with no wire. It does not name the frame.
     * `run.spend`: counts work on the one budget of the whole prepare. Call it before a cache is asked, so that the
     * same graph is always refused or never.
     * `run.spendHiding`: the same for the work of removing hidden lines (`occludeWork`), on a budget of its own.
     */
    prepare?: (
        p: ParamValues<S>,
        ctx: ToolContext,
        inputs: InputValues<In, LineValues>,
        run: { keyOf(input: string): string; spend: Spend; spendHiding: SpendHiding }
    ) => D | Promise<D>
    /**
     * The value of the output. A node with output `number` reads its params only: it has no inputs and no `prepare`.
     */
    lineArt: (p: ParamValues<S>, ctx: ToolContext, inputs: InputValues<In, LineValues>, data: D) => LineValues[O]
    /** Output `art` (and Plot). Absent: the `art` inputs are drawn unchanged, in input order. */
    color?: (
        target: VectorTarget,
        p: ParamValues<S>,
        ctx: ToolContext,
        inputs: InputValues<In, ColorValues>,
        data: D
    ) => void
    /** Output `shapes`. Absent: the paints of the first `shapes` input. */
    paints?: (p: ParamValues<S>, ctx: ToolContext, inputs: InputValues<In, ColorValues>, data: D) => ShapePaints
    /** The frame the inputs are asked for; absent: this node's frame. */
    inputFrame?: (p: ParamValues<S>, frame: Size) => Size
    /** The params `inputFrame` reads. */
    inputFrameDeps?: readonly (keyof S & string)[]
    /** How this node scales and turns the art of its inputs: an input that draws in sheet units compensates it. */
    inputPlacement?: (p: ParamValues<S>) => Placement
    /** How much this node scales the points of its inputs. Unlike a placement, `prepare` gets it: a draft reads it. */
    inputPointScale?: (p: ParamValues<S>) => number
    /** The params `inputPointScale` reads. */
    inputPointScaleDeps?: readonly (keyof S & string)[]
    clipRect?: (p: ParamValues<S>, frame: Size) => Rect | null
    canvas?: (p: ParamValues<S>, frame: Size, data: D | undefined) => CanvasGesture[]
    /** The gestures of this node come after the ones of the nodes upstream; absent: before them. */
    canvasAfter?: true
    /** Changes the gestures of the nodes upstream (their centers and steps), in this node's frame. */
    mapGestures?: (p: ParamValues<S>, frame: Size, gestures: CanvasGesture[]) => CanvasGesture[]
    messages?: (p: ParamValues<S>, data: D) => ToolMessage[]
    dynamicOptions?: (data: D) => NodeOptions
}

/** A node type of any params, data and sockets: what a registry or lookup holds. `defineNode` keeps the exact types. */
export interface AnyNodeType extends NodeType<any, any, any, any> {
    inputs: readonly NodeInput[]
}

/** The output type of a node from its `output` field: an output node (`null`) counts as `art`. */
type OutputOf<O extends SocketType | null> = O extends SocketType ? O : 'art'

/**
 * A node type with `In` and `O` taken from `inputs` and `output`. `O` is inferred from `output` with `null` allowed, as
 * a `null` output against `O | null` would make `O` every socket type.
 */
export function defineNode<
    const S extends ParamSchema,
    D = unknown,
    const In extends readonly NodeInput[] = readonly NodeInput<'art'>[],
    O extends SocketType | null = 'art',
>(node: NodeType<S, D, In, OutputOf<O>> & { output: O }): NodeType<S, D, In, OutputOf<O>> {
    return node
}

export interface GraphNode {
    id: string
    type: string
    x: number
    y: number
    label?: string
    /** The group that the node is in; absent: the top level. */
    group?: string
    /** The `number` and `seed` params whose sockets show without a wire too; absent: none. */
    sockets?: string[]
    params: Record<string, ParamValue>
}
/** The output of `from` goes to the socket `input` of `to`: an input key, or a param key for a number. */
export interface Wire {
    from: string
    to: string
    input: string
}
/** Nodes and groups that the editor shows as one node. Ids share the name space of the nodes. */
export interface GraphGroup {
    id: string
    name: string
    x: number
    y: number
    /** The group that this one is in; absent: the top level. */
    parent?: string
    /** The sockets on the border, of nodes in the group; a wire that crosses the border shows its socket anyway. */
    inputs: { node: string; input: string }[]
    /** Node ids. */
    outputs: string[]
}
export interface Graph {
    version: 1
    nodes: GraphNode[]
    wires: Wire[]
    /** `<nodeId>.<paramKey>` */
    exposed: string[]
    /** Absent when there is none. */
    groups?: GraphGroup[]
}
/** What decides the compiled tool: no values, no positions. */
export interface GraphStructure {
    nodes: readonly { id: string; type: string }[]
    wires: readonly Wire[]
}
/** What a built-in template changes in the spec of a param of its tool. */
export interface SpecOverride {
    /** The flat key of the param in the tool; absent: by the rule of `compileGraph`. */
    key?: string
    label?: string
    section?: string
    default?: ParamValue
    reset?: number
    hint?: string
    /** Of a number; loading a graph still uses the range of the node type. */
    min?: number
    max?: number
    step?: number
    visual?: Visual
    /** Reads the flat values of the tool (not the values of the node). */
    visibleWhen?: (values: Record<string, ParamValue>) => boolean
}
export interface Template {
    id: string
    name: string
    graph: Graph
    /** Built-in only, by `<nodeId>.<paramKey>`. */
    specs?: Record<string, SpecOverride>
    /** Built-in only: `<nodeId>.<paramKey>` in the order of the tool's params; other params follow in node order. */
    order?: readonly string[]
}
export type NodeLookup = (type: string) => AnyNodeType | undefined
export interface CompiledTool extends Tool<any, any> {
    structure: GraphStructure
    /** `params` without the rule of `NodeInput.usedWhen`: what a node that is shown alone has. */
    nodeParams: ParamSchema
    /** Flat param key -> the node and its param key. */
    owners: Record<string, { node: string; key: string }>
    flatKey(node: string, key: string): string
    /**
     * The params of a node that stays in place and of each number node that drives one of them or a seed; also each
     * wired param (it has no value of its own) and each slider end (it changes no art).
     */
    fixedInCopies: ReadonlySet<string>
    /** Flat key of each param with a number wire → the node that the wire comes from. */
    wired: Readonly<Record<string, string>>
    /**
     * The values with each wired param replaced; the same object when nothing is wired. Kept per values object. The
     * functions of the tool take the values as they are stored and call this themselves. Because the result is kept,
     * a caller must change neither `P` after its first use nor the result.
     */
    resolve(P: Record<string, ParamValue>): Record<string, ParamValue>
}

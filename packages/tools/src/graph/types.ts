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
} from '../define'

export type SocketType = 'art' | 'shapes'
export interface NodeInput<T extends SocketType = SocketType> {
    key: string
    label: string
    type: T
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
}
export interface ColorValues {
    art: Draw
    shapes: ShapePaints
}

/** `I`: the socket type of all inputs of the node; `O`: the socket type of its output. */
export interface NodeType<
    S extends ParamSchema = ParamSchema,
    D = unknown,
    I extends SocketType = 'art',
    O extends SocketType = 'art',
> {
    /** Permanent: saved graphs name it. */
    type: string
    name: string
    category: 'source' | 'modify' | 'output'
    /** All inputs of a node have one socket type. */
    inputs: readonly NodeInput<I>[]
    /** null: the output node (Plot). A graph has exactly one. */
    output: O | null
    params: S
    worker?: boolean
    prepareDeps?: readonly (keyof S & string)[]
    prepareUsesFrame?: boolean
    clipToFrame?: boolean
    gpuPreview?: boolean
    /** Offset copies never change this node's params. */
    fixedInCopies?: boolean
    /**
     * The heavy step (see `Tool.prepare`). `inputs`: the line art of the inputs, for the frame of this node; the nodes
     * upstream get the frame only (no placement) and the data prepared before. Every param of a node upstream that is
     * not `only: 'color'` is a prepare dep; `penMode` is not, so the line art of a node upstream of a heavy node must
     * not depend on `penMode`.
     */
    prepare?: (p: ParamValues<S>, ctx: ToolContext, inputs: Record<string, LineValues[I]>) => D | Promise<D>
    lineArt: (p: ParamValues<S>, ctx: ToolContext, inputs: Record<string, LineValues[I]>, data: D) => LineValues[O]
    /** Output `art` (and Plot). Absent: the `art` inputs are drawn unchanged, in input order. */
    color?: (
        target: VectorTarget,
        p: ParamValues<S>,
        ctx: ToolContext,
        inputs: Record<string, ColorValues[I]>,
        data: D
    ) => void
    /** Output `shapes`. Absent: the paints of the first input. */
    paints?: (p: ParamValues<S>, ctx: ToolContext, inputs: Record<string, ColorValues[I]>, data: D) => ShapePaints
    /** The frame the inputs are asked for; absent: this node's frame. */
    inputFrame?: (p: ParamValues<S>, frame: Size) => Size
    /** The params `inputFrame` reads. */
    inputFrameDeps?: readonly (keyof S & string)[]
    /** How this node scales and turns the art of its inputs: an input that draws in sheet units compensates it. */
    inputPlacement?: (p: ParamValues<S>) => Placement
    clipRect?: (p: ParamValues<S>, frame: Size) => Rect | null
    canvas?: (p: ParamValues<S>, frame: Size, data: D | undefined) => CanvasGesture[]
    /** Changes the gestures of the nodes upstream (their centers), in this node's frame. */
    mapGestures?: (p: ParamValues<S>, frame: Size, gestures: CanvasGesture[]) => CanvasGesture[]
    messages?: (p: ParamValues<S>, data: D) => ToolMessage[]
    dynamicOptions?: (data: D) => NodeOptions
}

/** A node type of any params, data and sockets: what a registry or lookup holds. `defineNode` keeps the exact types. */
export type AnyNodeType = NodeType<any, any, any, any>

/** The output type of a node from its `output` field: an output node (`null`) counts as `art`. */
type OutputOf<O extends SocketType | null> = O extends SocketType ? O : 'art'

/**
 * A node type with `I` and `O` taken from `inputs` and `output`; no inputs: `art`. `O` is inferred from `output` with
 * `null` allowed, as a `null` output against `O | null` would make `O` every socket type.
 */
export function defineNode<
    const S extends ParamSchema,
    D = unknown,
    I extends SocketType = 'art',
    O extends SocketType | null = 'art',
>(node: NodeType<S, D, I, OutputOf<O>> & { output: O }): NodeType<S, D, I, OutputOf<O>> {
    return node
}

export interface GraphNode {
    id: string
    type: string
    x: number
    y: number
    label?: string
    params: Record<string, ParamValue>
}
/** The output of `from` goes to the input socket `input` of `to`. */
export interface Wire {
    from: string
    to: string
    input: string
}
export interface Graph {
    version: 1
    nodes: GraphNode[]
    wires: Wire[]
    /** `<nodeId>.<paramKey>` */
    exposed: string[]
}
/** What decides the compiled tool: no values, no positions. */
export interface GraphStructure {
    nodes: readonly { id: string; type: string }[]
    wires: readonly Wire[]
}
/** What a built-in template changes in the spec of a param of its tool. */
export interface SpecOverride {
    default?: ParamValue
    reset?: number
    hint?: string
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
    /** Flat param key -> the node and its param key. */
    owners: Record<string, { node: string; key: string }>
    flatKey(node: string, key: string): string
    fixedInCopies: ReadonlySet<string>
}

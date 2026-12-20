import type { Geometry, Rect } from '@xpen/vector/geometry'
import type { Size, VectorTarget } from '@xpen/vector/types'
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

export type SocketType = 'art'
export interface NodeInput {
    key: string
    label: string
    type: SocketType
}
/** Draws the art of an input on a target. */
export type Draw = (target: VectorTarget) => void
export type NodeOptions = Record<string, { value: string; label: string; defaultPen?: number }[]>

export interface NodeType<S extends ParamSchema = ParamSchema, D = unknown> {
    /** Permanent: saved graphs name it. */
    type: string
    name: string
    category: 'source' | 'modify' | 'output'
    inputs: readonly NodeInput[]
    /** null: the output node (Plot). A graph has exactly one. */
    output: SocketType | null
    params: S
    worker?: boolean
    prepareDeps?: readonly (keyof S & string)[]
    prepareUsesFrame?: boolean
    clipToFrame?: boolean
    gpuPreview?: boolean
    /** Offset copies never change this node's params. */
    fixedInCopies?: boolean
    /** The heavy step (see `Tool.prepare`). A node with `prepare` has no inputs. */
    prepare?: (p: ParamValues<S>, ctx: ToolContext) => D | Promise<D>
    lineArt: (p: ParamValues<S>, ctx: ToolContext, inputs: Record<string, Geometry>, data: D) => Geometry
    /** Absent: the inputs are drawn unchanged, in input order. */
    color?: (target: VectorTarget, p: ParamValues<S>, ctx: ToolContext, inputs: Record<string, Draw>, data: D) => void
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

export function defineNode<const S extends ParamSchema, D = unknown>(node: NodeType<S, D>): NodeType<S, D> {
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
export interface Template {
    id: string
    name: string
    graph: Graph
}
export type NodeLookup = (type: string) => NodeType<any, any> | undefined
export interface CompiledTool extends Tool<any, any> {
    structure: GraphStructure
    /** Flat param key -> the node and its param key. */
    owners: Record<string, { node: string; key: string }>
    flatKey(node: string, key: string): string
    fixedInCopies: ReadonlySet<string>
}

import type { Tool } from './define'
import { compileGraph } from './graph/compile'
import { structureKey, structureOf, unorderedStructureKey } from './graph/graph'
import { getNodeType } from './graph/nodes'
import type { CompiledTool, GraphStructure, SpecOverride, Template } from './graph/types'
import { templates } from './templates'

/** The sheet of a built-in template: each param's default is the template's value, the template's own specs on top. */
function sheetOf(t: Template): { specs: Record<string, SpecOverride>; order?: readonly string[] } {
    const specs: Record<string, SpecOverride> = {}
    for (const n of t.graph.nodes) {
        for (const [key, value] of Object.entries(n.params)) {
            const ref = `${n.id}.${key}`
            specs[ref] = { default: value, ...(t.specs && Object.hasOwn(t.specs, ref) ? t.specs[ref] : {}) }
        }
    }
    return { specs, order: t.order }
}

// The studio tools: each built-in template compiled, with the template's id, name and sheet.
const builtIns = templates.map((t) =>
    compileGraph(structureOf(t.graph), getNodeType, { id: t.id, name: t.name, ...sheetOf(t) })
)
const builtIn = (id: string) => builtIns.find((t) => t.id === id)!

export const gridTool = builtIn('grid')
export const swirlyTool = builtIn('swirly')
export const squaddleTool = builtIn('squaddle')
export const wordyTool = builtIn('wordy')
export const textTool = builtIn('text')
export const wavesTool = builtIn('waves')
export const knotTool = builtIn('knot')
export const displaceTool = builtIn('displace')
export const cityTool = builtIn('city')
export const fabricTool = builtIn('fabric')
export const orbTool = builtIn('orb')
export const twistTool = builtIn('twist')
export const ribbonTool = builtIn('river')
export const importTool = builtIn('import')

export const tools: Tool<any, any>[] = [...builtIns]

export function getTool(id: string): Tool<any, any> | undefined {
    return tools.find((t) => t.id === id)
}

/** By a key without the node order: a stored graph can have the nodes of the template in another one. */
const builtInByKey = new Map(builtIns.map((t) => [unorderedStructureKey(t.structure), t]))
/** Compiled graphs of other structures, by structure key: at most `MAX_COMPILED`, the oldest goes first. */
const compiled = new Map<string, CompiledTool>()
const MAX_COMPILED = 16

/**
 * The sheet of the built-in template whose `core` node (id and type) the structure has, cut to the template nodes (id
 * and type) that the structure still has; none when no template has it. The core types of the templates differ.
 */
function sheetFor(s: GraphStructure): { specs?: Record<string, SpecOverride>; order?: readonly string[] } {
    const typeOf = new Map(s.nodes.map((n) => [n.id, n.type]))
    const t = templates.find((t) => t.graph.nodes.some((n) => n.id === 'core' && typeOf.get(n.id) === n.type))
    if (!t) return {}
    const kept = new Set(t.graph.nodes.filter((n) => typeOf.get(n.id) === n.type).map((n) => n.id))
    const ofKept = (ref: string) => kept.has(ref.slice(0, ref.indexOf('.')))
    const { specs, order } = sheetOf(t)
    return {
        specs: Object.fromEntries(Object.entries(specs).filter(([ref]) => ofKept(ref))),
        order: order?.filter(ofKept),
    }
}

/**
 * The tool of a graph structure: the built-in tool of that structure (in any node order), else the graph compiled (one
 * time). A graph with the core node of a built-in template (an edited built-in graph or a user template) keeps the
 * sheet of that template (`sheetFor`) and its own id: the id keys the prepared data.
 */
export function toolFor(structure: GraphStructure): CompiledTool {
    const key = structureKey(structure)
    const known = builtInByKey.get(unorderedStructureKey(structure)) ?? compiled.get(key)
    if (known) return known
    const tool = compileGraph(structure, getNodeType, sheetFor(structure))
    compiled.set(key, tool)
    if (compiled.size > MAX_COMPILED) compiled.delete(compiled.keys().next().value!)
    return tool
}

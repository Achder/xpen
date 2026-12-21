import type { Tool } from './define'
import { compileGraph } from './graph/compile'
import { structureKey, structureOf } from './graph/graph'
import { getNodeType } from './graph/nodes'
import type { CompiledTool, GraphStructure, SpecOverride } from './graph/types'
import { templates } from './templates'

// The studio tools: each built-in template compiled, with the template's id and name.
const builtIns = templates.map((t) => {
    // The default of a param is the template's value, then the template's own sheet on top.
    const specs: Record<string, SpecOverride> = {}
    for (const n of t.graph.nodes) {
        for (const [key, value] of Object.entries(n.params)) {
            const ref = `${n.id}.${key}`
            specs[ref] = { default: value, ...(t.specs && Object.hasOwn(t.specs, ref) ? t.specs[ref] : {}) }
        }
    }
    return compileGraph(structureOf(t.graph), getNodeType, { id: t.id, name: t.name, specs, order: t.order })
})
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

const builtInByKey = new Map(builtIns.map((t) => [structureKey(t.structure), t]))
/** Compiled graphs of other structures, by structure key: at most `MAX_COMPILED`, the oldest goes first. */
const compiled = new Map<string, CompiledTool>()
const MAX_COMPILED = 16

/** The tool of a graph structure: the built-in tool of that structure, else the graph compiled (one time). */
export function toolFor(structure: GraphStructure): CompiledTool {
    const key = structureKey(structure)
    const known = builtInByKey.get(key) ?? compiled.get(key)
    if (known) return known
    const tool = compileGraph(structure)
    compiled.set(key, tool)
    if (compiled.size > MAX_COMPILED) compiled.delete(compiled.keys().next().value!)
    return tool
}

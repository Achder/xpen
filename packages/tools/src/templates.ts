import { getNodeType } from './graph/nodes'
import type { Template } from './graph/types'
import { defaultParams } from './params'

/**
 * A built-in tool as a graph: the core node, its Position (unless the core places its art itself), the border and the
 * plot, each with its default values and every param exposed.
 */
export function coreTemplate(id: string, name: string, coreType: string, position: boolean): Template {
    const types: Record<string, string> = { core: coreType, place: 'position', plot: 'plot', border: 'border' }
    const chain = position ? ['core', 'place', 'border', 'plot'] : ['core', 'border', 'plot']
    const ids = position ? ['core', 'place', 'plot', 'border'] : ['core', 'plot', 'border']
    const nodes = ids.map((nodeId) => ({
        id: nodeId,
        type: types[nodeId],
        x: 220 * chain.indexOf(nodeId),
        y: 0,
        params: defaultParams(getNodeType(types[nodeId])!.params),
    }))
    return {
        id,
        name,
        graph: {
            version: 1,
            nodes,
            wires: chain.slice(1).map((to, i) => ({ from: chain[i], to, input: 'art' })),
            exposed: nodes.flatMap((n) => Object.keys(n.params).map((key) => `${n.id}.${key}`)),
        },
    }
}

/** The built-in tools, in the order of the tool picker. */
export const templates: Template[] = [
    coreTemplate('grid', 'Grid', 'grid', true),
    coreTemplate('swirly', 'Swirly', 'swirly', true),
    coreTemplate('squaddle', 'Squaddle', 'squaddle', true),
    coreTemplate('wordy', 'Wordy', 'wordy', true),
    coreTemplate('text', 'Text', 'text', false),
    coreTemplate('waves', 'Waves', 'waves', true),
    coreTemplate('knot', 'Knot', 'knot', true),
    coreTemplate('displace', 'Displace', 'displace', true),
    coreTemplate('city', 'City', 'city', false),
    coreTemplate('fabric', 'Fabric', 'fabric', true),
    coreTemplate('orb', 'Orb', 'orb', true),
    coreTemplate('twist', 'Twist', 'twist', true),
    coreTemplate('river', 'Ribbon', 'river', true),
    coreTemplate('import', 'Import', 'import', true),
]

export function getTemplate(id: string): Template | undefined {
    return templates.find((t) => t.id === id)
}

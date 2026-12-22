import { citySheet } from './city/city'
import type { ParamSchema } from './define'
import { displaceSheet } from './displace/displace'
import { fabricSheet } from './fabric/fabric'
import { getNodeType } from './graph/nodes'
import {
    cityChain,
    displaceChain,
    fabricChain,
    gridChain,
    knotChain,
    orbChain,
    ribbonChain,
    ringsChain,
    textChain,
    twistChain,
    wavesChain,
    type SplitStep,
} from './graph/splits'
import type { SpecOverride, Template } from './graph/types'
import { gridSheet } from './grid/grid'
import { knotSheet } from './knot/knot'
import { orbSheet } from './orb/orb'
import { defaultParams } from './params'
import { ribbonSheet } from './ribbon/ribbon'
import { squaddleSheet } from './squaddle/squaddle'
import { swirlySheet } from './swirly/swirly'
import { textSheet } from './text/text'
import { twistSheet } from './twist/twist'
import { wavesSheet } from './waves/waves'
import { wordySheet } from './wordy/wordy'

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

/**
 * A built-in template whose core is a chain: `<chain>` → place → border → plot, with the sheet of the old tool. A sheet
 * key belongs to the first chain node that has it; that node takes the sheet default, is exposed with it, and the sheet
 * gives the param order and its resets and hints, and its `visibleWhen` where the node has none. Chain params that the
 * sheet does not have are not exposed. `position: false`: no `place` node, for a source that places its art itself.
 */
export function splitTemplate(
    id: string,
    name: string,
    chain: readonly SplitStep[],
    sheet: ParamSchema,
    options: { position?: boolean } = {}
): Template {
    const ids = chain.map((step, i) => (i === 0 ? 'core' : `core-${step.suffix}`))
    const typeOf = new Map<string, string>(chain.map((step, i) => [ids[i], step.type]))
    typeOf.set('place', 'position').set('plot', 'plot').set('border', 'border')
    const schemaOf = (nodeId: string) => getNodeType(typeOf.get(nodeId)!)!.params as ParamSchema
    const owner = new Map<string, string>()
    for (const key of Object.keys(sheet)) {
        const at = ids.find((nodeId) => Object.hasOwn(schemaOf(nodeId), key))
        if (at === undefined) throw new Error(`No node of the ${name} chain has the param ${key}`)
        owner.set(key, at)
    }
    const placed = options.position === false ? ids : [...ids, 'place']
    const wired = [...placed, 'border', 'plot']
    const sheetValues = defaultParams(sheet)
    const nodes = [...placed, 'plot', 'border'].map((nodeId) => {
        const params = defaultParams(schemaOf(nodeId))
        for (const key of Object.keys(params)) if (owner.get(key) === nodeId) params[key] = sheetValues[key]
        return { id: nodeId, type: typeOf.get(nodeId)!, x: 220 * wired.indexOf(nodeId), y: 0, params }
    })
    const specs: Record<string, SpecOverride> = {}
    for (const [key, spec] of Object.entries(sheet)) {
        const over: SpecOverride = {}
        if (spec.kind === 'number' && spec.reset !== undefined) over.reset = spec.reset
        if (spec.hint !== undefined) over.hint = spec.hint
        // a rule of the sheet that the node lacks reads the flat values of the tool
        const ownRule = schemaOf(owner.get(key)!)[key].visibleWhen
        if (spec.visibleWhen !== undefined && ownRule === undefined) over.visibleWhen = spec.visibleWhen
        specs[`${owner.get(key)}.${key}`] = over
    }
    const inChain = new Set(ids)
    return {
        id,
        name,
        graph: {
            version: 1,
            nodes,
            wires: wired
                .slice(1)
                .map((to, i) => ({ from: wired[i], to, input: i + 1 < ids.length ? chain[i + 1].input : 'art' })),
            exposed: nodes.flatMap((n) =>
                Object.keys(n.params)
                    .filter((key) => !inChain.has(n.id) || owner.get(key) === n.id)
                    .map((key) => `${n.id}.${key}`)
            ),
        },
        specs,
        order: Object.keys(sheet).map((key) => `${owner.get(key)}.${key}`),
    }
}

/** The built-in tools, in the order of the tool picker. */
export const templates: Template[] = [
    splitTemplate('grid', 'Grid', gridChain, gridSheet),
    splitTemplate('swirly', 'Swirly', ringsChain('swirly-rings'), swirlySheet),
    splitTemplate('squaddle', 'Squaddle', ringsChain('squaddle-shapes'), squaddleSheet),
    splitTemplate('wordy', 'Wordy', ringsChain('wordy-copies'), wordySheet),
    splitTemplate('text', 'Text', textChain, textSheet, { position: false }),
    splitTemplate('waves', 'Waves', wavesChain, wavesSheet),
    splitTemplate('knot', 'Knot', knotChain, knotSheet),
    splitTemplate('displace', 'Displace', displaceChain, displaceSheet),
    splitTemplate('city', 'City', cityChain, citySheet, { position: false }),
    splitTemplate('fabric', 'Fabric', fabricChain, fabricSheet),
    splitTemplate('orb', 'Orb', orbChain, orbSheet),
    splitTemplate('twist', 'Twist', twistChain, twistSheet),
    // the id stays 'river' (the tool's earlier name), so saved documents, presets and graphs open
    splitTemplate('river', 'Ribbon', ribbonChain, ribbonSheet),
    coreTemplate('import', 'Import', 'import', true),
]

export function getTemplate(id: string): Template | undefined {
    return templates.find((t) => t.id === id)
}

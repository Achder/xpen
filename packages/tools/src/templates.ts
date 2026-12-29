import { citySheet } from './city/city'
import type { ParamSchema } from './define'
import { displaceSheet } from './displace/displace'
import { fabricSheet } from './fabric/fabric'
import { getNodeType } from './graph/nodes'
import {
    cityChain,
    displaceChain,
    expandSubGraphs,
    fabricChain,
    gridChain,
    knotChain,
    orbChain,
    paramKeys,
    partId,
    ribbonChain,
    ringsChain,
    subGraphs,
    textChain,
    twistChain,
    wavesChain,
    type SplitStep,
} from './graph/splits'
import type { Graph, SpecOverride, Template } from './graph/types'
import { gridSheet } from './grid/grid'
import { importSheet } from './import/tool'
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
 * A built-in template whose core is a chain: `<chain>` → place → border → plot, with the sheet of the old tool. A sheet
 * key belongs to the first chain node that has it; that node takes the sheet default, is exposed with it, and the sheet
 * gives the param order and its resets, hints and `visibleWhen` rules; a rule of the sheet wins over the node's own (on
 * a param that moves into a sub graph it must be the node's own).
 * Chain params that the sheet does not have are not exposed. `position: false`: no `place` node, for a source that
 * places its art itself. A chain node of an old type becomes its sub graph (`withSubGraphs`).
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
    const schemaOf = (nodeId: string): ParamSchema => {
        const type = typeOf.get(nodeId)!
        // an old type has the params of the sheet
        return getNodeType(type)?.params ?? Object.fromEntries(paramKeys(type).map((key) => [key, sheet[key]]))
    }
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
        // a rule of the sheet other than the node's own reads the flat values of the tool
        const ownRule = schemaOf(owner.get(key)!)[key].visibleWhen
        if (spec.visibleWhen !== undefined && spec.visibleWhen !== ownRule) over.visibleWhen = spec.visibleWhen
        specs[`${owner.get(key)}.${key}`] = over
    }
    const inChain = new Set(ids)
    const template: Template = {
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
    return withSubGraphs(template, sheet)
}

/**
 * The template with each node of an old type replaced by its sub graph, as a stored graph is. The params that move keep
 * their flat key and their look in the sheet; the nodes that they are now on have more general ones. Throws for a rule
 * of the sheet that such a param does not have on its new node: it would be lost.
 */
function withSubGraphs(t: Template, sheet: ParamSchema): Template {
    /** `<old node>.<key>` → the flat key and the new place. */
    const moved = new Map<string, { key: string; ref: string }>()
    for (const n of t.graph.nodes) {
        const sub = subGraphs.get(n.type)
        if (!sub) continue
        for (const [key, to] of Object.entries(sub.keys)) {
            const params: ParamSchema = getNodeType(sub.nodes.find((x) => x.suffix === to.suffix)!.type)!.params
            const rule = sheet[key]?.visibleWhen
            if (rule !== undefined && rule !== params[to.key].visibleWhen)
                throw new Error(`${t.name}: the rule of ${key} is lost in the sub graph; use usedWhen of an input`)
            moved.set(`${n.id}.${key}`, { key, ref: `${partId(n.id, to.suffix)}.${to.key}` })
        }
    }
    if (moved.size === 0) return t
    const specs = Object.entries(t.specs!).map(([ref, over]): [string, SpecOverride] => {
        const to = moved.get(ref)
        if (!to) return [ref, over]
        const spec = sheet[to.key]
        const look: SpecOverride = { ...over, key: to.key, label: spec.label }
        if (spec.section !== undefined) look.section = spec.section
        if (spec.kind === 'number') {
            Object.assign(look, { min: spec.min, max: spec.max, step: spec.step })
            if (spec.visual !== undefined) look.visual = spec.visual
        }
        return [to.ref, look]
    })
    return {
        ...t,
        graph: expandSubGraphs(t.graph) as Graph,
        specs: Object.fromEntries(specs),
        order: t.order!.map((ref) => moved.get(ref)?.ref ?? ref),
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
    splitTemplate('import', 'Import', [{ suffix: '', type: 'import', input: '' }], importSheet),
]

export function getTemplate(id: string): Template | undefined {
    return templates.find((t) => t.id === id)
}

import type { Geometry } from '@xpen/vector/geometry'
import type { VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamSpec, Tool } from './define'
import { draftPrepare } from './draft'
import { defaultParams } from './params'
import { getTool, tools } from './registry'
import { firstDifference, variantsOf } from './test-variants'

/** The tools with a real draft path: a draft must stay close to the full result and work everywhere the data goes. */
const DRAFTED = ['grid', 'squaddle', 'waves', 'fabric', 'displace', 'orb', 'blobs']

const frame = { w: 180, h: 267 }

function bounds(geometry: Geometry): [number, number, number, number] {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const { points } of geometry) {
        for (let i = 0; i < points.length; i += 2) {
            x0 = Math.min(x0, points[i])
            x1 = Math.max(x1, points[i])
            y0 = Math.min(y0, points[i + 1])
            y1 = Math.max(y1, points[i + 1])
        }
    }
    return [x0, y0, x1, y1]
}

const cases = DRAFTED.flatMap((id) => {
    const tool = getTool(id)!
    return variantsOf(tool).map((v) => ({ name: `${id} ${v.name}`, tool, params: v.params }))
})

describe('draft prepare', () => {
    it.each(cases)('$name', { timeout: 30_000 }, async ({ tool, params }) => {
        const ctx = { frame }
        const draft = draftPrepare(() => tool.prepare!(params, ctx))
        const draftData = await draft.value
        const fullData = await tool.prepare!(params, ctx)
        expect(draft.coarse).toBe(true)

        const full = tool.lineArt(params, ctx, fullData)
        const lines = tool.lineArt(params, ctx, draftData)
        expect(lines.length).toBeGreaterThan(0)
        const want = bounds(full)
        bounds(lines).forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1.5))
        expect(lines.length).toBeGreaterThanOrEqual(0.5 * full.length)
        expect(lines.length).toBeLessThanOrEqual(2 * full.length)

        if (tool.color) {
            let calls = 0
            const target = new Proxy({} as VectorTarget, { get: () => () => calls++ })
            tool.color(target, params, ctx, draftData)
            expect(calls).toBeGreaterThan(0)
        }
    })
})

/**
 * Default and dense params, and each toggle and select set to each of its other values: also the ones only line art
 * reads, since whether a difference in the data shows in the line art can depend on them.
 */
function exactCases(tool: Tool<any, any>) {
    const base = defaultParams(tool.params)
    const out = variantsOf(tool).map((v) => ({ name: `${tool.id} ${v.name}`, tool, params: v.params }))
    for (const [key, spec] of Object.entries<ParamSpec>(tool.params)) {
        const values =
            spec.kind === 'toggle' ? [!spec.default] : spec.kind === 'select' ? spec.options.map((o) => o.value) : []
        for (const value of values) {
            if (value !== base[key])
                out.push({ name: `${tool.id} ${key}=${value}`, tool, params: { ...base, [key]: value } })
        }
    }
    return out
}

// A draft result not marked coarse is plotted and exported as the final result, so it must be exactly the full one.
describe('draft prepare not marked coarse', () => {
    const all = tools.filter((t) => t.id !== 'import' && t.prepare).flatMap(exactCases)

    it.each(all)('$name', { timeout: 30_000 }, async ({ tool, params }) => {
        const ctx = { frame }
        const before = tool.lineArt(params, ctx, await tool.prepare!(params, ctx))
        const draft = draftPrepare(() => tool.prepare!(params, ctx))
        const draftData = await draft.value
        // A draft must not change a later full result (through a module-level cache, for example).
        const after = tool.lineArt(params, ctx, await tool.prepare!(params, ctx))
        expect(firstDifference(after, before)).toBeNull()
        if (!draft.coarse) expect(firstDifference(tool.lineArt(params, ctx, draftData), before)).toBeNull()
    })
})

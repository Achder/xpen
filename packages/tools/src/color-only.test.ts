import { describe, expect, it } from 'vitest'
import type { ParamSpec, ParamValue, Tool } from './define'
import { defaultParams } from './params'
import { tools } from './registry'
import { firstDifference } from './test-variants'

const frame = { w: 180, h: 267 }

/** Valid values other than the default for a param that only color reads. */
function otherValues(spec: ParamSpec): ParamValue[] {
    switch (spec.kind) {
        case 'toggle':
            return [!spec.default]
        case 'select':
            return spec.options.map((o) => o.value).filter((v) => v !== spec.default)
        case 'color':
            return [spec.default.toLowerCase() === '#123456' ? '#654321' : '#123456']
        case 'number':
            return [spec.min, spec.max].filter((v) => v !== spec.default)
        default:
            throw new Error(`No other values for a ${spec.kind} param`)
    }
}

function colorOnlyCases(tool: Tool<any, any>) {
    return Object.entries<ParamSpec>(tool.params)
        .filter(([, spec]) => spec.only === 'color')
        .flatMap(([key, spec]) =>
            otherValues(spec).map((value) => ({ name: `${tool.id} ${key}=${value}`, key, value }))
        )
}

// `only: 'color'` is a contract: the preview keeps the line art when such a param changes (`line-art.ts` in the app).
describe('params that only color reads', () => {
    const all = tools.filter((t) => colorOnlyCases(t).length > 0)

    it.each(all.map((tool) => ({ name: tool.id, tool })))('$name', { timeout: 30_000 }, async ({ tool }) => {
        const ctx = { frame }
        const base = defaultParams(tool.params)
        const data = tool.prepare ? await tool.prepare(base, ctx) : undefined
        const want = tool.lineArt(base, ctx, data)
        const deps: readonly string[] = tool.prepareDeps ?? []
        for (const { name, key, value } of colorOnlyCases(tool)) {
            const params = { ...base, [key]: value }
            expect(firstDifference(tool.lineArt(params, ctx, data), want), name).toBeNull()
            if (tool.prepare && !deps.includes(key)) expect(await tool.prepare(params, ctx), name).toEqual(data)
        }
    })
})

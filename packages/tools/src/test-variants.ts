import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Geometry } from '@xpen/vector/geometry'
import type { VectorTarget } from '@xpen/vector/types'
import { isMulti } from './border'
import type { ParamSchema, ParamSpec, ParamValue, Tool } from './define'
import { getNodeType } from './graph/nodes'
import { paramKeys, type SplitStep } from './graph/splits'
import type { NodeLookup } from './graph/types'
import { defaultParams } from './params'

/**
 * For tests: number params whose key or label matches are set to their max in the dense variant. The same rule as
 * the preview benchmark (`apps/desktop/src/bench/cases.ts`), which this package cannot import.
 */
const DENSE = /count|lines|density|rows|cols|rings|layers|steps|detail|slices|amount|number/i

/** For tests: the params of a built-in tool that its template does not expose, by template id, in tool order. */
export const hiddenParams: Record<string, string[]> = {
    swirly: ['fillAlphaScale', 'strokeAlphaScale'],
    squaddle: ['fillAlphaScale', 'strokeAlphaScale'],
}

export interface Variant {
    name: 'default' | 'dense'
    params: Record<string, ParamValue>
}

/** The default params of a tool and, when some param matches the dense rule, the dense params. */
export function variantsOf(tool: Tool<any, any>): Variant[] {
    const out: Variant[] = [{ name: 'default', params: defaultParams(tool.params) }]
    const dense = defaultParams(tool.params)
    let changed = false
    for (const [key, spec] of Object.entries<ParamSpec>(tool.params)) {
        if (spec.kind === 'number' && (DENSE.test(key) || DENSE.test(spec.label))) {
            dense[key] = spec.max
            changed = true
        }
    }
    if (changed) out.push({ name: 'dense', params: dense })
    return out
}

/** Where two line arts first differ (pen, point count or the exact value of a coordinate), or null when equal. */
export function firstDifference(a: Geometry, b: Geometry): string | null {
    if (a.length !== b.length) return `${a.length} lines vs ${b.length}`
    for (let i = 0; i < a.length; i++) {
        if (a[i].pen !== b[i].pen) return `line ${i}: pen ${a[i].pen} vs ${b[i].pen}`
        const [p, q] = [a[i].points, b[i].points]
        if (p.length !== q.length) return `line ${i}: ${p.length} values vs ${q.length}`
        for (let k = 0; k < p.length; k++) {
            if (!Object.is(p[k], q[k])) return `line ${i} value ${k}: ${p[k]} vs ${q[k]}`
        }
    }
    return null
}

/** sha256 (hex, first 16 characters) over the pen, the point count and the exact bits of every coordinate. */
export function hashOf(geometry: Geometry): string {
    const n = geometry.reduce((s, l) => s + 2 + l.points.length, 0)
    const values = new Float64Array(n)
    let k = 0
    for (const l of geometry) {
        values[k++] = l.pen
        values[k++] = l.points.length
        values.set(l.points, k)
        k += l.points.length
    }
    return createHash('sha256').update(new Uint8Array(values.buffer)).digest('hex').slice(0, 16)
}

/** sha256 (hex, first 16 characters) of a text. */
export function sha(text: string): string {
    return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

/** Hash of every colour call (method, arguments, style, in order) that `tool.color` makes. Key order of the styles is kept. */
export function recordColor(
    tool: Tool<any, any>,
    values: Record<string, ParamValue>,
    ctx: { frame: { w: number; h: number } },
    data: unknown
): string {
    const calls: unknown[] = []
    const target = new Proxy({} as VectorTarget, {
        get:
            (_, method: string) =>
            (...args: unknown[]) =>
                calls.push([method, args.slice(0, -1), args.at(-1)]),
    })
    tool.color!(target, values, ctx, data)
    // typed arrays and arrays give the same JSON
    return sha(JSON.stringify(calls, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as any) : v)))
}

/** The fields of a param spec that the pinned tests hash, in a fixed order (`options` and `maxLength` included). */
export function specRow(key: string, spec: ParamSpec): unknown[] {
    const s = spec as ParamSpec & Record<string, unknown>
    return [
        key,
        s.kind,
        s.label,
        s.section,
        s.default,
        s.min,
        s.max,
        s.step,
        s.reset,
        s.only,
        s.hint,
        s.unit,
        s.control,
        s.visual,
        s.tint,
        s.pair,
        s.options,
        s.maxLength,
    ]
}

/** The spec fields that a sheet may set apart from the node it takes a param from. */
const SHEET_ONLY = new Set(['default', 'reset', 'hint'])

/**
 * For tests: does each param of a split sheet that the source node (the first step) lacks have the spec of the first
 * later chain node that has the key? Every field but `default`, `reset` and `hint` must be equal (`visibleWhen` by
 * identity). A `visibleWhen` on the sheet is allowed where the node has none or only the multi-pen rule: the sheet can
 * show a key by the flat values of the tool, which the node cannot read. A mismatch is `<key>.<field>`, a key that no
 * chain node has is `<key>`.
 * `checked`: the keys compared with a node.
 */
export function sharedSpecMismatches(
    sheet: ParamSchema,
    chain: readonly SplitStep[],
    types: NodeLookup = getNodeType
): { checked: number; mismatches: string[] } {
    const source = paramKeys(chain[0].type, types)
    const shared = chain.slice(1).map((step) => types(step.type)!.params as ParamSchema)
    const mismatches: string[] = []
    let checked = 0
    for (const [key, spec] of Object.entries<ParamSpec>(sheet)) {
        if (source.includes(key)) continue
        const params = shared.find((p) => Object.hasOwn(p, key))
        if (!params) {
            mismatches.push(key)
            continue
        }
        const own = params[key] as ParamSpec & Record<string, unknown>
        const want = spec as ParamSpec & Record<string, unknown>
        for (const field of new Set([...Object.keys(own), ...Object.keys(want)])) {
            // a sheet may be stricter than the multi-pen rule of a node
            const sheetRule = own.visibleWhen === undefined || own.visibleWhen === isMulti
            if (SHEET_ONLY.has(field) || (field === 'visibleWhen' && sheetRule)) continue
            if (!isDeepStrictEqual(own[field], want[field])) mismatches.push(`${key}.${field}`)
        }
        checked++
    }
    return { checked, mismatches }
}

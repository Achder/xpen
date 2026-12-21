import { createHash } from 'node:crypto'
import type { Geometry } from '@xpen/vector/geometry'
import type { VectorTarget } from '@xpen/vector/types'
import type { ParamSpec, ParamValue, Tool } from './define'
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

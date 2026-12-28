import {
    isImageValue,
    type Handle,
    type Mode,
    type NumberSpec,
    type ParamSchema,
    type ParamSpec,
    type ParamValue,
    type Tool,
} from './define'
import { isPenSlot } from './pens'
import type { Size } from '@xpen/vector/types'

type Values = Record<string, ParamValue>

function defaultOf(spec: ParamSpec): ParamValue {
    if (spec.kind === 'file' || spec.kind === 'image') return null
    if (spec.kind === 'checklist') return [...spec.default]
    if (spec.kind === 'handles') return spec.default.map((h) => ({ ...h }))
    if (spec.kind === 'point') return { ...spec.default }
    if (spec.kind === 'penList') return [...spec.default]
    if (spec.kind === 'penMap') return {}
    return spec.default
}

export function defaultParams(schema: ParamSchema): Values {
    const out: Values = {}
    for (const key of Object.keys(schema)) out[key] = defaultOf(schema[key])
    return out
}

/** Digits after the decimal point, e.g. 2 for 0.05 and 7 for 1e-7. */
function decimalsOf(n: number): number {
    const [mantissa, exponent] = String(n).split('e')
    const fraction = mantissa.split('.')[1]?.length ?? 0
    return Math.max(0, fraction - Number(exponent ?? 0))
}

/** Clamps to [min, max] on the step grid counted from min, rounded to the step's decimals (no float noise). */
function snapToStep(spec: { min: number; max: number; step: number }, v: number): number {
    const clamped = Math.min(spec.max, Math.max(spec.min, v))
    if (!(spec.step > 0)) return clamped
    const decimals = Math.min(100, Math.max(decimalsOf(spec.step), decimalsOf(spec.min)))
    const at = (k: number) => Number((spec.min + k * spec.step).toFixed(decimals))
    const k = Math.round((clamped - spec.min) / spec.step)
    // When max is off the grid, rounding up can pass it: take the step below.
    return at(k) > spec.max ? at(k - 1) : at(k)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function sanitizeHandles(spec: Extract<ParamSpec, { kind: 'handles' }>, raw: unknown): Handle[] {
    const items: Handle[] = []
    if (Array.isArray(raw)) {
        for (const item of raw) {
            if (typeof item !== 'object' || item === null) continue
            const { x, y, radius } = item as Record<string, unknown>
            if (![x, y, radius].every((v) => typeof v === 'number' && Number.isFinite(v))) continue
            items.push({
                x: clamp(x as number, -1, 2),
                y: clamp(y as number, -1, 3),
                radius: clamp(radius as number, -2, 2),
            })
        }
    }
    return items.length > 0 ? items.slice(0, spec.maxCount) : (defaultOf(spec) as Handle[])
}

function sanitizeOne(spec: ParamSpec, raw: unknown): ParamValue {
    switch (spec.kind) {
        case 'number':
            if (typeof raw !== 'number' || !Number.isFinite(raw)) return spec.default
            return spec.exact ? clamp(raw, spec.min, spec.max) : snapToStep(spec, raw)
        case 'seed':
            return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 1 ? raw : spec.default
        case 'color':
            return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : spec.default
        case 'select':
            return typeof raw === 'string' && spec.options.some((o) => o.value === raw) ? raw : spec.default
        case 'text':
            if (typeof raw !== 'string') return spec.default
            return spec.maxLength === undefined ? raw : raw.slice(0, spec.maxLength)
        case 'toggle':
            return typeof raw === 'boolean' ? raw : spec.default
        case 'file':
        case 'image':
            return null
        case 'checklist':
            return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [...spec.default]
        case 'handles':
            return sanitizeHandles(spec, raw)
        case 'point': {
            const { x, y } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
            if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
                return { ...spec.default }
            }
            return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) }
        }
        case 'pen':
            return isPenSlot(raw) ? raw : spec.default
        case 'penList':
            return Array.isArray(raw) && raw.length > 0 && raw.every(isPenSlot) ? [...raw] : [...spec.default]
        case 'penMap': {
            const out: Record<string, number> = {}
            if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
                for (const [k, v] of Object.entries(raw)) if (isPenSlot(v)) out[k] = v
            }
            return out
        }
    }
}

/** Coerce untrusted (persisted) values to the schema; unknown keys are dropped. */
export function sanitizeParams(schema: ParamSchema, raw: unknown): Values {
    const src = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const out: Values = {}
    for (const key of Object.keys(schema)) {
        out[key] = Object.hasOwn(src, key) ? sanitizeOne(schema[key], src[key]) : defaultOf(schema[key])
    }
    return out
}

/** The slider ends for these values: sorted, inside the range of the spec. They can be equal. */
export function sliderEnds(spec: NumberSpec, values: Values): { min: number; max: number } {
    if (!spec.slider) return { min: spec.min, max: spec.max }
    const end = (at: number | string) => clamp(typeof at === 'string' ? (values[at] as number) : at, spec.min, spec.max)
    const [a, b] = [end(spec.slider.min), end(spec.slider.max)]
    return { min: Math.min(a, b), max: Math.max(a, b) }
}

/** The range the slider shows: its ends, or `min` and `max` of the spec when they are equal. */
export function sliderRange(spec: NumberSpec, values: Values): { min: number; max: number } {
    const ends = sliderEnds(spec, values)
    return ends.min === ends.max ? { min: spec.min, max: spec.max } : ends
}

export function visibleParams(schema: ParamSchema, values: Values, mode: Mode): string[] {
    return Object.keys(schema).filter((key) => {
        const spec = schema[key]
        if (spec.only !== undefined && spec.only !== mode) return false
        return spec.visibleWhen?.(values) !== false
    })
}

/** A value as it goes into a JSON key. Pixels are never stringified: the id names the image. */
export const keyValue = (v: ParamValue) => (isImageValue(v) ? 'image:' + v.id : v)

export function prepareKey(tool: Tool<any, any>, values: Values, frame: Size): string {
    const key: unknown[] = [tool.id, (tool.prepareDeps ?? []).map((k: string) => keyValue(values[k]))]
    if (tool.prepareUsesFrame) key.push(frame)
    return JSON.stringify(key)
}

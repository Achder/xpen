import type { Connection, PlotterInstance, SerialPortInfo, SpeedSpec } from '@xpen/api-client'
import type { PenStyle } from '@xpen/vector/line-art-svg'
import { parseMm } from '../../lib/numbers'

/** Lowercase slug of the name, made unique against `existing` with -2, -3, … */
export function slugId(name: string, existing: string[]): string {
    const base =
        name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'plotter'
    if (!existing.includes(base)) return base
    for (let n = 2; ; n++) {
        const candidate = `${base}-${n}`
        if (!existing.includes(candidate)) return candidate
    }
}

export function validateSpeed(text: string, spec: SpeedSpec): { value: number | null; error?: string } {
    if (text.trim() === '') return { value: null }
    const n = parseMm(text)
    if (n === null || n < spec.min || n > spec.max) {
        return { value: null, error: `Between ${spec.min} and ${spec.max} ${spec.unit}` }
    }
    return { value: n }
}

export const SIMULATED = 'simulated'

export function portOptions(ports: SerialPortInfo[], current: Connection): { value: string; label: string }[] {
    const options = ports.map((p) => ({ value: p.name, label: p.name }))
    if (current.kind === 'serial' && !ports.some((p) => p.name === current.port)) {
        options.push({ value: current.port, label: `${current.port} (not found)` })
    }
    options.push({ value: SIMULATED, label: 'Simulated' })
    return options
}

/** Inverse of the port Select's value. */
export function connectionFor(value: string, baud: number | null): Connection {
    return value === SIMULATED ? { kind: 'simulated' } : { kind: 'serial', port: value, baud }
}

/** Writes `pens[i]` to slot `i + 1`; other slots stay as they are. */
export function withPens(instance: PlotterInstance, pens: readonly PenStyle[]): PlotterInstance {
    const written = pens.map((p, i) => ({ slot: i + 1, ...p }))
    return { ...instance, pens: [...instance.pens.filter((p) => p.slot > pens.length), ...written] }
}

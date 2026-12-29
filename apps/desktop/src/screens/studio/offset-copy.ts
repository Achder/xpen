// The offset copy: the same artwork with some line-art params nudged at random, plotted before the original (often
// with another pen color) on the same sheet.
import { PLACEMENT_KEYS, sanitizeParams, visibleParams, type ParamValue, type Point } from '@xpen/tools'
import type { PackedGeometry } from '@xpen/vector/packed'
import type { AnyTool } from './prepare-runner'

/** The share of params that change. */
const CHANCE = 0.6
/** The offset strength (%) the amounts below are for; the strength slider scales them. */
export const DEFAULT_STRENGTH = 25
/** How far a number moves at most at the default strength: this part of its value, or of its range when larger. */
const OF_VALUE = 0.08
const OF_RANGE = 0.03
/** How far a point moves at most at the default strength, in frame fractions. */
const POINT_SHIFT = 0.02

/** A small seeded PRNG (mulberry32): the same seed gives the same copy. */
function random(seed: number): () => number {
    let a = Math.floor(seed * 2 ** 32) >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
    }
}

/** The params the copy may change: visible number and point params that line art reads, except the Position params (the copy stays where the original is). */
function nudgeable(tool: AnyTool, params: Record<string, ParamValue>): string[] {
    return visibleParams(tool.params, params, 'lineArt').filter((k) => {
        if (PLACEMENT_KEYS.includes(k)) return false
        const kind = tool.params[k].kind
        return kind === 'number' || kind === 'point'
    })
}

/** True when the tool has params an offset copy can change. */
export function canOffset(tool: AnyTool, params: Record<string, ParamValue>): boolean {
    return tool.offsetCopy !== undefined || nudgeable(tool, params).length > 0
}

/**
 * `params` with some number and point params moved a little at random (`seed` in [0, 1) picks which and how far),
 * snapped to their steps and ranges. `strength` (%, 0–100) scales how far; the same seed moves the same params the
 * same way. Seeds, colors, choices and files stay, so it stays the same artwork.
 * A tool with its own `offsetCopy` says what changes instead.
 */
export function offsetParams(
    tool: AnyTool,
    params: Record<string, ParamValue>,
    seed: number,
    strength = DEFAULT_STRENGTH
): Record<string, ParamValue> {
    const next = random(seed)
    if (tool.offsetCopy) {
        const changed = tool.offsetCopy(params, Math.min(100, Math.max(0, strength)) / 100, next)
        return { ...params, ...sanitizeParams(tool.params, { ...params, ...changed }) }
    }
    const k = Math.max(0, strength) / DEFAULT_STRENGTH
    const out = { ...params }
    for (const key of nudgeable(tool, params)) {
        // Both draws always happen, so one param's kind does not change the others' values.
        const pick = next()
        const a = next() * 2 - 1
        const b = next() * 2 - 1
        if (pick >= CHANCE) continue
        const spec = tool.params[key]
        if (spec.kind === 'number') {
            const v = params[key] as number
            const amp = k * Math.max(Math.abs(v) * OF_VALUE, (spec.max - spec.min) * OF_RANGE, spec.step)
            out[key] = sanitizeParams({ [key]: spec }, { [key]: v + a * amp })[key]
        } else {
            const p = params[key] as Point
            out[key] = sanitizeParams(
                { [key]: spec },
                { [key]: { x: p.x + a * k * POINT_SHIFT, y: p.y + b * k * POINT_SHIFT } }
            )[key]
        }
    }
    return out
}

/** The pen slots the plotter holds. */
const SLOTS = 8

/** The copy's pen for original pen `p`: the lowest slot above it (wrapping 8 to 1) that the original does not use. */
export function defaultCopyPen(p: number, used: ReadonlySet<number>): number {
    for (let i = 1; i < SLOTS; i++) {
        const slot = ((p - 1 + i) % SLOTS) + 1
        if (!used.has(slot)) return slot
    }
    return (p % SLOTS) + 1
}

/** The most offset copies a tool can have. */
export const MAX_COPIES = 3

/**
 * One entry per pen of the original (`used`) or of the copy (`copyPens`, a nudged param can add parts): the chosen
 * copy pen, else the default, which avoids the pens in `avoid` (the original's, and an earlier copy's). Pens no
 * longer used are dropped.
 */
export function copyPenMap(
    used: ReadonlySet<number>,
    chosen: Record<number, number>,
    copyPens: Iterable<number> = [],
    avoid: ReadonlySet<number> = used
): Record<number, number> {
    const map: Record<number, number> = {}
    for (const p of [...used, ...copyPens]) map[p] = chosen[p] ?? defaultCopyPen(p, avoid)
    return map
}

/** The lines of all `parts` in one geometry, in order; null for none. */
export function joinGeometry(parts: PackedGeometry[]): PackedGeometry | null {
    if (parts.length === 0) return null
    if (parts.length === 1) return parts[0]
    const points = new Float64Array(parts.reduce((n, g) => n + g.points.length, 0))
    const ends = new Uint32Array(parts.reduce((n, g) => n + g.ends.length, 0))
    const pens = new Uint8Array(ends.length)
    let pi = 0
    let li = 0
    for (const g of parts) {
        points.set(g.points, pi)
        for (let i = 0; i < g.ends.length; i++) ends[li + i] = g.ends[i] + pi
        pens.set(g.pens, li)
        pi += g.points.length
        li += g.ends.length
    }
    return { points, ends, pens }
}

/** `g` with each line's pen replaced through `map` (a pen not in it stays); a new `pens` array, shared points. */
export function remapPens(g: PackedGeometry, map: Record<number, number>): PackedGeometry {
    return { points: g.points, ends: g.ends, pens: g.pens.map((p) => map[p] ?? p) }
}

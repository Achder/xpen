import {
    defaultParams,
    getTool,
    isImageValue,
    modesOf,
    sanitizeParams,
    tools,
    type ImportFile,
    type Mode,
    type ParamValue,
} from '@xpen/tools'
import { temporal } from 'zundo'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorage } from '../lib/storage'

export type Layout = 'reachable' | 'sheet'
type Params = Record<string, Record<string, ParamValue>>

export interface StudioState {
    toolId: string
    mode: Mode
    layout: Layout
    /** Per tool id, always sanitized. */
    params: Params
    /** Per tool id: its offset copies, at most `MAX_OFFSET_COPIES`; absent = none. Persisted, not undoable. */
    offsetCopies: Record<string, OffsetCopy[]>
    /** How far the offset copy moves its params, % (see `offsetParams`). Persisted, not undoable. */
    offsetStrength: number
    /** An unknown id is ignored; the mode falls back to the tool's first mode if it lacks the current one. */
    setTool(id: string): void
    /** Ignored if the current tool lacks the mode. */
    setMode(m: Mode): void
    setLayout(l: Layout): void
    setParam(toolId: string, key: string, value: ParamValue): void
    resetParams(toolId: string): void
    /** Gives the tool's copy `index` a new random seed (its pens stay); `index` = the count adds a copy, up to the limit. */
    newOffsetCopy(toolId: string, index: number): void
    /** Removes the tool's copy `index`; later copies move up. */
    removeOffsetCopy(toolId: string, index: number): void
    /** Plots the original's pen `from` with pen `to` in the tool's copy `index`. */
    setOffsetPen(toolId: string, index: number, from: number, to: number): void
    /**
     * Stores `maps` (one per copy, as shown) as the copies' chosen pens, so a later change to one copy or to the
     * original does not move the default pens of the others. Bad entries are dropped.
     */
    keepOffsetPens(toolId: string, maps: Record<number, number>[]): void
    /** Clamped to 0–100; a non-finite value is ignored. */
    setOffsetStrength(v: number): void
    /**
     * One undo step. Missing params take their defaults, unknown keys are dropped, and the tool's file or image (and the
     * pens of its layers) is kept. With `offset` (untrusted, sanitized) the tool's offset copies and the strength are
     * replaced too; without it (a preset saved before presets held copies) they stay.
     */
    applyPreset(toolId: string, values: Record<string, ParamValue>, offset?: unknown): void
    /** Until endEdit, every setParam is part of one undo step (a drag). A begin inside a gesture continues it. */
    beginEdit(): void
    /** Ends the gesture; a no-op without a begin. */
    endEdit(): void
}

/** setParam calls closer together than this merge into one undo step (a slider drag). */
const UNDO_MERGE_MS = 400
const UNDO_LIMIT = 100
const DEFAULT_MODE: Mode = 'lineArt'
const DEFAULT_LAYOUT: Layout = 'reachable'
/** One offset copy: its seed (see `offsetParams`) and the copy pen chosen for each original pen (see `copyPenMap`). */
export interface OffsetCopy {
    seed: number
    pens: Record<number, number>
}

/** Matches `MAX_COPIES` in the Studio's offset-copy module. */
const MAX_OFFSET_COPIES = 3
/** Matches `DEFAULT_STRENGTH` in the Studio's offset-copy module (state does not import screens). */
const DEFAULT_OFFSET_STRENGTH = 25
const validStrength = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The offset copies and strength a preset holds. */
export interface PresetOffset {
    copies: OffsetCopy[]
    strength: number
}

const isSlot = (n: number) => Number.isInteger(n) && n >= 1 && n <= 8

/** `v` as a preset offset (bad copies and pen entries dropped, at most `MAX_OFFSET_COPIES`), or null when unusable. */
export function sanitizeOffset(v: unknown): PresetOffset | null {
    if (!isRecord(v) || !Array.isArray(v.copies) || !validStrength(v.strength)) return null
    const copies = v.copies
        .filter((c): c is { seed: number; pens: unknown } => isRecord(c) && typeof c.seed === 'number')
        .filter((c) => c.seed >= 0 && c.seed < 1)
        .slice(0, MAX_OFFSET_COPIES)
        .map((c) => {
            const pens: Record<number, number> = {}
            if (isRecord(c.pens)) {
                for (const [from, to] of Object.entries(c.pens)) {
                    const f = Number(from)
                    if (isSlot(f) && typeof to === 'number' && isSlot(to)) pens[f] = to
                }
            }
            return { seed: c.seed, pens }
        })
    return { copies, strength: Math.min(100, Math.max(0, v.strength)) }
}

function allDefaults(): Params {
    return Object.fromEntries(tools.map((t) => [t.id, defaultParams(t.params)]))
}

function initialData() {
    return {
        toolId: tools[0].id,
        mode: DEFAULT_MODE,
        layout: DEFAULT_LAYOUT,
        params: allDefaults(),
        offsetCopies: {} as Record<string, OffsetCopy[]>,
        offsetStrength: DEFAULT_OFFSET_STRENGTH,
    }
}

function modeFor(toolId: string, mode: Mode): Mode {
    const modes = modesOf(getTool(toolId)!)
    return modes.includes(mode) ? mode : modes[0]
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isImportFile(v: unknown): v is ImportFile {
    return isRecord(v) && typeof v.name === 'string' && typeof v.text === 'string'
}

/** Params without file or image values (their contents are never persisted; an image is stored as null). */
function withoutFiles(params: Params): Params {
    const out: Params = {}
    for (const [toolId, values] of Object.entries(params)) {
        const schema = getTool(toolId)?.params ?? {}
        out[toolId] = Object.fromEntries(
            Object.entries(values)
                .filter(([key]) => schema[key]?.kind !== 'file')
                .map(([key, v]) => [key, schema[key]?.kind === 'image' ? null : v])
        )
    }
    return out
}

/** The values without file or image params, which a preset never holds. */
export function presetParams(toolId: string, values: Record<string, ParamValue>): Record<string, ParamValue> {
    const schema = getTool(toolId)?.params ?? {}
    return Object.fromEntries(
        Object.entries(values).filter(([key]) => schema[key]?.kind !== 'file' && schema[key]?.kind !== 'image')
    )
}

/** Rebuilds the state from untrusted storage: unknown tool → the first tool, every tool's params sanitized. */
function fromStorage(persisted: unknown) {
    const p = isRecord(persisted) ? persisted : {}
    const toolId = typeof p.toolId === 'string' && getTool(p.toolId) ? p.toolId : tools[0].id
    const mode = p.mode === 'color' || p.mode === 'lineArt' ? p.mode : DEFAULT_MODE
    const layout = p.layout === 'reachable' || p.layout === 'sheet' ? p.layout : DEFAULT_LAYOUT
    const stored = isRecord(p.params) ? p.params : {}
    const params = Object.fromEntries(tools.map((t) => [t.id, sanitizeParams(t.params, stored[t.id])]))
    const offsetStrength = validStrength(p.offsetStrength)
        ? Math.min(100, Math.max(0, p.offsetStrength))
        : DEFAULT_OFFSET_STRENGTH
    const storedCopies = isRecord(p.offsetCopies) ? p.offsetCopies : {}
    const offsetCopies: Record<string, OffsetCopy[]> = {}
    for (const t of tools) {
        const copies = sanitizeOffset({ copies: storedCopies[t.id], strength: 0 })?.copies
        if (copies?.length) offsetCopies[t.id] = copies
    }
    return { toolId, mode: modeFor(toolId, mode), layout, params, offsetCopies, offsetStrength }
}

// Undo grouping. setParam flags its own sets; a flagged set within UNDO_MERGE_MS of the previous flagged set, with
// the undo history unchanged since then (no undo, redo or other step in between), adds no new undo entry, so the
// entry recorded by the first set of the burst (the pre-burst params) stays the one undo returns to.
let paramEdit = false
let lastEdit: { at: number; top: unknown } | null = null
// Inside a gesture (beginEdit..endEdit) only the first flagged set is recorded, however far apart the sets are.
let gesture: { recorded: boolean } | null = null

export const useStudio = create<StudioState>()(
    persist(
        temporal(
            (set, get) => ({
                ...initialData(),
                setTool(id) {
                    if (!getTool(id)) return
                    set({ toolId: id, mode: modeFor(id, get().mode) })
                },
                setMode(m) {
                    if (modeFor(get().toolId, m) !== m) return
                    set({ mode: m })
                },
                setLayout(l) {
                    set({ layout: l })
                },
                setParam(toolId, key, value) {
                    const spec = getTool(toolId)?.params[key]
                    if (!spec) return
                    const next =
                        spec.kind === 'file'
                            ? isImportFile(value)
                                ? value
                                : null
                            : spec.kind === 'image'
                              ? isImageValue(value)
                                  ? value
                                  : null
                              : sanitizeParams({ [key]: spec }, { [key]: value })[key]
                    const current = get().params
                    if (current[toolId][key] === next) return
                    paramEdit = true
                    try {
                        set({ params: { ...current, [toolId]: { ...current[toolId], [key]: next } } })
                    } finally {
                        paramEdit = false
                    }
                },
                beginEdit() {
                    gesture ??= { recorded: false }
                },
                endEdit() {
                    if (!gesture) return
                    gesture = null
                    lastEdit = null
                },
                resetParams(toolId) {
                    const tool = getTool(toolId)
                    if (!tool) return
                    set((s) => ({ params: { ...s.params, [toolId]: defaultParams(tool.params) } }))
                },
                newOffsetCopy(toolId, index) {
                    if (!getTool(toolId)) return
                    const copies = [...(get().offsetCopies[toolId] ?? [])]
                    if (!Number.isInteger(index) || index < 0 || index > copies.length || index >= MAX_OFFSET_COPIES)
                        return
                    copies[index] = { seed: Math.random(), pens: copies[index]?.pens ?? {} }
                    set((s) => ({ offsetCopies: { ...s.offsetCopies, [toolId]: copies } }))
                },
                setOffsetStrength(v) {
                    if (!validStrength(v)) return
                    set({ offsetStrength: Math.min(100, Math.max(0, v)) })
                },
                removeOffsetCopy(toolId, index) {
                    set((s) => {
                        const copies = (s.offsetCopies[toolId] ?? []).filter((_, i) => i !== index)
                        const offsetCopies = { ...s.offsetCopies, [toolId]: copies }
                        if (copies.length === 0) delete offsetCopies[toolId]
                        return { offsetCopies }
                    })
                },
                setOffsetPen(toolId, index, from, to) {
                    set((s) => {
                        const copies = s.offsetCopies[toolId]
                        if (!copies?.[index]) return {}
                        const next = copies.map((c, i) => (i === index ? { ...c, pens: { ...c.pens, [from]: to } } : c))
                        return { offsetCopies: { ...s.offsetCopies, [toolId]: next } }
                    })
                },
                keepOffsetPens(toolId, maps) {
                    set((s) => {
                        const copies = s.offsetCopies[toolId]
                        if (!copies) return {}
                        const next = copies.map((c, i) => {
                            const pens = { ...c.pens }
                            for (const [from, to] of Object.entries(maps[i] ?? {})) {
                                const f = Number(from)
                                if (isSlot(f) && isSlot(to)) pens[f] = to
                            }
                            return { ...c, pens }
                        })
                        return { offsetCopies: { ...s.offsetCopies, [toolId]: next } }
                    })
                },
                applyPreset(toolId, values, offset) {
                    const tool = getTool(toolId)
                    if (!tool) return
                    get().endEdit()
                    const o = offset === undefined ? null : sanitizeOffset(offset)
                    set((s) => {
                        const copies = o ? { ...s.offsetCopies, [toolId]: o.copies } : s.offsetCopies
                        if (o && o.copies.length === 0) delete copies[toolId]
                        const kept = Object.fromEntries(
                            Object.entries(s.params[toolId]).filter(
                                ([key]) =>
                                    tool.params[key]?.kind === 'file' ||
                                    tool.params[key]?.kind === 'image' ||
                                    tool.params[key]?.kind === 'penMap'
                            )
                        )
                        return {
                            params: {
                                ...s.params,
                                [toolId]: { ...sanitizeParams(tool.params, presetParams(toolId, values)), ...kept },
                            },
                            ...(o ? { offsetCopies: copies, offsetStrength: o.strength } : {}),
                        }
                    })
                },
            }),
            {
                partialize: (s) => ({ params: s.params }),
                equality: (a, b) => a.params === b.params,
                limit: UNDO_LIMIT,
                handleSet:
                    (handleSet) =>
                    (...args) => {
                        const history = useStudio.temporal.getState()
                        const now = Date.now()
                        const inGesture = paramEdit && gesture !== null
                        const merge = inGesture
                            ? gesture!.recorded
                            : paramEdit &&
                              lastEdit !== null &&
                              now - lastEdit.at < UNDO_MERGE_MS &&
                              history.pastStates.at(-1) === lastEdit.top &&
                              history.futureStates.length === 0
                        // zundo types the wrapped handler as setState, but it is called with these same four arguments.
                        if (!merge) (handleSet as unknown as (...a: typeof args) => void)(...args)
                        if (inGesture) gesture!.recorded = true
                        lastEdit =
                            paramEdit && !inGesture
                                ? { at: now, top: useStudio.temporal.getState().pastStates.at(-1) }
                                : null
                    },
            }
        ),
        {
            name: 'xpen-studio',
            version: 1,
            storage: createJSONStorage(() => settingsStorage()),
            partialize: (s) => ({
                toolId: s.toolId,
                mode: s.mode,
                layout: s.layout,
                params: withoutFiles(s.params),
                offsetCopies: s.offsetCopies,
                offsetStrength: s.offsetStrength,
            }),
            // Any stored shape is sanitized in merge, so older versions need no migration.
            migrate: (persisted) => persisted,
            merge: (persisted, current) => ({ ...current, ...fromStorage(persisted) }),
            // Hydration is not an edit: it must not be undoable.
            onRehydrateStorage: () => () => {
                lastEdit = null
                useStudio.temporal.getState().clear()
            },
        }
    )
)

export function currentParams(s: StudioState): Record<string, ParamValue> {
    return s.params[s.toolId]
}

/** Test helper: restores the defaults and clears the undo history. */
export function resetStudioStore() {
    useStudio.setState(initialData())
    lastEdit = null
    gesture = null
    useStudio.temporal.getState().clear()
}

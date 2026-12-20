import {
    getNodeType,
    getTemplate,
    graphFromValues,
    isImageValue,
    modesOf,
    sanitizeGraph,
    sanitizeParams,
    templates,
    toolOf,
    valuesOf,
    withoutFiles,
    withValue,
    type CompiledTool,
    type Graph,
    type ImportFile,
    type Mode,
    type ParamValue,
} from '@xpen/tools'
import { temporal } from 'zundo'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorageFrom } from '../lib/storage'

export type Layout = 'reachable' | 'sheet'

export interface StudioState {
    templateId: string
    mode: Mode
    layout: Layout
    /** The working graph of each template, by template id; always sanitized. */
    graphs: Record<string, Graph>
    /** Per template id: its offset copies, at most `MAX_OFFSET_COPIES`; absent = none. Persisted, not undoable. */
    offsetCopies: Record<string, OffsetCopy[]>
    /** How far the offset copy moves its params, % (see `offsetParams`). Persisted, not undoable. */
    offsetStrength: number
    /** An unknown id is ignored; the mode falls back to the tool's first mode if it lacks the current one. */
    setTemplate(id: string): void
    /** Ignored if the current tool lacks the mode. */
    setMode(m: Mode): void
    setLayout(l: Layout): void
    /** `key` is a flat param key of the template's tool (`toolOf` its working graph). */
    setParam(templateId: string, key: string, value: ParamValue): void
    /** The working graph becomes the template's graph. */
    resetParams(templateId: string): void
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
     * One undo step. The untrusted `graph` is sanitized (unusable: nothing changes) and becomes the working graph, but
     * each node keeps its file, image and layer pens (from the node of the same id and type). With `offset` (untrusted,
     * sanitized) the offset copies and the strength are replaced too; without it (an older preset) they stay.
     */
    applyPreset(templateId: string, graph: unknown, offset?: unknown): void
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

function templateGraphs(): Record<string, Graph> {
    return Object.fromEntries(templates.map((t) => [t.id, t.graph]))
}

function initialData() {
    return {
        templateId: templates[0].id,
        mode: DEFAULT_MODE,
        layout: DEFAULT_LAYOUT,
        graphs: templateGraphs(),
        offsetCopies: {} as Record<string, OffsetCopy[]>,
        offsetStrength: DEFAULT_OFFSET_STRENGTH,
    }
}

function modeFor(graph: Graph, mode: Mode): Mode {
    const modes = modesOf(toolOf(graph))
    return modes.includes(mode) ? mode : modes[0]
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isImportFile(v: unknown): v is ImportFile {
    return isRecord(v) && typeof v.name === 'string' && typeof v.text === 'string'
}

/** The kinds a preset never holds: the working graph keeps them when a preset is applied. */
const KEPT_KINDS = new Set(['file', 'image', 'penMap'])

/** `next` with the file, image and layer-pen values of the nodes of `current` with the same id and type. */
function keepFiles(next: Graph, current: Graph): Graph {
    return {
        ...next,
        nodes: next.nodes.map((node) => {
            const old = current.nodes.find((n) => n.id === node.id && n.type === node.type)
            const schema = getNodeType(node.type)?.params ?? {}
            const kept = Object.keys(schema).filter((k) => KEPT_KINDS.has(schema[k].kind))
            if (!old || kept.length === 0) return node
            return { ...node, params: { ...node.params, ...Object.fromEntries(kept.map((k) => [k, old.params[k]])) } }
        }),
    }
}

/**
 * Rebuilds the state from untrusted storage: an unknown template → the first one; each template's stored graph is
 * sanitized (unusable → the template's graph); old stored flat params (version 1) are put on the template's graph.
 */
function fromStorage(persisted: unknown) {
    const p = isRecord(persisted) ? persisted : {}
    // Version 1 stored the template id as `toolId`.
    const stored = [p.templateId, p.toolId].find((id): id is string => typeof id === 'string' && !!getTemplate(id))
    const templateId = stored ?? templates[0].id
    const mode = p.mode === 'color' || p.mode === 'lineArt' ? p.mode : DEFAULT_MODE
    const layout = p.layout === 'reachable' || p.layout === 'sheet' ? p.layout : DEFAULT_LAYOUT
    const storedGraphs = isRecord(p.graphs) ? p.graphs : {}
    const storedParams = isRecord(p.params) ? p.params : {}
    const graphs = Object.fromEntries(
        templates.map((t) => [
            t.id,
            storedGraphs[t.id] !== undefined
                ? (sanitizeGraph(storedGraphs[t.id]) ?? t.graph)
                : storedParams[t.id] !== undefined
                  ? graphFromValues(t.graph, storedParams[t.id])
                  : t.graph,
        ])
    )
    const offsetStrength = validStrength(p.offsetStrength)
        ? Math.min(100, Math.max(0, p.offsetStrength))
        : DEFAULT_OFFSET_STRENGTH
    const storedCopies = isRecord(p.offsetCopies) ? p.offsetCopies : {}
    const offsetCopies: Record<string, OffsetCopy[]> = {}
    for (const t of templates) {
        const copies = sanitizeOffset({ copies: storedCopies[t.id], strength: 0 })?.copies
        if (copies?.length) offsetCopies[t.id] = copies
    }
    return { templateId, mode: modeFor(graphs[templateId], mode), layout, graphs, offsetCopies, offsetStrength }
}

// Undo grouping. setParam flags its own sets; a flagged set within UNDO_MERGE_MS of the previous flagged set, with
// the undo history unchanged since then (no undo, redo or other step in between), adds no new undo entry, so the
// entry recorded by the first set of the burst (the pre-burst graphs) stays the one undo returns to.
let paramEdit = false
let lastEdit: { at: number; top: unknown } | null = null
// Inside a gesture (beginEdit..endEdit) only the first flagged set is recorded, however far apart the sets are.
let gesture: { recorded: boolean } | null = null

export const useStudio = create<StudioState>()(
    persist(
        temporal(
            (set, get) => ({
                ...initialData(),
                setTemplate(id) {
                    if (!getTemplate(id)) return
                    set({ templateId: id, mode: modeFor(get().graphs[id], get().mode) })
                },
                setMode(m) {
                    if (modeFor(currentGraph(get()), m) !== m) return
                    set({ mode: m })
                },
                setLayout(l) {
                    set({ layout: l })
                },
                setParam(templateId, key, value) {
                    const graph = get().graphs[templateId]
                    const spec = graph && toolOf(graph).params[key]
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
                    if (valuesOf(graph)[key] === next) return
                    paramEdit = true
                    try {
                        set({ graphs: { ...get().graphs, [templateId]: withValue(graph, key, next) } })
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
                resetParams(templateId) {
                    const template = getTemplate(templateId)
                    if (!template) return
                    set((s) => ({ graphs: { ...s.graphs, [templateId]: template.graph } }))
                },
                newOffsetCopy(toolId, index) {
                    if (!getTemplate(toolId)) return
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
                applyPreset(templateId, raw, offset) {
                    const graph = getTemplate(templateId) ? sanitizeGraph(raw) : null
                    if (!graph) return
                    get().endEdit()
                    const o = offset === undefined ? null : sanitizeOffset(offset)
                    set((s) => {
                        const copies = o ? { ...s.offsetCopies, [templateId]: o.copies } : s.offsetCopies
                        if (o && o.copies.length === 0) delete copies[templateId]
                        return {
                            graphs: { ...s.graphs, [templateId]: keepFiles(graph, s.graphs[templateId]) },
                            ...(o ? { offsetCopies: copies, offsetStrength: o.strength } : {}),
                        }
                    })
                },
            }),
            {
                partialize: (s) => ({ graphs: s.graphs }),
                equality: (a, b) => a.graphs === b.graphs,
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
            // A new name: an older build reads xpen-studio and would lose what this build stores as graphs.
            name: 'xpen-studio-2',
            version: 2,
            storage: createJSONStorage(() => settingsStorageFrom('xpen-studio')),
            partialize: (s) => ({
                templateId: s.templateId,
                mode: s.mode,
                layout: s.layout,
                graphs: Object.fromEntries(Object.entries(s.graphs).map(([id, g]) => [id, withoutFiles(g)])),
                offsetCopies: s.offsetCopies,
                offsetStrength: s.offsetStrength,
            }),
            // Any stored shape (version 1 too) is sanitized and converted in merge, so migrate keeps it as it is.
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

export function currentGraph(s: StudioState): Graph {
    return s.graphs[s.templateId]
}

/** The values of the working graph; the same object until a value changes. */
export function currentParams(s: StudioState): Record<string, ParamValue> {
    return valuesOf(currentGraph(s))
}

/** The tool of the working graph; the same object for graphs of one structure. */
export function currentTool(s: StudioState): CompiledTool {
    return toolOf(currentGraph(s))
}

/** Test helper: restores the defaults and clears the undo history. */
export function resetStudioStore() {
    useStudio.setState(initialData())
    lastEdit = null
    gesture = null
    useStudio.temporal.getState().clear()
}

import {
    addNode,
    addSubGraph,
    connectWithValue,
    duplicateItems,
    getNodeType,
    getTemplate,
    graphFromValues,
    groupItems,
    isImageValue,
    missingNodeTypes,
    modesOf,
    moveNodes,
    removeNodes,
    removeWires,
    renameGroup,
    sanitizeGraph,
    sanitizeParams,
    setExposed,
    showOnGroup,
    showSocket,
    subGraphs,
    templates,
    toolOf,
    ungroup,
    valuesOf,
    withoutFiles,
    withValue,
    type CompiledTool,
    type Graph,
    type ImportFile,
    type Mode,
    type ParamSchema,
    type ParamValue,
    type Template,
    type Wire,
} from '@xpen/tools'
import { temporal } from 'zundo'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorageFrom } from '../lib/storage'
import { findTemplate, isUserTemplateId, MAX_USER_TEMPLATES } from './templates'

export type Layout = 'reachable' | 'sheet'

/** Whether a preset was applied; when not, the node types of its graph that this build lacks. */
export type PresetResult = { applied: true } | { applied: false; missing: string[] }

export interface StudioState {
    templateId: string
    /** The chosen mode: read it with `currentMode` (an edit or an undo can leave the tool without it). */
    mode: Mode
    layout: Layout
    /**
     * The working graph of each template, by template id; always sanitized. Every built-in template has one; a user
     * template gets one when it is selected.
     */
    graphs: Record<string, Graph>
    /** Per template id: its offset copies, at most `MAX_OFFSET_COPIES`; absent = none. Persisted, not undoable. */
    offsetCopies: Record<string, OffsetCopy[]>
    /** How far the offset copy moves its params, % (see `offsetParams`). Persisted, not undoable. */
    offsetStrength: number
    /** Whether the node editor is shown. Persisted, not undoable. */
    editorOpen: boolean
    /** The height of the node editor, px, from `EDITOR_MIN_HEIGHT` to `EDITOR_MAX_HEIGHT`. Persisted, not undoable. */
    editorHeight: number
    /** `selectTemplate` of a built-in or user template; an unknown id is ignored. */
    setTemplate(id: string): void
    /**
     * Selects `t`; the mode falls back to the tool's first mode if it lacks the current one. A missing working graph is
     * made from `t.graph` (with the files, images and layer pens of `from`, the graph `t` was saved from), which is not
     * an undo step.
     */
    selectTemplate(t: Template, from?: Graph): void
    /** Ignored if the current tool lacks the mode. */
    setMode(m: Mode): void
    setLayout(l: Layout): void
    /** `key` is a flat param key of the template's tool (`toolOf` its working graph). */
    setParam(templateId: string, key: string, value: ParamValue): void
    /** The working graph becomes the template's graph. */
    resetParams(templateId: string): void
    // Graph edits of a template's working graph: each is one undo step, and none when the graph stays the same.
    /** Adds a node of `type` (a group for a type in `subGraphs`) at `at`, in `group` (none: the top level). */
    addNode(templateId: string, type: string, at: { x: number; y: number }, group?: string | null): void
    /** Removes the nodes (never the output node) and the groups `ids` with their wires and pins, and the wires. */
    removeElements(templateId: string, ids: readonly string[], wires: readonly Wire[]): void
    /** A drag: like setParam, moves inside a gesture or within 400 ms of each other are one undo step. */
    moveNodes(templateId: string, moves: readonly { id: string; x: number; y: number }[]): void
    /**
     * Adds the wire when the graph stays valid; it replaces the wire into the same socket. A new number node takes the
     * value of the param.
     */
    connect(templateId: string, wire: Wire): void
    /** Shows or hides the socket of the number param `key` of a node; a wired one stays. */
    showSocket(templateId: string, node: string, key: string, on: boolean): void
    /** Pins (`on`) or unpins the params `keys` (`<nodeId>.<paramKey>`). */
    setExposed(templateId: string, keys: readonly string[], on: boolean): void
    /** Puts the nodes and groups `ids`, all of one level, in a new group on that level. */
    groupItems(templateId: string, ids: readonly string[]): void
    /** Removes the group `id`; its content goes one level up. */
    ungroup(templateId: string, id: string): void
    /** An empty name is ignored, a long one is cut. */
    renameGroup(templateId: string, id: string, name: string): void
    /** Stores a socket (`input`, or the output when absent) on the border of `group`, or takes it away. */
    showOnGroup(templateId: string, group: string, socket: { node: string; input?: string }, on: boolean): void
    /** Copies the nodes (never the output node) and the groups `ids`. */
    duplicateItems(templateId: string, ids: readonly string[]): void
    /**
     * Removes the working graph and offset copies of a user template (no effect for a built-in id) and clears the undo
     * history, so that no undo brings the graph back. When it is selected, the first template is selected.
     */
    dropTemplate(id: string): void
    setEditorOpen(open: boolean): void
    /** Clamped to `EDITOR_MIN_HEIGHT`–`EDITOR_MAX_HEIGHT`; a non-finite value is ignored. */
    setEditorHeight(height: number): void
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
    applyPreset(templateId: string, graph: unknown, offset?: unknown): PresetResult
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
export const EDITOR_MIN_HEIGHT = 160
export const EDITOR_MAX_HEIGHT = 600
const DEFAULT_EDITOR_HEIGHT = 280
const clampHeight = (h: number) => Math.min(EDITOR_MAX_HEIGHT, Math.max(EDITOR_MIN_HEIGHT, h))
/** The room the preview keeps above the node editor, px. */
const PREVIEW_MIN_HEIGHT = 200
/** The highest the node editor may be shown when it and the preview share `room` px. */
export const editorMaxHeight = (room: number) => clampHeight(room - PREVIEW_MIN_HEIGHT)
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
        editorOpen: false,
        editorHeight: DEFAULT_EDITOR_HEIGHT,
    }
}

/** The working graph of a template, if it has one (`constructor` and the like are not template ids). */
function workingGraph(graphs: Record<string, Graph>, id: string): Graph | undefined {
    return Object.hasOwn(graphs, id) ? graphs[id] : undefined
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
 * The stored graphs of user templates that sanitize are kept, without reading the templates store (it hydrates on its
 * own).
 */
function fromStorage(persisted: unknown) {
    const p = isRecord(persisted) ? persisted : {}
    const mode = p.mode === 'color' || p.mode === 'lineArt' ? p.mode : DEFAULT_MODE
    const layout = p.layout === 'reachable' || p.layout === 'sheet' ? p.layout : DEFAULT_LAYOUT
    const storedGraphs = isRecord(p.graphs) ? p.graphs : {}
    const storedParams = isRecord(p.params) ? p.params : {}
    const graphs: Record<string, Graph> = Object.fromEntries(
        templates.map((t) => [
            t.id,
            storedGraphs[t.id] !== undefined
                ? (sanitizeGraph(storedGraphs[t.id], getNodeType, t.graph) ?? t.graph)
                : storedParams[t.id] !== undefined
                  ? graphFromValues(t.graph, storedParams[t.id])
                  : t.graph,
        ])
    )
    for (const id of Object.keys(storedGraphs).filter(isUserTemplateId).slice(0, MAX_USER_TEMPLATES)) {
        const graph = sanitizeGraph(storedGraphs[id])
        if (graph) graphs[id] = graph
    }
    // Version 1 stored the template id as `toolId`.
    const stored = [p.templateId, p.toolId].find(
        (id): id is string => typeof id === 'string' && !!workingGraph(graphs, id)
    )
    const templateId = stored ?? templates[0].id
    const offsetStrength = validStrength(p.offsetStrength)
        ? Math.min(100, Math.max(0, p.offsetStrength))
        : DEFAULT_OFFSET_STRENGTH
    const storedCopies = isRecord(p.offsetCopies) ? p.offsetCopies : {}
    const offsetCopies: Record<string, OffsetCopy[]> = {}
    for (const id of Object.keys(graphs)) {
        const copies = sanitizeOffset({ copies: storedCopies[id], strength: 0 })?.copies
        if (copies?.length) offsetCopies[id] = copies
    }
    const editorOpen = typeof p.editorOpen === 'boolean' ? p.editorOpen : false
    const editorHeight =
        typeof p.editorHeight === 'number' && Number.isFinite(p.editorHeight)
            ? clampHeight(p.editorHeight)
            : DEFAULT_EDITOR_HEIGHT
    return {
        templateId,
        mode: modeFor(graphs[templateId], mode),
        layout,
        graphs,
        offsetCopies,
        offsetStrength,
        editorOpen,
        editorHeight,
    }
}

// Undo grouping. setParam and moveNodes (drags) flag their own sets; a flagged set within UNDO_MERGE_MS of the previous
// flagged set, with the undo history unchanged since then (no undo, redo or other step in between), adds no new undo
// entry, so the entry recorded by the first set of the burst (the pre-burst graphs) stays the one undo returns to.
let dragEdit = false
let lastEdit: { at: number; top: unknown } | null = null
// Inside a gesture (beginEdit..endEdit) only the first flagged set is recorded, however far apart the sets are.
let gesture: { recorded: boolean } | null = null

export const useStudio = create<StudioState>()(
    persist(
        temporal(
            (set, get) => ({
                ...initialData(),
                setTemplate(id) {
                    const t = findTemplate(id)
                    if (t) get().selectTemplate(t)
                },
                selectTemplate(t, from) {
                    if (!workingGraph(get().graphs, t.id)) {
                        // Not an undo step; every step of the history gets the graph too, so that no undo or redo
                        // leaves the template without one.
                        const graph = from ? keepFiles(t.graph, from) : t.graph
                        const history = useStudio.temporal
                        history.getState().pause()
                        try {
                            set((s) => ({ graphs: { ...s.graphs, [t.id]: graph } }))
                        } finally {
                            history.getState().resume()
                        }
                        const add = (step: Partial<{ graphs: Record<string, Graph> }>) =>
                            step.graphs && workingGraph(step.graphs, t.id)
                                ? step
                                : { ...step, graphs: { ...step.graphs, [t.id]: graph } }
                        history.setState((h) => ({
                            pastStates: h.pastStates.map(add),
                            futureStates: h.futureStates.map(add),
                        }))
                    }
                    set((s) => ({ templateId: t.id, mode: modeFor(s.graphs[t.id], s.mode) }))
                },
                setMode(m) {
                    if (modeFor(currentGraph(get()), m) !== m) return
                    set({ mode: m })
                },
                setLayout(l) {
                    set({ layout: l })
                },
                setParam(templateId, key, value) {
                    const graph = workingGraph(get().graphs, templateId)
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
                    dragEdit = true
                    try {
                        set({ graphs: { ...get().graphs, [templateId]: withValue(graph, key, next) } })
                    } finally {
                        dragEdit = false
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
                    const template = findTemplate(templateId)
                    if (template) editGraph(templateId, () => template.graph)
                },
                addNode(templateId, type, at, group) {
                    editGraph(templateId, (graph) => {
                        const next = subGraphs.has(type)
                            ? addSubGraph(graph, type, at, group)
                            : addNode(graph, type, at, getNodeType, group)
                        // A seed of its own: two nodes with the default seed would give the same pattern. The new nodes
                        // are the last ones.
                        for (const node of next.nodes.slice(graph.nodes.length)) {
                            const specs: ParamSchema = getNodeType(node.type)!.params
                            for (const [key, spec] of Object.entries(specs)) {
                                if (spec.kind === 'seed') node.params[key] = Math.random()
                            }
                        }
                        return next
                    })
                },
                removeElements(templateId, ids, wires) {
                    editGraph(templateId, (graph) => removeWires(removeNodes(graph, ids), wires))
                },
                moveNodes(templateId, moves) {
                    dragEdit = true
                    try {
                        editGraph(templateId, (graph) => moveNodes(graph, moves))
                    } finally {
                        dragEdit = false
                    }
                },
                connect(templateId, wire) {
                    editGraph(templateId, (graph) => connectWithValue(graph, wire))
                },
                showSocket(templateId, node, key, on) {
                    editGraph(templateId, (graph) => showSocket(graph, node, key, on))
                },
                setExposed(templateId, keys, on) {
                    editGraph(templateId, (graph) => setExposed(graph, keys, on))
                },
                groupItems(templateId, ids) {
                    editGraph(templateId, (graph) => groupItems(graph, ids))
                },
                ungroup(templateId, id) {
                    editGraph(templateId, (graph) => ungroup(graph, id))
                },
                renameGroup(templateId, id, name) {
                    editGraph(templateId, (graph) => renameGroup(graph, id, name))
                },
                showOnGroup(templateId, group, socket, on) {
                    editGraph(templateId, (graph) => showOnGroup(graph, group, socket, on))
                },
                duplicateItems(templateId, ids) {
                    editGraph(templateId, (graph) => duplicateItems(graph, ids))
                },
                dropTemplate(id) {
                    if (getTemplate(id)) return
                    set((s) => {
                        const graphs = { ...s.graphs }
                        delete graphs[id]
                        const offsetCopies = { ...s.offsetCopies }
                        delete offsetCopies[id]
                        const templateId = s.templateId === id ? templates[0].id : s.templateId
                        return { graphs, offsetCopies, templateId, mode: modeFor(graphs[templateId], s.mode) }
                    })
                    lastEdit = null
                    gesture = null
                    useStudio.temporal.getState().clear()
                },
                setEditorOpen(open) {
                    set({ editorOpen: open })
                },
                setEditorHeight(height) {
                    if (Number.isFinite(height)) set({ editorHeight: clampHeight(height) })
                },
                newOffsetCopy(toolId, index) {
                    if (!workingGraph(get().graphs, toolId)) return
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
                    const current = workingGraph(get().graphs, templateId)
                    if (!current) return { applied: false, missing: [] }
                    const graph = sanitizeGraph(raw, getNodeType, findTemplate(templateId)?.graph)
                    if (!graph) return { applied: false, missing: missingNodeTypes(raw) }
                    get().endEdit()
                    const o = offset === undefined ? null : sanitizeOffset(offset)
                    set((s) => {
                        const copies = o ? { ...s.offsetCopies, [templateId]: o.copies } : s.offsetCopies
                        if (o && o.copies.length === 0) delete copies[templateId]
                        const graphs = { ...s.graphs, [templateId]: keepFiles(graph, current) }
                        return { graphs, ...(o ? { offsetCopies: copies, offsetStrength: o.strength } : {}) }
                    })
                    return { applied: true }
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
                        const inGesture = dragEdit && gesture !== null
                        const merge = inGesture
                            ? gesture!.recorded
                            : dragEdit &&
                              lastEdit !== null &&
                              now - lastEdit.at < UNDO_MERGE_MS &&
                              history.pastStates.at(-1) === lastEdit.top &&
                              history.futureStates.length === 0
                        // zundo types the wrapped handler as setState, but it is called with these same four arguments.
                        if (!merge) (handleSet as unknown as (...a: typeof args) => void)(...args)
                        if (inGesture) gesture!.recorded = true
                        lastEdit =
                            dragEdit && !inGesture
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
                editorOpen: s.editorOpen,
                editorHeight: s.editorHeight,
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

/**
 * Replaces a working graph by `edit` of it: one undo step, none when the graph stays the same. The chosen mode stays
 * (`currentMode` falls back while the tool lacks it), so an undo that brings the mode back shows it again.
 */
function editGraph(templateId: string, edit: (graph: Graph) => Graph) {
    const s = useStudio.getState()
    const graph = workingGraph(s.graphs, templateId)
    const next = graph && edit(graph)
    if (!next || next === graph) return
    const graphs = { ...s.graphs, [templateId]: next }
    useStudio.setState({ graphs })
}

export function currentGraph(s: StudioState): Graph {
    return s.graphs[s.templateId]
}

/** The mode to show: the chosen one when the current tool has it, else the tool's first mode. */
export const currentMode = (s: StudioState): Mode => modeFor(currentGraph(s), s.mode)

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

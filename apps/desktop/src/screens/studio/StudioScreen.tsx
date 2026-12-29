import { Button, ErrorNote } from '@xpen/ui'
import {
    exposedKey,
    groupPath,
    nodeName,
    panelSchema,
    pinLimit,
    structureOf,
    unorderedStructureKey,
    visibleParams,
    type CanvasGesture,
    type Handle,
    type Mode,
    type NumberSpec,
    type ParamValue,
    type Point,
} from '@xpen/tools'
import { reachablePolygon, type Matrix } from '@xpen/plot'
import { EMPTY_GEOMETRY } from '@xpen/vector/packed'
import type { PackedGeometry } from '@xpen/vector/packed'
import type { Rect } from '@xpen/vector/geometry'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { calibrationFor, selectedPlotter, useServer } from '../../state/server'
import { usePens } from '../../state/pens'
import { designCalibration, useSettings } from '../../state/settings'
import {
    currentGraph,
    currentMode,
    currentParams,
    currentTool,
    EDITOR_MAX_HEIGHT,
    EDITOR_MIN_HEIGHT,
    editorMaxHeight,
    useStudio,
    type OffsetCopy,
} from '../../state/studio'
import { findTemplate, useTemplates } from '../../state/templates'
import { artworkFrame } from './frame'
import { ExportPanel } from './ExportPanel'
import { canOffset, copyPenMap, joinGeometry, offsetParams, remapPens } from './offset-copy'
import { layerPensForFile, samePenMap } from './match-pens'
import { OffsetCopyPanel } from './OffsetCopyPanel'
import { GroupName, ShowOnGroup } from './nodes/GroupPanel'
import { limitText } from './nodes/limit-text'
import { SplitHandle } from './nodes/SplitHandle'
import { ParamPanel } from './ParamPanel'
import { PlotPanel } from './PlotPanel'
import { PresetMenu } from './PresetMenu'
import { createPrepareRunner, type AnyTool, type PrepareRunner, type WorkerLike } from './prepare-runner'
import type { FrameArt } from './render-frame'
import { StudioCanvas } from './StudioCanvas'
import { StudioHeader } from './StudioHeader'
import { useToolOutput } from './use-tool-output'

const createToolWorker =
    typeof Worker === 'undefined'
        ? null
        : () => new Worker(new URL('./tool-worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike
/** One runner (and its two workers) for the app's lifetime; inline where workers do not exist (tests). */
const defaultRunner = createPrepareRunner(createToolWorker)
/** Each offset copy's own runner: in a shared one, a copy and the original would replace each other's requests. */
const defaultCopyRunners = [
    createPrepareRunner(createToolWorker),
    createPrepareRunner(createToolWorker),
    createPrepareRunner(createToolWorker),
]
const NO_COPIES: OffsetCopy[] = []
// The node editor and its library load only when the editor is first opened.
const NodeEditor = lazy(() => import('./nodes/NodeEditor'))

/**
 * One offset copy's line art: `geometry` is the last one (it stays on screen while a draft is computed), `finished`
 * only finished line art (to plot). Both null when there is no `copy`.
 */
function useOffsetCopy(
    tool: AnyTool,
    params: Record<string, ParamValue>,
    rect: Rect,
    runner: Pick<PrepareRunner, 'run'>,
    copy: OffsetCopy | undefined,
    strength: number
) {
    const seed = copy?.seed
    const copyParams = useMemo(
        () => (seed === undefined ? params : offsetParams(tool, params, seed, strength)),
        [tool, params, seed, strength]
    )
    const output = useToolOutput(tool, copyParams, rect, runner, seed !== undefined)
    const [shown, setShown] = useState<PackedGeometry | null>(null)
    const geometry = seed === undefined ? null : (output.geometry ?? shown)
    if (geometry !== shown) setShown(geometry)
    return {
        geometry,
        finished: seed === undefined ? null : output.geometry,
        computing: output.computing,
        error: output.error,
        messages: output.messages,
        retry: output.retry,
    }
}

/**
 * The tool's preview gestures for these values, keeping only the visible number params they set (a drag keeps its
 * visible axes), with those params' specs and values.
 */
export function canvasGestures(
    tool: AnyTool,
    params: Record<string, ParamValue>,
    mode: Mode,
    frame: { w: number; h: number },
    data: unknown
): { gestures: CanvasGesture[]; specs: Record<string, NumberSpec>; values: Record<string, number> } {
    const visible = new Set(visibleParams(tool.params, params, mode).filter((k) => tool.params[k].kind === 'number'))
    const specs: Record<string, NumberSpec> = {}
    const values: Record<string, number> = {}
    const keep = (key: string) => {
        if (!visible.has(key)) return false
        specs[key] = tool.params[key] as NumberSpec
        values[key] = params[key] as number
        return true
    }
    const gestures: CanvasGesture[] = []
    for (const g of tool.canvas?.(params, frame, data) ?? []) {
        if (g.kind !== 'drag') {
            if (keep(g.key)) gestures.push(g)
            continue
        }
        const x = g.x && keep(g.x.key) ? g.x : undefined
        const y = g.y && keep(g.y.key) ? g.y : undefined
        if (x || y) gestures.push({ ...g, x, y })
    }
    return { gestures, specs, values }
}

/** The true-scale preview on the left, the tool's parameters on the right. */
export function StudioScreen({
    runner = defaultRunner,
    copyRunners = defaultCopyRunners,
    initialSelectedNode,
}: {
    runner?: Pick<PrepareRunner, 'run'>
    copyRunners?: Pick<PrepareRunner, 'run'>[]
    /** The node whose params the panel starts with (the node editor selects nodes; tests use this). */
    initialSelectedNode?: string
} = {}) {
    const templateId = useStudio((s) => s.templateId)
    const mode = useStudio(currentMode)
    const layout = useStudio((s) => s.layout)
    const editorOpen = useStudio((s) => s.editorOpen)
    const editorHeight = useStudio((s) => s.editorHeight)
    const graph = useStudio(currentGraph)
    const params = useStudio(currentParams)
    const tool = useStudio(currentTool)
    // The templates store can hydrate after the studio store: a user template may be missing for a moment.
    useTemplates((s) => s.templates)
    const template = findTemplate(templateId)
    const toolName = template?.name ?? 'Template'
    // The panel shows the pinned params (in an open group: the ones of its nodes), all params of the selected node or
    // the pinned ones of the selected group. An item counts as selected only on the open level. A template change or
    // closing the editor gives back the top level with nothing selected.
    const [selected, setSelected] = useState<string | null>(initialSelectedNode ?? null)
    /** The ids of the open group and the groups around it, from the outermost; empty at the top level. */
    const [openPath, setOpenPath] = useState<string[]>([])
    const [seen, setSeen] = useState({ templateId, editorOpen })
    // An open group that the graph has no more (undo, a preset) gives its place to the nearest group around it.
    const open = openPath.filter((id) => graph.groups?.some((g) => g.id === id)).at(-1) ?? null
    const pathNow = groupPath(graph, open).map((g) => g.id)
    if (seen.templateId !== templateId || seen.editorOpen !== editorOpen) {
        setSeen({ templateId, editorOpen })
        if (seen.templateId !== templateId || !editorOpen) {
            setSelected(null)
            setOpenPath([])
        }
    } else if (pathNow.join() !== openPath.join()) {
        setOpenPath(pathNow)
        if (open !== openPath.at(-1)) setSelected(null)
    }
    // It reads the graph when it is called: a new function for each graph would render every node of the editor again.
    const openGroup = useCallback((id: string | null) => {
        setOpenPath(groupPath(currentGraph(useStudio.getState()), id).map((g) => g.id))
        setSelected(null)
    }, [])
    const level = open ?? undefined
    const selectedNode = graph.nodes.some((n) => n.id === selected && n.group === level) ? selected : null
    const selectedItem = graph.groups?.some((g) => g.id === selected && g.parent === level) ? selected : selectedNode
    /** What the panel is about; null: the whole graph. */
    const shownItem = selectedItem ?? open
    const shownGroup = graph.groups?.find((g) => g.id === shownItem)
    const schema = useMemo(() => panelSchema(graph, shownItem), [graph, shownItem])
    const noParams = selectedNode === null ? 'This group has no pinned parameters' : 'This node has no parameters'
    const pins = useMemo(() => {
        const exposed = new Set(graph.exposed)
        const keyOf = (key: string) => exposedKey(graph, key)
        const keysOf = (keys: string[]) => keys.flatMap((k) => keyOf(k) ?? [])
        return {
            pinned: (key: string) => exposed.has(keyOf(key) ?? ''),
            toggle: (keys: string[], on: boolean) => useStudio.getState().setExposed(templateId, keysOf(keys), on),
            refusal: (keys: string[]) => {
                const limit = pinLimit(graph, keysOf(keys))
                return limit ? limitText[limit] : undefined
            },
        }
    }, [graph, templateId])
    const sockets = useMemo(() => {
        const socketsOf = (id: string) => graph.nodes.find((n) => n.id === id)?.sockets
        return {
            source: (key: string) => (tool.wired[key] === undefined ? undefined : nodeName(graph, tool.wired[key])),
            shown: (key: string) => socketsOf(tool.owners[key].node)?.includes(tool.owners[key].key) ?? false,
            toggle: (key: string, on: boolean) => {
                const owner = tool.owners[key]
                useStudio.getState().showSocket(templateId, owner.node, owner.key, on)
            },
        }
    }, [graph, tool, templateId])
    const resetLabel = useMemo(
        () =>
            template && unorderedStructureKey(tool.structure) !== unorderedStructureKey(structureOf(template.graph))
                ? 'Reset to template'
                : undefined,
        [tool, template]
    )

    // The editor may take the room that the preview and it share, less 200 px for the preview; the stored height stays
    // (a larger window shows it again). Without ResizeObserver (tests) the room is not known.
    const canvasBox = useRef<HTMLDivElement>(null)
    const editorBox = useRef<HTMLElement>(null)
    const [room, setRoom] = useState<number | null>(null)
    useEffect(() => {
        const canvas = canvasBox.current
        const editor = editorBox.current
        if (!editorOpen || !canvas || !editor || typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(() => setRoom(canvas.clientHeight + editor.offsetHeight))
        observer.observe(canvas)
        observer.observe(editor)
        return () => observer.disconnect()
    }, [editorOpen])
    const maxHeight = room === null ? EDITOR_MAX_HEIGHT : editorMaxHeight(room)
    const shownHeight = Math.min(editorHeight, maxHeight)

    const sheet = useSettings((s) => s.sheet)
    const marginMm = useSettings((s) => s.marginMm)
    const paperColor = useSettings((s) => s.paperColor)
    const plotter = useServer(selectedPlotter)
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const limits = status?.limits ?? null
    const stored = calibrationFor(plotter, status?.paperMode ?? null)
    const calibration = stored ? designCalibration(stored.matrix as Matrix, sheet) : null

    const frame = artworkFrame({ sheet, marginMm, layout, limits, calibration })
    const reachable = useMemo(
        () => (limits && calibration ? reachablePolygon(limits, calibration, sheet) : null),
        [limits, calibration, sheet]
    )
    const handlesKey = Object.keys(tool.params).find((k) => tool.params[k].kind === 'handles')
    const points = visibleParams(tool.params, params, mode)
        .filter((k) => tool.params[k].kind === 'point')
        .map((k) => ({ key: k, label: tool.params[k].label, value: params[k] as Point }))

    const output = useToolOutput(tool, params, frame.rect, runner)

    // A newly chosen import file starts with all layers shown, each on the pen nearest its color (once, when its data
    // arrives).
    const pens = usePens()
    const importNode = tool.structure.nodes.find((n) => n.type === 'import')
    const fileKey = importNode && tool.flatKey(importNode.id, 'file')
    const layerPensKey = importNode && tool.flatKey(importNode.id, 'layerPens')
    const hiddenLayersKey = importNode && tool.flatKey(importNode.id, 'hiddenLayers')
    const handledFile = useRef<unknown>(fileKey ? params[fileKey] : null)
    const lastTool = useRef(templateId)
    const importFile = fileKey ? params[fileKey] : undefined
    const importDataFile = fileKey ? output.dataParams[fileKey] : undefined
    // The prepared data is per graph node: the layers are in the data of the import node.
    const importData = output.data as
        Record<string, { drawing?: { layers: { id: string; key: string }[] } | null } | undefined> | undefined
    const importLayers = importNode && importData?.[importNode.id]?.drawing?.layers
    useEffect(() => {
        // The file already in the store when Import is entered counts as handled: its layer pens are the user's.
        if (lastTool.current !== templateId) {
            lastTool.current = templateId
            handledFile.current = importFile ?? null
            return
        }
        if (importFile === undefined || !layerPensKey || !hiddenLayersKey) return
        const next = layerPensForFile(handledFile.current, importFile, importDataFile, importLayers, pens)
        if (!next) return
        handledFile.current = next.handled
        // A value that stays the same is not set again: a new object or array would make line art run a second time.
        const now = currentParams(useStudio.getState())
        if (!samePenMap(now[layerPensKey], next.layerPens))
            useStudio.getState().setParam(templateId, layerPensKey, next.layerPens)
        const hidden = now[hiddenLayersKey]
        if (!Array.isArray(hidden) || hidden.length > 0) useStudio.getState().setParam(templateId, hiddenLayersKey, [])
    }, [templateId, layerPensKey, hiddenLayersKey, importFile, importDataFile, importLayers, pens])

    // The offset copies follow the params: the same nudges (seed) applied to the current values.
    const offsetCopies = useStudio((s) => s.offsetCopies[s.templateId]) ?? NO_COPIES
    const offsetStrength = useStudio((s) => s.offsetStrength)
    const copy1 = useOffsetCopy(tool, params, frame.rect, copyRunners[0], offsetCopies[0], offsetStrength)
    const copy2 = useOffsetCopy(tool, params, frame.rect, copyRunners[1], offsetCopies[1], offsetStrength)
    const copy3 = useOffsetCopy(tool, params, frame.rect, copyRunners[2], offsetCopies[2], offsetStrength)
    const copies = [copy1, copy2, copy3]
    // The copies' pens: each pen of the original maps to a copy pen.
    // The original's last pens stay while a draft (no line art yet) is computed.
    const [pensShown, setPensShown] = useState<Uint8Array>(new Uint8Array())
    const originalPens = output.geometry?.pens ?? pensShown
    if (originalPens !== pensShown) setPensShown(originalPens)
    const copyMaps = useMemo(() => {
        const used = new Set(originalPens)
        // A copy's default pens avoid the original's pens and the pens of the copies before it.
        const avoid = new Set(used)
        return offsetCopies.map((c, i) => {
            const g = [copy1.geometry, copy2.geometry, copy3.geometry][i]
            const map = copyPenMap(used, c.pens, g?.pens ?? [], new Set(avoid))
            for (const to of Object.values(map)) avoid.add(to)
            return map
        })
    }, [originalPens, offsetCopies, copy1.geometry, copy2.geometry, copy3.geometry])
    // Shown: each copy's last line art. Plotted: finished line art only (a draft has none). Both on the mapped pens.
    const mappedCopy = useMemo(
        () =>
            joinGeometry(
                [copy1.geometry, copy2.geometry, copy3.geometry].flatMap((g, i) =>
                    g && copyMaps[i] ? [remapPens(g, copyMaps[i])] : []
                )
            ),
        [copy1.geometry, copy2.geometry, copy3.geometry, copyMaps]
    )
    const plotCopies = useMemo(
        () =>
            [copy1.finished, copy2.finished, copy3.finished].flatMap((g, i) =>
                g && copyMaps[i] ? [remapPens(g, copyMaps[i])] : []
            ),
        [copy1.finished, copy2.finished, copy3.finished, copyMaps]
    )
    // A copy's thrown error and its error messages; its hints (plain strings) repeat the original's. A copy that
    // computes has none: what it still holds is from its last run.
    const copyProblems = copies.flatMap(({ computing, error, messages }, i): { text: string; retry?: true }[] => {
        if (computing) return []
        const label = offsetCopies.length > 1 ? `Offset copy ${i + 1}` : 'Offset copy'
        return [...(error ? [{ text: error }] : []), ...messages.filter((m) => typeof m !== 'string')].map((m) => ({
            ...m,
            text: `${label}: ${m.text}`,
        }))
    })
    const copyComputing = copies.some((c) => c.computing)
    // One "Try again" (it retries the original and the copies), in the first note that asks for it.
    const retryNote = [...output.messages, ...copyProblems].find((m) => typeof m !== 'string' && m.retry)
    const retryButton = (
        <div className="mt-1.5">
            <Button
                size="sm"
                disabled={output.computing || copyComputing}
                onClick={() => [output, ...copies].forEach((o) => o.retry())}
            >
                Try again
            </Button>
        </div>
    )
    const { w: frameW, h: frameH } = frame.rect
    const gestures = useMemo(
        () => canvasGestures(tool, params, mode, { w: frameW, h: frameH }, output.data),
        [tool, params, mode, frameW, frameH, output.data]
    )
    const art: FrameArt = {
        mode,
        tool,
        params: output.dataParams,
        frame: frame.rect,
        dataFrame: output.dataFrame,
        data: output.data,
        geometry: output.geometry,
        pens,
        paper: paperColor,
    }
    // Only a coarse draft has no geometry, and it is never ready to plot or export (`computing`).
    const geometry = output.geometry ?? EMPTY_GEOMETRY
    const exportReady =
        !output.computing &&
        !(mode === 'color' && tool.prepare && output.data === undefined) &&
        !output.error &&
        (mode === 'color' || geometry.ends.length > 0)

    return (
        <div className="grid h-full grid-cols-[1fr_25rem]">
            <section aria-label="Preview" className="flex min-h-0 min-w-0 flex-col gap-3 p-4">
                <StudioHeader />
                <div ref={canvasBox} className="min-h-0 flex-1">
                    <StudioCanvas
                        sheet={sheet}
                        frame={frame}
                        reachable={reachable}
                        art={art}
                        computing={output.computing || copyComputing}
                        copy={mappedCopy}
                        handles={
                            handlesKey
                                ? {
                                      value: params[handlesKey] as Handle[],
                                      onChange: (h) => useStudio.getState().setParam(templateId, handlesKey, h),
                                      onEditStart: () => useStudio.getState().beginEdit(),
                                      onEditEnd: () => useStudio.getState().endEdit(),
                                  }
                                : undefined
                        }
                        gestures={{
                            ...gestures,
                            onChange: (key, value) => useStudio.getState().setParam(templateId, key, value),
                            onEditStart: () => useStudio.getState().beginEdit(),
                            onEditEnd: () => useStudio.getState().endEdit(),
                        }}
                        points={{
                            value: points,
                            onChange: (key, value) => useStudio.getState().setParam(templateId, key, value),
                            onEditStart: () => useStudio.getState().beginEdit(),
                            onEditEnd: () => useStudio.getState().endEdit(),
                        }}
                    />
                </div>
                {editorOpen && (
                    <>
                        <SplitHandle
                            height={shownHeight}
                            min={EDITOR_MIN_HEIGHT}
                            max={maxHeight}
                            onChange={(h) => useStudio.getState().setEditorHeight(h)}
                        />
                        <section
                            ref={editorBox}
                            aria-label="Nodes"
                            className="shrink-0 overflow-hidden rounded-sm border border-line"
                            style={{ height: shownHeight }}
                        >
                            <Suspense fallback={null}>
                                <NodeEditor
                                    key={templateId}
                                    templateId={templateId}
                                    graph={graph}
                                    selected={selectedItem}
                                    onSelect={setSelected}
                                    open={open}
                                    onOpen={openGroup}
                                />
                            </Suspense>
                        </section>
                    </>
                )}
            </section>
            <aside
                aria-label="Controls"
                className="flex min-h-0 flex-col gap-3 overflow-y-auto border-l border-line p-3"
            >
                {(output.error || copyProblems.length > 0 || output.messages.length > 0) && (
                    <div className="flex flex-col gap-1.5">
                        {output.error && <ErrorNote>{output.error}</ErrorNote>}
                        {output.messages.map((m, i) =>
                            typeof m === 'string' ? (
                                <p key={i} className="text-sm text-muted">
                                    {m}
                                </p>
                            ) : (
                                <ErrorNote key={i}>
                                    {m.text}
                                    {m === retryNote && retryButton}
                                </ErrorNote>
                            )
                        )}
                        {copyProblems.map((p, i) => (
                            <ErrorNote key={i}>
                                {p.text}
                                {p === retryNote && retryButton}
                            </ErrorNote>
                        ))}
                    </div>
                )}
                <PresetMenu key={templateId} templateId={templateId} graph={graph} />
                {shownItem !== null && (
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 truncate text-sm font-semibold text-text">
                                {nodeName(graph, shownItem)}
                            </span>
                            {selectedItem !== null && (
                                <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                                    Show pinned
                                </Button>
                            )}
                        </div>
                        {shownGroup && <GroupName templateId={templateId} group={shownGroup} />}
                        {open !== null && selectedItem !== null && (
                            <ShowOnGroup templateId={templateId} graph={graph} open={open} item={selectedItem} />
                        )}
                        {Object.keys(schema).length === 0 ? (
                            <p className="text-sm text-muted">{noParams}.</p>
                        ) : (
                            visibleParams(schema, params, mode).length === 0 && (
                                <p className="text-sm text-muted">{noParams} in this mode.</p>
                            )
                        )}
                    </div>
                )}
                <ParamPanel
                    tool={tool}
                    schema={schema}
                    pins={selectedNode === null ? undefined : pins}
                    sockets={sockets}
                    resetLabel={resetLabel}
                    values={params}
                    mode={mode}
                    data={output.data}
                    onChange={(key, value) => useStudio.getState().setParam(templateId, key, value)}
                    onEditStart={() => useStudio.getState().beginEdit()}
                    onEditEnd={() => useStudio.getState().endEdit()}
                    onReset={() => useStudio.getState().resetParams(templateId)}
                />
                <OffsetCopyPanel
                    available={canOffset(tool, params)}
                    strength={offsetStrength}
                    onStrength={(v) => useStudio.getState().setOffsetStrength(v)}
                    pens={pens}
                    copies={copyMaps}
                    onNew={(i) => useStudio.getState().newOffsetCopy(templateId, i)}
                    onRemove={(i) => {
                        // The pens shown stay: removing a copy does not move the default pens of the others.
                        useStudio.getState().keepOffsetPens(templateId, copyMaps)
                        useStudio.getState().removeOffsetCopy(templateId, i)
                    }}
                    onPen={(i, from, to) => {
                        // The pens shown stay: picking one pen does not move the default pens of the other copies.
                        useStudio.getState().keepOffsetPens(templateId, copyMaps)
                        useStudio.getState().setOffsetPen(templateId, i, from, to)
                    }}
                />
                <PlotPanel
                    toolName={toolName}
                    mode={mode}
                    geometry={geometry}
                    frame={frame.rect}
                    copies={plotCopies}
                    computing={output.computing || copyComputing}
                    error={output.error ?? copyProblems[0]?.text ?? null}
                />
                <ExportPanel
                    toolName={toolName}
                    mode={mode}
                    art={{ ...art, geometry }}
                    sheet={sheet}
                    ready={exportReady}
                />
            </aside>
        </div>
    )
}

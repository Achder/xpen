import { prepareKey, type ParamValue, type ToolMessage } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { EMPTY_GEOMETRY, type PackedGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import { useEffect, useMemo, useRef, useState } from 'react'
import { errorMessage } from '../../lib/errors'
import { lineArtGeometry, sameLineArt, type LineArtInputs } from './line-art'
import { SupersededError, type AnyTool, type Prepared, type PrepareRunner } from './prepare-runner'

type Params = Record<string, ParamValue>

export interface ToolOutput {
    /** The prepared data on screen: the current key's, or the last shown while a new prepare runs. */
    data: unknown | undefined
    /** The params to draw `data` with: the ones it was prepared with for prepareDeps, the current ones otherwise. */
    dataParams: Params
    /** The frame size (mm) to draw `data` in: the one it was prepared for when the tool's prepare uses the frame. */
    dataFrame: Size
    /**
     * The line art of `data`: frame-local mm (no frame origin), clipped to the frame unless the tool opts out. The
     * same object while only params that line art does not read (`only: 'color'`) change. Null while `data` is a
     * coarse draft: the render worker makes its line art (Plot and Export wait for the full result anyway).
     */
    geometry: PackedGeometry | null
    computing: boolean
    error: string | null
    messages: ToolMessage[]
    /** Prepares the current params again: drops their kept result or failure. */
    retry: () => void
}

interface Entry {
    /** Request order: a higher seq was requested later. */
    seq: number
    key: string
    tool: AnyTool
    data: unknown
    params: Params
    size: Size
    /** A draft: shown at once, replaced by the full-quality result when the key stays. */
    coarse: boolean
    /**
     * The worker's line art of `data` for `params` and `size`, or why it failed; both absent for inline prepares and
     * coarse drafts.
     */
    geometry?: PackedGeometry
    lineArtError?: string
}

/** `value`, or the kept earlier one while `same` holds, so memos keyed on it do not rerun. */
function useKept<T>(value: T, same: (kept: T, value: T) => boolean): T {
    const [kept, setKept] = useState(value)
    if (kept === value || same(kept, value)) return kept
    setKept(value)
    return value
}

/** Prepared results kept per hook, so going back to recent params (or another tool) is instant. */
const CACHE_SIZE = 4
/** Tools whose last result is kept in `shown`; the one shown longest ago is dropped first. */
const MAX_SHOWN = 16
/** The key must stay this long (ms) after its draft is shown before the full-quality prepare starts. */
export const REFINE_DELAY_MS = 250

/** `shown` with `entry` for `id`, as the newest of at most `MAX_SHOWN` (a plain object keeps insertion order). */
function withShown(shown: Record<string, Entry>, id: string, entry: Entry): Record<string, Entry> {
    const rest = { ...shown }
    delete rest[id]
    const ids = Object.keys(rest)
    if (ids.length >= MAX_SHOWN) delete rest[ids[0]]
    return { ...rest, [id]: entry }
}

/**
 * Runs the tool for `params` in `frame`: prepare (cached by `prepareKey`, through `runner`) then line art. While a
 * new prepare runs, the last shown data stays (with `computing`); a result for an older key never replaces it.
 * With `runner.runDraft`, a new key first gets a fast draft; the full-quality prepare follows once the key has stayed
 * for `REFINE_DELAY_MS`, so a slider drag only pays for drafts. Line art comes from the worker with the prepare; it
 * runs here only for inline tools and when a param it reads (or the frame size) changed while the data stays valid.
 * A coarse draft has no line art here (`geometry: null`).
 */
export function useToolOutput(
    tool: AnyTool,
    params: Params,
    frame: Rect,
    runner: Pick<PrepareRunner, 'run'> & Partial<Pick<PrepareRunner, 'runDraft'>>,
    /** False: runs nothing and gives no data and empty geometry (a hook cannot be called only sometimes). */
    enabled = true
): ToolOutput {
    const { w, h } = frame
    // Import keys hold the whole file text, so the key is only rebuilt when its inputs change.
    const key = useMemo(
        () => (enabled && tool.prepare ? prepareKey(tool, params, { w, h }) : null),
        [enabled, tool, params, w, h]
    )

    const [entries, setEntries] = useState<Entry[]>([])
    const [failure, setFailure] = useState<{ key: string; message: string } | null>(null)
    // The entry on screen, per tool id: the current key's, else the latest-requested result that has finished.
    const [shown, setShown] = useState<Record<string, Entry>>({})
    const requested = useRef<string | null>(null)
    const seq = useRef(0)
    const alive = useRef(true)

    const forKey = key === null ? [] : entries.filter((e) => e.key === key)
    const final = forKey.find((e) => !e.coarse)
    const draft = forKey.find((e) => e.coarse)
    // The current key's data: the full-quality result, else its draft.
    const fresh = final ?? draft
    if (fresh && fresh !== shown[tool.id]) setShown(withShown(shown, tool.id, fresh))
    const stale = fresh ? undefined : shown[tool.id]
    const failMessage = key !== null && !final && failure?.key === key ? failure.message : null

    useEffect(() => {
        alive.current = true
        return () => {
            alive.current = false
        }
    }, [])

    const hasFinal = final !== undefined
    const hasDraft = draft !== undefined
    useEffect(() => {
        if (key === null || hasFinal) return
        const asDraft = runner.runDraft !== undefined && !hasDraft
        const mark = asDraft ? `draft:${key}` : key
        if (requested.current === mark) return
        const start = () => {
            requested.current = mark
            const n = ++seq.current
            const size = { w, h }
            const job: Promise<Prepared> =
                asDraft && runner.runDraft ? runner.runDraft(tool, params, size) : runner.run(tool, params, size)
            job.then(
                ({ data, coarse, geometry, lineArtError }) => {
                    if (!alive.current) return
                    // Allows a re-run should this entry be evicted while the key is still current. After a failure the
                    // marker stays, so a failed key is retried only after the key changes and comes back
                    // or on `retry()`.
                    if (requested.current === mark) requested.current = null
                    const entry: Entry = { seq: n, key, tool, data, params, size, coarse, geometry, lineArtError }
                    // A full-quality result replaces the key's draft.
                    setEntries((prev) => [...prev.filter((e) => e.key !== key), entry].slice(-CACHE_SIZE))
                    // A finished result newer than the one on screen replaces it even if the key has moved on (a drag);
                    // an older one never does.
                    setShown((prev) =>
                        prev[tool.id] && prev[tool.id].seq > n ? prev : withShown(prev, tool.id, entry)
                    )
                    setFailure((f) => (f?.key === key ? null : f))
                },
                (e: unknown) => {
                    if (!alive.current || e instanceof SupersededError) return
                    setFailure({ key, message: errorMessage(e) })
                }
            )
        }
        if (!hasDraft) {
            start()
            return
        }
        const timer = setTimeout(start, REFINE_DELAY_MS)
        return () => clearTimeout(timer)
    }, [key, hasFinal, hasDraft, failure, tool, params, w, h, runner])

    // The data on screen stays in `shown` until the new result comes in.
    const retry = () => {
        requested.current = null
        setEntries((prev) => prev.filter((e) => e.key !== key))
        setFailure((f) => (f?.key === key ? null : f))
    }

    // Stale data is drawn with the params that produced it (prepareDeps) and the current values of the rest.
    const staleParams = useMemo(() => {
        if (!stale) return null
        const deps = Object.fromEntries((tool.prepareDeps ?? []).map((k: string) => [k, stale.params[k]]))
        return { ...params, ...deps }
    }, [stale, tool, params])

    let source: { data: unknown; params: Params; size: Size; entry?: Entry } | null = null
    if (!enabled) source = null
    else if (key === null) source = { data: undefined, params, size: { w, h } }
    else if (fresh) source = { data: fresh.data, params, size: { w, h }, entry: fresh }
    else if (stale && staleParams)
        source = {
            data: stale.data,
            params: staleParams,
            size: tool.prepareUsesFrame ? stale.size : { w, h },
            entry: stale,
        }
    const srcData = source?.data
    const srcParams = source?.params ?? null
    const srcW = source?.size.w ?? 0
    const srcH = source?.size.h ?? 0
    const srcEntry = source?.entry

    // The geometry key: kept while only params that line art does not read change.
    const lineArtInputs = useKept<LineArtInputs | null>(
        srcParams && { tool, data: srcData, params: srcParams, w: srcW, h: srcH },
        sameLineArt
    )
    const lineArt = useMemo((): { geometry: PackedGeometry | null; error: string | null } => {
        if (!lineArtInputs) return { geometry: EMPTY_GEOMETRY, error: null }
        const e = srcEntry
        // A coarse draft's line art is made where it is drawn (the render worker), never here.
        if (e?.coarse) return { geometry: null, error: null }
        // The worker's line art, when it was made from these inputs.
        if (e && (e.geometry || e.lineArtError !== undefined)) {
            const made = { tool: e.tool, data: e.data, params: e.params, w: e.size.w, h: e.size.h }
            if (sameLineArt(made, lineArtInputs))
                return { geometry: e.geometry ?? EMPTY_GEOMETRY, error: e.lineArtError ?? null }
        }
        const { tool: t, params: p, data, w: fw, h: fh } = lineArtInputs
        try {
            return { geometry: lineArtGeometry(t, p, { w: fw, h: fh }, data), error: null }
        } catch (err) {
            return { geometry: EMPTY_GEOMETRY, error: errorMessage(err) }
        }
    }, [lineArtInputs, srcEntry])

    const notes = useMemo(() => {
        if (!srcParams) return { messages: [], error: null }
        try {
            const messages: ToolMessage[] = tool.messages?.(srcParams, srcData) ?? []
            return { messages, error: null }
        } catch (e) {
            return { messages: [], error: errorMessage(e) }
        }
    }, [tool, srcData, srcParams])

    // Before any data exists, the current frame.
    const dataW = source ? srcW : w
    const dataH = source ? srcH : h
    const dataFrame = useMemo(() => ({ w: dataW, h: dataH }), [dataW, dataH])

    return {
        data: srcData,
        dataParams: srcParams ?? params,
        dataFrame,
        geometry: lineArt.geometry,
        computing: key !== null && !final && failMessage === null,
        error: failMessage ?? lineArt.error ?? notes.error,
        messages: notes.messages,
        retry,
    }
}

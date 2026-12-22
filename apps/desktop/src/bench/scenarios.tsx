import { getTemplate, graphFromValues, valuesOf, type Mode, type ParamSpec, type ParamValue } from '@xpen/tools'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { previewProbe, type PreviewFrame } from '../screens/studio/preview-probe'
import { StudioScreen } from '../screens/studio/StudioScreen'
import { useStudio } from '../state/studio'
import type { BenchCase } from './cases'

/** The preview canvas size (CSS px) the box around the screen is fitted to. */
const CANVAS = { w: 900, h: 1100 }
const STEP_MS = 16
const DRAG_CHANGES = 60
const PAUSE_CHANGES = 10
const PAUSE_MS = 400
/** A wait for a frame longer than this fails the run. */
const WAIT_LIMIT_MS = 60_000
const GAP_PERIOD_MS = 4
/** Gaps above this count as blocked time. */
const GAP_BLOCKED_MS = 20

export interface DragResult {
    updatesPerSec: number
    latencyMedianMs: number
    latencyP95Ms: number
    firstFrameMs: number
    settleMs: number
    mainMaxGapMs: number
    mainBlockedMs: number
}

export interface DragPauseResult {
    resumeMs: number
    settleMs: number
    mainMaxGapMs: number
    mainBlockedMs: number
}

export interface ScenarioResult {
    case: string
    mode: Mode
    dragParam: string
    drag: DragResult
    dragPause: DragPauseResult
}

interface Frame {
    /** When the frame was rastered: after a read-back of the canvas, or at once for a worker bitmap. */
    t: number
    toolId: string
    mode: Mode
    params: Record<string, ParamValue>
    computing: boolean
}

interface Change {
    value: number
    t: number
}

const round = (ms: number) => Math.round(ms * 10) / 10
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function quantile(sorted: number[], q: number): number {
    if (sorted.length === 0) return NaN
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
}

let lastFrame: Frame | null = null
let recording: Frame[] | null = null
let waiter: { test(f: Frame): boolean; resolve(f: Frame): void } | null = null

function onFrame(f: PreviewFrame) {
    // A frame drawn on the canvas is rastered by the read; a worker bitmap was rastered before it was presented.
    if (!f.rastered) f.canvas.getContext('2d')?.getImageData(0, 0, 1, 1)
    const frame: Frame = {
        t: performance.now(),
        toolId: f.toolId,
        mode: f.mode,
        params: f.params,
        computing: f.computing,
    }
    lastFrame = frame
    recording?.push(frame)
    if (waiter?.test(frame)) {
        waiter.resolve(frame)
        waiter = null
    }
}

/** The next frame that passes `test` (or the last one, when `orLast` and it passes). */
function waitForFrame(what: string, test: (f: Frame) => boolean, orLast = false): Promise<Frame> {
    if (orLast && lastFrame && test(lastFrame)) return Promise.resolve(lastFrame)
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            waiter = null
            reject(new Error(`No preview frame for ${what} within ${WAIT_LIMIT_MS / 1000} s`))
        }, WAIT_LIMIT_MS)
        waiter = {
            test,
            resolve(f) {
                clearTimeout(timer)
                resolve(f)
            },
        }
    })
}

/** Measures main-thread gaps with a setTimeout chain until `stop`. */
function gapMonitor() {
    let last = performance.now()
    let max = 0
    let blocked = 0
    let running = true
    const gap = () => {
        const t = performance.now()
        const g = t - last
        last = t
        max = Math.max(max, g)
        if (g > GAP_BLOCKED_MS) blocked += g - GAP_PERIOD_MS
    }
    const tick = () => {
        if (!running) return
        gap()
        setTimeout(tick, GAP_PERIOD_MS)
    }
    setTimeout(tick, GAP_PERIOD_MS)
    return {
        stop() {
            running = false
            gap()
            return { mainMaxGapMs: round(max), mainBlockedMs: round(blocked) }
        },
    }
}

/** `n` distinct values on the drag param's step grid, moving away from the case's value toward the farther end. */
function dragValues(c: BenchCase, n: number): number[] {
    const spec = c.tool.params[c.dragParam] as Extract<ParamSpec, { kind: 'number' }>
    const start = c.params[c.dragParam] as number
    const up = spec.max - start
    const down = start - spec.min
    const room = Math.max(up, down)
    if (room < n * spec.step) throw new Error(`${c.id}: ${c.dragParam} has no room for ${n} drag values`)
    const delta = Math.max(1, Math.floor((room * 0.9) / n / spec.step)) * spec.step
    const decimals = (String(spec.step).split('.')[1] ?? '').length
    const dir = up >= down ? 1 : -1
    return Array.from({ length: n }, (_, i) => Number((start + dir * (i + 1) * delta).toFixed(decimals)))
}

/** Sets the drag param to each value, one every STEP_MS on a fixed schedule; returns the stored values and times. */
function changes(c: BenchCase, values: number[]): Promise<Change[]> {
    const t0 = performance.now()
    const done: Change[] = []
    return new Promise((resolve) => {
        const step = (i: number) => {
            const t = performance.now()
            useStudio.getState().setParam(c.tool.id, c.dragParam, values[i])
            done.push({ value: valuesOf(useStudio.getState().graphs[c.tool.id])[c.dragParam] as number, t })
            if (i + 1 === values.length) resolve(done)
            else setTimeout(() => step(i + 1), Math.max(0, t0 + (i + 1) * STEP_MS - performance.now()))
        }
        step(0)
    })
}

const shownValue = (c: BenchCase, f: Frame) => f.params[c.dragParam]

/** Sets the case's tool, mode and params and waits for the final frame. */
async function setUp(c: BenchCase, mode: Mode) {
    const s = useStudio.getState()
    s.setTemplate(c.tool.id)
    s.setMode(mode)
    // A fresh graph (and values object), so the screen always draws a new frame for it.
    const graph = graphFromValues(getTemplate(c.tool.id)!.graph, c.params)
    const params = valuesOf(graph)
    useStudio.setState({ graphs: { ...useStudio.getState().graphs, [c.tool.id]: graph } })
    await waitForFrame(
        `${c.id} ${mode} setup`,
        (f) => f.toolId === c.tool.id && f.mode === mode && f.params === params && !f.computing,
        true
    )
}

/** The frame with `computing === false` that shows `value`. */
function settled(c: BenchCase, value: number) {
    return waitForFrame(
        `${c.id} settle`,
        (f) => f.toolId === c.tool.id && !f.computing && shownValue(c, f) === value,
        true
    )
}

/** The frames that show a value of `sets` for the first time. */
function firstShown(c: BenchCase, frames: Frame[], sets: Change[]): { frame: Frame; set: Change }[] {
    const setAt = new Map(sets.map((s) => [s.value, s]))
    const seen = new Set<number>()
    const out: { frame: Frame; set: Change }[] = []
    for (const frame of frames) {
        const value = shownValue(c, frame) as number
        const set = setAt.get(value)
        if (!set || seen.has(value)) continue
        seen.add(value)
        out.push({ frame, set })
    }
    return out
}

async function drag(c: BenchCase, values: number[]): Promise<DragResult> {
    const frames: Frame[] = []
    recording = frames
    const monitor = gapMonitor()
    useStudio.getState().beginEdit()
    const sets = await changes(c, values)
    useStudio.getState().endEdit()
    const first = sets[0]
    const last = sets[sets.length - 1]
    const settle = await settled(c, last.value)
    const gaps = monitor.stop()
    recording = null

    const shown = firstShown(c, frames, sets)
    const dragMs = last.t - first.t + STEP_MS
    const latencies = shown.map((s) => s.frame.t - s.set.t).sort((a, b) => a - b)
    return {
        updatesPerSec: round(shown.filter((s) => s.frame.t <= first.t + dragMs).length / (dragMs / 1000)),
        latencyMedianMs: round(quantile(latencies, 0.5)),
        latencyP95Ms: round(quantile(latencies, 0.95)),
        firstFrameMs: round(shown[0].frame.t - first.t),
        settleMs: round(settle.t - last.t),
        ...gaps,
    }
}

async function dragPause(c: BenchCase, values: number[]): Promise<DragPauseResult> {
    const frames: Frame[] = []
    recording = frames
    const monitor = gapMonitor()
    useStudio.getState().beginEdit()
    const before = await changes(c, values.slice(0, PAUSE_CHANGES))
    await sleep(Math.max(0, before[before.length - 1].t + PAUSE_MS - performance.now()))
    const after = await changes(c, values.slice(PAUSE_CHANGES, 2 * PAUSE_CHANGES))
    useStudio.getState().endEdit()
    const last = after[after.length - 1]
    const settle = await settled(c, last.value)
    const gaps = monitor.stop()
    recording = null

    const resumed = firstShown(c, frames, after)[0]
    return {
        resumeMs: round(resumed.frame.t - after[0].t),
        settleMs: round(settle.t - last.t),
        ...gaps,
    }
}

/** Mounts the real Studio screen in a box sized so the preview canvas is CANVAS (CSS px). */
async function mountStudio(): Promise<() => void> {
    const box = document.createElement('div')
    box.style.cssText = 'position: fixed; left: 0; top: 0; width: 1284px; height: 1240px;'
    document.body.append(box)
    previewProbe.onFrame = onFrame
    useStudio.getState().setLayout('sheet')
    const root = createRoot(box)
    root.render(
        <StrictMode>
            <StudioScreen />
        </StrictMode>
    )
    await waitForFrame('the first draw', () => true, true)
    const canvas = box.querySelector<HTMLCanvasElement>('canvas[aria-label="Artwork"]')
    if (!canvas) throw new Error('The preview canvas is missing')
    const r = canvas.getBoundingClientRect()
    box.style.width = `${box.offsetWidth + CANVAS.w - r.width}px`
    box.style.height = `${box.offsetHeight + CANVAS.h - r.height}px`
    const dpr = window.devicePixelRatio
    await waitForFrame(
        `a ${CANVAS.w} x ${CANVAS.h} canvas`,
        () => canvas.width === CANVAS.w * dpr && canvas.height === CANVAS.h * dpr,
        true
    )
    return () => {
        root.unmount()
        box.remove()
        previewProbe.onFrame = null
    }
}

/** Runs the drag and drag-pause scenarios for each case, in line art and (when the tool has it) color. */
export async function runScenarios(cases: BenchCase[], log: (line: string) => void): Promise<ScenarioResult[]> {
    const unmount = await mountStudio()
    const results: ScenarioResult[] = []
    try {
        for (const c of cases) {
            const values = dragValues(c, DRAG_CHANGES + 2 * PAUSE_CHANGES)
            const modes: Mode[] = c.tool.color ? ['lineArt', 'color'] : ['lineArt']
            for (const mode of modes) {
                await setUp(c, mode)
                const d = await drag(c, values.slice(0, DRAG_CHANGES))
                await setUp(c, mode)
                const p = await dragPause(c, values.slice(DRAG_CHANGES))
                results.push({ case: c.id, mode, dragParam: c.dragParam, drag: d, dragPause: p })
                log(`scenario ${c.id} ${mode}`)
            }
        }
    } finally {
        unmount()
    }
    return results
}

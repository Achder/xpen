// The preview benchmark page (bench.html), run by scripts/bench/runner.swift in a WKWebView.
import '../styles.css'
import { useSettings } from '../state/settings'
import { useStudio } from '../state/studio'
import { benchCases, SCENARIO_CASES } from './cases'
import { checkGlSimilarity } from './gl-check'
import { runScenarios } from './scenarios'
import { measureStages, type StageResult } from './stages'

/** Set by vite.bench.config.ts at build time. */
declare const __BENCH_GIT__: { rev: string; dirty: boolean }

interface BenchMessage {
    type: 'result' | 'error' | 'log' | 'snapshot'
    text: string
    /** A snapshot's file name without the extension: [a-z0-9-] only. */
    name?: string
}
type WebKitWindow = Window & {
    webkit?: { messageHandlers?: { bench?: { postMessage(m: BenchMessage): void } } }
}

/** A real setTimeout(16) above this means throttled timers. */
const TIMER_LIMIT_MS = 30

// Every machine gets the same canvas pixel size; set before anything mounts.
Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })

function send(type: BenchMessage['type'], text: string, name?: string) {
    const handler = (window as WebKitWindow).webkit?.messageHandlers?.bench
    if (!handler) throw new Error('Run this page with scripts/bench/runner.swift')
    handler.postMessage(name === undefined ? { type, text } : { type, text, name })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The median real delay (ms) of 10 setTimeout(16) calls. */
async function timerDelay(): Promise<number> {
    const delays: number[] = []
    for (let i = 0; i < 10; i++) {
        const t = performance.now()
        await sleep(16)
        delays.push(performance.now() - t)
    }
    delays.sort((a, b) => a - b)
    return Math.round(delays[5] * 10) / 10
}

/** Resolves once a persisted store has loaded (a no-op when it already has). */
function hydrated(persist: { hasHydrated(): boolean; onFinishHydration(fn: () => void): () => void }) {
    return new Promise<void>((resolve) => {
        const unsubscribe = persist.onFinishHydration(() => {
            unsubscribe()
            resolve()
        })
        if (persist.hasHydrated()) {
            unsubscribe()
            resolve()
        }
    })
}

async function main() {
    const started = performance.now()
    const timerCheckMs = await timerDelay()
    if (timerCheckMs > TIMER_LIMIT_MS)
        throw new Error(
            `setTimeout(16) took ${timerCheckMs} ms: timers are throttled, the scenarios would be worthless`
        )
    await Promise.all([hydrated(useStudio.persist), hydrated(useSettings.persist)])

    const query = new URLSearchParams(location.search)
    const only = query.get('only')
    const cases = benchCases().filter((c) => !only || c.tool.id === only)
    if (cases.length === 0) throw new Error(`Unknown tool: ${only}`)

    const stages: StageResult[] = []
    for (const c of cases) {
        stages.push(await measureStages(c))
        send('log', `stages ${c.id}`)
        await sleep(0)
    }
    const scenarioCases = SCENARIO_CASES.flatMap((id) => cases.filter((c) => c.id === id))
    const scenarios = await runScenarios(scenarioCases, (line) => send('log', line))
    // The self-check runs last, because it slows the stages that follow it: after it the first two tools' prepare
    // took up to 3x longer (all of them after the snapshots).
    // Once per run: the WebGL2 color frames must look like the Canvas 2D ones (throws when not).
    const snapshot = query.has('snapshots') ? (name: string, png: string) => send('snapshot', png, name) : null
    const glCheck = await checkGlSimilarity(cases, snapshot)
    send('log', `gl check: ${glCheck.length} frames similar`)

    const result = {
        date: new Date().toISOString(),
        userAgent: navigator.userAgent,
        git: __BENCH_GIT__,
        only,
        timerCheckMs,
        visibilityState: document.visibilityState,
        totalMs: Math.round(performance.now() - started),
        glCheck,
        stages,
        scenarios,
    }
    send('result', JSON.stringify(result, null, 2))
}

main().catch((e: unknown) => send('error', e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)))

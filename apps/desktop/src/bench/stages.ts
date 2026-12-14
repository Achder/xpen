import { clipToRect } from '@xpen/plot'
import { draftPrepare } from '@xpen/tools'
import { createGlTarget, type GlTarget } from '@xpen/vector'
import type { Geometry } from '@xpen/vector/geometry'
import { packGeometry } from '@xpen/vector/packed'
import type { VectorTarget } from '@xpen/vector/types'
import { drawArt, type ArtInput } from '../screens/studio/draw-art'
import { renderFrame } from '../screens/studio/render-frame'
import { fitViewBox, studioViewBox } from '../screens/studio/viewport'
import { FRAME, INK, SHEET, type BenchCase } from './cases'

/** Timed runs per stage after one warm-up run: at least MIN_RUNS, more while under MIN_TIME_MS, at most MAX_RUNS. */
const MIN_RUNS = 5
const MAX_RUNS = 15
const MIN_TIME_MS = 100
/** The preview canvas: 900 x 1100 CSS px at device pixel ratio 2. */
const CANVAS = { w: 1800, h: 2200, dpr: 2 }

/** Each timed stage has its median (`…Ms`) and its fastest run (`…MinMs`); null when the tool lacks the stage. */
export interface StageResult {
    case: string
    /** The draft prepare differs from the full-quality one; null without prepare. */
    coarse: boolean | null
    draftPrepareMs: number | null
    draftPrepareMinMs: number | null
    fullPrepareMs: number | null
    fullPrepareMinMs: number | null
    lineArtMs: number
    lineArtMinMs: number
    /** Null when the tool opts out of clipping. */
    clipMs: number | null
    clipMinMs: number | null
    lineArtDrawMs: number
    lineArtDrawMinMs: number
    /** Null when the tool has no color mode. */
    colorDrawMs: number | null
    colorDrawMinMs: number | null
    /** The same color frame with the WebGL2 target; null for tools without `gpuPreview` or without WebGL2. */
    glColorDrawMs: number | null
    glColorDrawMinMs: number | null
    polylines: number
    points: number
    /** Target calls of one color draw; null without color mode. */
    colorCalls: number | null
}

interface Timing {
    median: number
    min: number
}
const NO_TIMING = { median: null, min: null } as const

const round = (ms: number) => Math.round(ms * 10) / 10

/** One warm-up run, then the timed runs (ms): their median and minimum. */
async function time(fn: () => unknown): Promise<Timing> {
    await fn()
    const samples: number[] = []
    const start = performance.now()
    while (samples.length < MIN_RUNS || (samples.length < MAX_RUNS && performance.now() - start < MIN_TIME_MS)) {
        const t = performance.now()
        await fn()
        samples.push(performance.now() - t)
    }
    samples.sort((a, b) => a - b)
    const mid = samples.length >> 1
    const median = samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2
    return { median: round(median), min: round(samples[0]) }
}

/** A target that only counts its calls. */
function countingTarget(): VectorTarget & { calls: number } {
    const t = {
        calls: 0,
        rect: () => void t.calls++,
        ellipse: () => void t.calls++,
        path: () => void t.calls++,
        text: () => void t.calls++,
    }
    return t
}

const fit = fitViewBox(studioViewBox(SHEET, null), CANVAS.w / CANVAS.dpr, CANVAS.h / CANVAS.dpr)
const VIEW = {
    w: CANVAS.w,
    h: CANVAS.h,
    scale: fit.scale * CANVAS.dpr,
    offset: { x: fit.offsetX * CANVAS.dpr, y: fit.offsetY * CANVAS.dpr },
}

/** Draws `input` like the preview does (the same routine, placement and target) and waits for the raster. */
function drawLikePreview(canvas: HTMLCanvasElement, input: ArtInput) {
    const ctx = canvas.getContext('2d')!
    return () => {
        renderFrame(canvas, input, VIEW)
        // Reading a pixel waits until the draw commands are rastered.
        ctx.getImageData(CANVAS.w >> 1, CANVAS.h >> 1, 1, 1)
    }
}

/** Draws the color frame `input` with the WebGL2 target like the render worker does, and waits for the GPU. */
function drawWithGl(canvas: HTMLCanvasElement, gl: GlTarget, input: ArtInput, id: string) {
    const context = gl.canvas.getContext('webgl2')!
    const pixel = new Uint8Array(4)
    return () => {
        if (renderFrame(canvas, input, VIEW, gl) !== gl.canvas) throw new Error(`${id}: the WebGL2 target fell back`)
        context.readPixels(CANVAS.w >> 1, CANVAS.h >> 1, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel)
    }
}

// One canvas for all cases: a new 16 MB canvas per case piles up until garbage collection frees it.
let canvas: HTMLCanvasElement | null = null
// One WebGL2 target for all cases, like the render worker; null without WebGL2.
let glTarget: GlTarget | null | undefined

/**
 * Times each preview stage for one case on the main thread, with direct calls to the tool functions and the steps of
 * `lineArtGeometry` (line art, clip; the packing is not timed). The line-art draw uses the packed, frame-local
 * geometry like the preview.
 */
export async function measureStages(c: BenchCase): Promise<StageResult> {
    const { tool, params } = c
    const ctx = { frame: { w: FRAME.w, h: FRAME.h } }
    const prepare = tool.prepare
    let coarse: boolean | null = null
    const draft = prepare
        ? await time(async () => {
              const result = draftPrepare(() => prepare(params, ctx))
              coarse = result.coarse
              await result.value
          })
        : NO_TIMING
    let data: unknown = undefined
    const full = prepare
        ? await time(async () => {
              data = await prepare(params, ctx)
          })
        : NO_TIMING

    let local: Geometry = []
    const lineArt = await time(() => {
        local = tool.lineArt(params, ctx, data)
    })
    let clipped = local
    const clip =
        tool.clipToFrame === false
            ? NO_TIMING
            : await time(() => {
                  clipped = clipToRect(local, { x: 0, y: 0, ...ctx.frame }).geometry
              })
    const geometry = packGeometry(clipped)

    canvas ??= Object.assign(document.createElement('canvas'), { width: CANVAS.w, height: CANVAS.h })
    const art = { tool, params, frame: FRAME, dataFrame: ctx.frame, data, geometry, ...INK }
    const lineArtDraw = await time(drawLikePreview(canvas, { ...art, mode: 'lineArt' }))
    let colorDraw: Timing | typeof NO_TIMING = NO_TIMING
    let glColorDraw: Timing | typeof NO_TIMING = NO_TIMING
    let colorCalls: number | null = null
    if (tool.color) {
        colorDraw = await time(drawLikePreview(canvas, { ...art, mode: 'color' }))
        if (tool.gpuPreview && glTarget === undefined)
            glTarget = createGlTarget(new OffscreenCanvas(CANVAS.w, CANVAS.h))
        if (tool.gpuPreview && glTarget)
            glColorDraw = await time(drawWithGl(canvas, glTarget, { ...art, mode: 'color' }, c.id))
        const counter = countingTarget()
        drawArt(counter, { ...art, mode: 'color' })
        colorCalls = counter.calls
    }

    return {
        case: c.id,
        coarse,
        draftPrepareMs: draft.median,
        draftPrepareMinMs: draft.min,
        fullPrepareMs: full.median,
        fullPrepareMinMs: full.min,
        lineArtMs: lineArt.median,
        lineArtMinMs: lineArt.min,
        clipMs: clip.median,
        clipMinMs: clip.min,
        lineArtDrawMs: lineArtDraw.median,
        lineArtDrawMinMs: lineArtDraw.min,
        colorDrawMs: colorDraw.median,
        colorDrawMinMs: colorDraw.min,
        glColorDrawMs: glColorDraw.median,
        glColorDrawMinMs: glColorDraw.min,
        polylines: geometry.ends.length,
        points: geometry.points.length / 2,
        colorCalls,
    }
}

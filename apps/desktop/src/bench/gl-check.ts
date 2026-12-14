// A self-check of the benchmark run: a full-quality color frame drawn by the WebGL2 target must look like the same
// frame drawn with Canvas 2D, for the tools with `gpuPreview`. Missing shapes, a wrong paint order and missing
// strokes fail; antialiasing differences pass.
import { createGlTarget } from '@xpen/vector'
import { artPlacement } from '../screens/studio/art-placement'
import { renderFrame, type FrameArt, type FrameView } from '../screens/studio/render-frame'
import { fitViewBox, studioViewBox } from '../screens/studio/viewport'
import { FRAME, INK, SHEET, type BenchCase } from './cases'

export interface GlCheckResult {
    case: string
    /** Mean absolute difference per channel (0-255) inside the frame. */
    meanDiff: number
    /** Share of the pixels inside the frame where a channel differs by more than BIG_DIFF. */
    differentShare: number
    /**
     * The stroke check (tools with `strokeAlpha` and `strokeWidth`), on the frame drawn again with opaque strokes
     * STROKE_CHECK_WIDTH wide: the share of the pixels that these strokes change on Canvas 2D (more than STROKE_DIFF).
     */
    strokeShare: number | null
    /**
     * On those pixels: the WebGL2 frame's difference from the Canvas 2D frame, over the Canvas 2D frame's difference
     * from the frame without strokes. 0: the strokes are the same; 1: as if they were missing.
     */
    strokeLoss: number | null
}

const SIZE = { w: 900, h: 1100 }
// Measured for fabric, surface and terrain (default, dense): mean at most 2.61, share at most 0.26%,
// stroke loss at most 0.16. On purpose: every tenth fill left out gave a share of 1.83% or more, the triangles in
// reverse order 15% or more, no strokes a stroke loss of 0.93 or more (Task 7 report, round 2).
const MAX_MEAN_DIFF = 3
const BIG_DIFF = 48
const MAX_DIFFERENT_SHARE = 0.005
/**
 * The stroke check draws the strokes opaque and this wide (the tools' unit: % of the frame width, 0.27 mm here, about
 * 1.4 device px), where antialiasing differences are small next to the strokes themselves; the tools' thin translucent
 * strokes change too few pixels by too little to tell a lost stroke from an antialiasing difference.
 */
const STROKE_CHECK_WIDTH = 0.15
/** A pixel the strokes change: a channel differs by more than this between the frames with and without strokes. */
const STROKE_DIFF = 16
const MAX_STROKE_LOSS = 0.4

/** The RGBA pixels of `source` inside `clip`, read through `canvas`. */
function pixelsOf(
    canvas: HTMLCanvasElement,
    source: CanvasImageSource,
    clip: { x: number; y: number; w: number; h: number }
) {
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, SIZE.w, SIZE.h)
    ctx.drawImage(source, 0, 0)
    return ctx.getImageData(clip.x, clip.y, clip.w, clip.h).data
}

/** The largest channel difference of pixel `i` (a byte offset) between `a` and `b`, and their summed difference. */
function pixelDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) {
    let max = 0
    let sum = 0
    for (let c = 0; c < 4; c++) {
        const d = Math.abs(a[i + c] - b[i + c])
        sum += d
        if (d > max) max = d
    }
    return { max, sum }
}

function compare(flat: Uint8ClampedArray, webgl: Uint8ClampedArray) {
    let sum = 0
    let different = 0
    for (let i = 0; i < flat.length; i += 4) {
        const d = pixelDiff(flat, webgl, i)
        sum += d.sum
        if (d.max > BIG_DIFF) different++
    }
    return { meanDiff: sum / flat.length, differentShare: different / (flat.length / 4) }
}

/** The stroke share and loss (see GlCheckResult) of the frames with strong strokes and of the frame without strokes. */
function strokeCheck(flat: Uint8ClampedArray, webgl: Uint8ClampedArray, bare: Uint8ClampedArray) {
    let pixels = 0
    let glDiff = 0
    let bareDiff = 0
    for (let i = 0; i < flat.length; i += 4) {
        const s = pixelDiff(flat, bare, i)
        if (s.max <= STROKE_DIFF) continue
        pixels++
        glDiff += pixelDiff(flat, webgl, i).sum
        bareDiff += s.sum
    }
    return { strokeShare: pixels / (flat.length / 4), strokeLoss: bareDiff > 0 ? glDiff / bareDiff : 0 }
}

/** A PNG of `canvas` as base64. */
async function png(canvas: HTMLCanvasElement): Promise<string> {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('GL check: the snapshot could not be encoded')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
}

/**
 * Draws each case of a tool with `gpuPreview` in color with both
 * targets at SIZE and compares inside the frame; then the stroke check (see GlCheckResult). `snapshot` gets the Canvas 2D and WebGL2 pictures as PNG when given. Throws when
 * a case differs too much.
 */
export async function checkGlSimilarity(
    cases: BenchCase[],
    snapshot: ((name: string, png: string) => void) | null
): Promise<GlCheckResult[]> {
    const runs = cases.filter((c) => c.tool.color && c.tool.gpuPreview)
    if (runs.length === 0) return []
    const gl = createGlTarget(new OffscreenCanvas(SIZE.w, SIZE.h))
    if (!gl) throw new Error('GL check: WebGL2 is not available')
    const fit = fitViewBox(studioViewBox(SHEET, null), SIZE.w, SIZE.h)
    const view: FrameView = { ...SIZE, scale: fit.scale, offset: { x: fit.offsetX, y: fit.offsetY } }
    const placed = artPlacement('color', FRAME, view.scale, view.offset).clip!
    const clip = {
        x: Math.round(placed.x),
        y: Math.round(placed.y),
        w: Math.round(placed.x + placed.w) - Math.round(placed.x),
        h: Math.round(placed.y + placed.h) - Math.round(placed.y),
    }
    // Canvases reused for every case: new ones per case pile up until garbage collection frees them.
    const size = { width: SIZE.w, height: SIZE.h }
    const canvas = Object.assign(document.createElement('canvas'), size)
    const flatCopy = Object.assign(document.createElement('canvas'), size)
    const webglCopy = Object.assign(document.createElement('canvas'), size)
    const scratch = Object.assign(document.createElement('canvas'), size)
    const frame = { w: FRAME.w, h: FRAME.h }
    const draw2d = (art: FrameArt, copy: HTMLCanvasElement) => pixelsOf(copy, renderFrame(canvas, art, view), clip)
    const drawGl = (art: FrameArt, copy: HTMLCanvasElement) => {
        if (renderFrame(canvas, art, view, gl) !== gl.canvas)
            throw new Error(`GL check: ${art.tool.id} fell back to Canvas 2D`)
        const bitmap = gl.canvas.transferToImageBitmap()
        const pixels = pixelsOf(copy, bitmap, clip)
        bitmap.close()
        return pixels
    }

    const results: GlCheckResult[] = []
    const failed: string[] = []
    try {
        for (const c of runs) {
            const params = c.params
            const data = c.tool.prepare ? await c.tool.prepare(params as never, { frame }) : undefined
            const art: FrameArt = {
                mode: 'color',
                tool: c.tool,
                params,
                frame: FRAME,
                dataFrame: frame,
                data,
                geometry: null,
                ...INK,
            }
            const r: GlCheckResult = {
                case: c.id,
                ...compare(draw2d(art, flatCopy), drawGl(art, webglCopy)),
                strokeShare: null,
                strokeLoss: null,
            }
            const name = c.id
            if (r.meanDiff > MAX_MEAN_DIFF || r.differentShare > MAX_DIFFERENT_SHARE)
                failed.push(
                    `${name}: mean ${r.meanDiff.toFixed(2)}, ${(r.differentShare * 100).toFixed(2)}% > ${BIG_DIFF}`
                )
            if (snapshot) {
                const file = c.id.replace(/ /g, '-')
                snapshot(`${file}-2d`, await png(flatCopy))
                snapshot(`${file}-gl`, await png(webglCopy))
            }
            if ('strokeAlpha' in params && 'strokeWidth' in params) {
                const strong: FrameArt = {
                    ...art,
                    params: { ...art.params, strokeAlpha: 1, strokeWidth: STROKE_CHECK_WIDTH },
                }
                const bare: FrameArt = { ...art, params: { ...art.params, strokeAlpha: 0 } }
                const stroked = draw2d(strong, flatCopy)
                Object.assign(r, strokeCheck(stroked, drawGl(strong, webglCopy), draw2d(bare, scratch)))
                if (r.strokeLoss! > MAX_STROKE_LOSS) failed.push(`${name}: stroke loss ${r.strokeLoss!.toFixed(2)}`)
            }
            results.push(r)
        }
    } finally {
        // Frees the context's GPU memory now rather than at garbage collection.
        gl.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    }
    if (failed.length) throw new Error(`GL check: the WebGL2 frame differs from Canvas 2D in ${failed.join('; ')}`)
    return results
}

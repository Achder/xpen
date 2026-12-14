// Draws one preview frame on a canvas. No DOM and no React: the render worker runs it on an OffscreenCanvas, and
// the preview canvas runs it where workers cannot draw.
import { createCanvasTarget, GlMeshError, type CanvasTarget, type GlTarget } from '@xpen/vector'
import { EMPTY_GEOMETRY, type PackedGeometry } from '@xpen/vector/packed'
import { artPlacement } from './art-placement'
import { colorClip, drawArt, type ArtInput } from './draw-art'
import { lineArtGeometry, sameLineArt, type LineArtInputs } from './line-art'

/** The art of one preview frame: like `ArtInput`, but a coarse draft has no line art yet (`geometry: null`). */
export type FrameArt = Omit<ArtInput, 'geometry'> & { geometry: PackedGeometry | null }

/** Where the frame goes: the canvas size in device px, and the sheet's scale (px/mm) and origin (px) on it. */
export interface FrameView {
    w: number
    h: number
    scale: number
    offset: { x: number; y: number }
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

// One target per canvas, so its cached state (gradients) lives as long as the canvas.
const targets = new WeakMap<AnyCanvas, CanvasTarget>()
// The line art of the last coarse draft drawn, for redraws of the same data and line-art inputs (a resize).
let draftLineArt: { inputs: LineArtInputs; geometry: PackedGeometry } | null = null

/** The line art to draw: the art's own, or the line art of its data (a coarse draft). */
function frameGeometry(art: FrameArt): PackedGeometry {
    if (art.geometry) return art.geometry
    const inputs = { tool: art.tool, data: art.data, params: art.params, w: art.dataFrame.w, h: art.dataFrame.h }
    if (!draftLineArt || !sameLineArt(draftLineArt.inputs, inputs)) {
        // Cleared first, so a throwing line art does not leave the previous result behind.
        draftLineArt = null
        draftLineArt = { inputs, geometry: lineArtGeometry(art.tool, art.params, art.dataFrame, art.data) }
    }
    return draftLineArt.geometry
}

/** True when `art` is drawn with the WebGL2 target when there is one: color frames of tools with `gpuPreview`. */
export function usesGl(art: Pick<FrameArt, 'mode' | 'tool'>): boolean {
    return art.mode === 'color' && art.tool.gpuPreview === true
}

/** Draws a color frame with the WebGL2 target on its own canvas, sized to `view`. */
function renderGl(gl: GlTarget, art: FrameArt, view: FrameView) {
    if (gl.canvas.width !== view.w) gl.canvas.width = view.w
    if (gl.canvas.height !== view.h) gl.canvas.height = view.h
    const { clip, transform } = artPlacement(art.mode, art.frame, view.scale, view.offset, colorClip(art))
    gl.begin(view.scale)
    drawArt(gl, { ...art, geometry: art.geometry ?? EMPTY_GEOMETRY })
    gl.end(clip, transform)
}

/**
 * Draws `art` on `canvas` at `view`: sizes and clears the canvas, places the frame-local drawing on the frame (color
 * clips to it, see `artPlacement`) and draws it through the canvas target. Returns the canvas that holds the frame:
 * a color frame of a tool with `gpuPreview` goes to the WebGL2 target `gl` when one is given, and to `canvas` when
 * the target is lost or cannot draw it (a GlMeshError; nothing of it is shown then). Throws what the drawing throws.
 */
export function renderFrame<C extends AnyCanvas>(
    canvas: C,
    art: FrameArt,
    view: FrameView,
    gl?: GlTarget | null
): C | OffscreenCanvas {
    if (gl && usesGl(art) && !gl.isLost()) {
        try {
            renderGl(gl, art, view)
            return gl.canvas
        } catch (err) {
            if (!(err instanceof GlMeshError)) throw err
        }
    }
    if (canvas.width !== view.w) canvas.width = view.w
    if (canvas.height !== view.h) canvas.height = view.h
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
    let target = targets.get(canvas)
    if (!target) targets.set(canvas, (target = createCanvasTarget(canvas)))
    target.begin(1)
    // Color mode does not read the line art.
    const geometry = art.mode === 'lineArt' ? frameGeometry(art) : (art.geometry ?? EMPTY_GEOMETRY)
    const { clip, transform } = artPlacement(art.mode, art.frame, view.scale, view.offset, colorClip(art))
    // The clip and transform belong to this frame only.
    ctx.save()
    try {
        if (clip) {
            ctx.beginPath()
            ctx.rect(clip.x, clip.y, clip.w, clip.h)
            ctx.clip()
        }
        ctx.setTransform(...transform)
        drawArt(target, { ...art, geometry })
    } finally {
        ctx.restore()
    }
    return canvas
}

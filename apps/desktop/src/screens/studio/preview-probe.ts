import type { Mode, ParamValue } from '@xpen/tools'

/** One frame on the preview canvas. */
export interface PreviewFrame {
    toolId: string
    mode: Mode
    /** The params the artwork was drawn with (`ArtInput.params`). */
    params: Record<string, ParamValue>
    computing: boolean
    canvas: HTMLCanvasElement
    /** A render-worker bitmap: rastered before it was presented. Otherwise drawn on `canvas`, maybe not rastered yet. */
    rastered: boolean
}

/**
 * A hook for the preview benchmark: `StudioCanvas` calls `onFrame` when a frame is on the canvas (drawn there, or a
 * render-worker bitmap presented), with the params and `computing` of the request that produced it. Null in the app.
 */
export const previewProbe: { onFrame: ((frame: PreviewFrame) => void) | null } = { onFrame: null }

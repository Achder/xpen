import type { Handle } from '@xpen/tools'
import { createCanvasTarget } from '@xpen/vector'
import type { PenStyle } from '@xpen/vector/line-art-svg'
import type { PackedGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { errorMessage } from '../../lib/errors'
import { SHEET_NAMES, type Sheet } from '../../state/settings'
import { GestureOverlay, type GestureOverlayProps } from './GestureOverlay'
import { HandleOverlay } from './HandleOverlay'
import { PointOverlay, type OverlayPoint } from './PointOverlay'
import { drawLines, usesSeveralPens } from './draw-art'
import { createFrameRenderer, type FrameRenderer } from './frame-renderer'
import type { StudioFrame } from './frame'
import { SupersededError, type WorkerLike } from './prepare-runner'
import { previewProbe } from './preview-probe'
import { renderFrame, type FrameArt, type FrameView } from './render-frame'
import { fitViewBox, studioViewBox } from './viewport'

export interface StudioCanvasProps {
    sheet: Sheet
    frame: StudioFrame
    /** Flat sheet-mm points of the reachable area, or null when not calibrated. */
    reachable: number[] | null
    art: Omit<FrameArt, 'frame'>
    computing: boolean
    /** The offset copies' line art (frame-local mm), multiplied over the artwork like ink; null for none. */
    copy?: PackedGeometry | null
    /** Draws the frames off the main thread; null draws them here. */
    renderer?: Pick<FrameRenderer, 'render'> | null
    /** The tool's draggable handles, drawn over the sheet in both modes. */
    handles?: {
        value: Handle[]
        onChange(h: Handle[]): void
        onEditStart(): void
        onEditEnd(): void
    }
    /** The tool's preview gestures (move, rotate, scale), drawn over the sheet in both modes. */
    gestures?: Pick<GestureOverlayProps, 'gestures' | 'specs' | 'values' | 'onChange' | 'onEditStart' | 'onEditEnd'>
    /** The tool's position params, drawn as draggable dots over the sheet in both modes. */
    points?: {
        value: OverlayPoint[]
        onChange(key: string, value: OverlayPoint['value']): void
        onEditStart(): void
        onEditEnd(): void
    }
}

/** One render worker for the app's lifetime; none where a worker cannot draw (tests, old WebViews). */
const defaultRenderer =
    typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'
        ? null
        : createFrameRenderer(
              () =>
                  new Worker(new URL('./tool-worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike
          )

const MAX_DPR = 2

/**
 * Draws the offset copies' line art (frame-local mm) in its pens on `canvas`, sized to `view`, placed on `frame`
 * (sheet mm). The canvas' blend mode multiplies it over the artwork; in several pens the strokes also multiply over
 * each other, like ink, so a darker pen stays dark under a lighter one, whatever the order. One pen draws normally,
 * which is much faster and looks the same.
 */
function drawCopy(
    canvas: HTMLCanvasElement,
    geometry: PackedGeometry | null,
    pens: readonly PenStyle[],
    frame: { x: number; y: number },
    view: FrameView
) {
    // Setting the size clears the canvas.
    canvas.width = view.w
    canvas.height = view.h
    const ctx = geometry && geometry.ends.length > 0 ? canvas.getContext('2d') : null
    if (!geometry || !ctx) return
    const target = createCanvasTarget(canvas)
    target.begin(1)
    const { scale, offset } = view
    ctx.setTransform(scale, 0, 0, scale, offset.x + frame.x * scale, offset.y + frame.y * scale)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (usesSeveralPens(geometry)) target.composite?.('multiply')
    drawLines(target, geometry, pens)
}

/** True when both pen sets draw the same (by value: the pen cache may hand out an equal new array). */
function samePens(a: readonly PenStyle[], b: readonly PenStyle[]): boolean {
    return a === b || (a.length === b.length && a.every((p, i) => p.color === b[i].color && p.widthMm === b[i].widthMm))
}

/** What a frame is drawn from. */
interface FrameInputs {
    art: FrameArt
    view: FrameView
    renderer: StudioCanvasProps['renderer']
}

/**
 * True when both give the same picture: the same objects, numbers equal by value, and params equal key by key
 * (non-primitive values such as handles, files and images by identity).
 */
function sameFrame(a: FrameInputs | null, b: FrameInputs): boolean {
    if (!a || a.renderer !== b.renderer) return false
    const [x, y] = [a.art, b.art]
    if (x.mode !== y.mode || x.tool !== y.tool || x.data !== y.data || x.geometry !== y.geometry) return false
    if (x.paper !== y.paper || !samePens(x.pens, y.pens)) return false
    const [f, g, d, e] = [x.frame, y.frame, x.dataFrame, y.dataFrame]
    if (f.x !== g.x || f.y !== g.y || f.w !== g.w || f.h !== g.h || d.w !== e.w || d.h !== e.h) return false
    const [v, w] = [a.view, b.view]
    if (v.w !== w.w || v.h !== w.h || v.scale !== w.scale || v.offset.x !== w.offset.x || v.offset.y !== w.offset.y)
        return false
    const keys = Object.keys(x.params)
    return keys.length === Object.keys(y.params).length && keys.every((k) => Object.is(x.params[k], y.params[k]))
}

/** Tracks an element's content-box size (CSS px). */
function useBoxSize() {
    const ref = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState<Size>({ w: 0, h: 0 })
    useLayoutEffect(() => {
        const el = ref.current
        if (!el) return
        const measure = () => {
            const r = el.getBoundingClientRect()
            setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }))
        }
        measure()
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(measure)
        observer.observe(el)
        return () => observer.disconnect()
    }, [])
    return [ref, size] as const
}

/** The sheet at true scale: paper, grid and reachable area (SVG) under the artwork (canvas). */
export function StudioCanvas({
    sheet,
    frame,
    reachable,
    art,
    computing,
    copy = null,
    renderer = defaultRenderer,
    handles,
    points,
    gestures,
}: StudioCanvasProps) {
    const [boxRef, box] = useBoxSize()
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const copyRef = useRef<HTMLCanvasElement>(null)
    const viewBox = studioViewBox(sheet, reachable)
    const [vx, vy, vw, vh] = viewBox
    const { rect } = frame
    const { x: rx, y: ry, w: rw, h: rh } = rect
    const { mode, tool, params, data, geometry, pens, paper } = art
    const { w: dataW, h: dataH } = art.dataFrame
    // Why the last frame could not be drawn; the next frame drawn clears it.
    const [drawError, setDrawError] = useState<string | null>(null)
    // The sequence number of the worker frame on screen: an older one never replaces it.
    const shownSeq = useRef(0)
    const mounted = useRef(true)
    // The inputs of the last frame asked for. A stale draw gets a new params object on every param change with the
    // same values; asking again for the same picture would cost a whole draw (and keep the new one waiting).
    const lastInputs = useRef<FrameInputs | null>(null)
    // The latest `computing`, for the benchmark probe: read by the draw effect, but no reason to redraw.
    const computingRef = useRef(computing)

    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    // Before the draw effect, so it reads the current value.
    useEffect(() => {
        computingRef.current = computing
    }, [computing])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
        const fit = fitViewBox([vx, vy, vw, vh], box.w, box.h)
        const view: FrameView = {
            w: Math.round(box.w * dpr),
            h: Math.round(box.h * dpr),
            scale: fit.scale * dpr,
            offset: { x: fit.offsetX * dpr, y: fit.offsetY * dpr },
        }
        const frameArt: FrameArt = {
            mode,
            tool,
            params,
            frame: { x: rx, y: ry, w: rw, h: rh },
            dataFrame: { w: dataW, h: dataH },
            data,
            geometry,
            pens,
            paper,
        }
        // What the probe reports for this frame, captured when it is requested.
        const shown = { toolId: tool.id, mode, params, computing: computingRef.current }
        if (view.w <= 0 || view.h <= 0 || fit.scale <= 0) {
            // Nothing to draw into: clear what was there.
            canvas.width = view.w
            canvas.height = view.h
            lastInputs.current = null
            return
        }
        const inputs: FrameInputs = { art: frameArt, view, renderer }
        if (sameFrame(lastInputs.current, inputs)) return
        if (!renderer) {
            // jsdom (and a lost context) has no 2D context: draw nothing.
            if (!canvas.getContext('2d')) return
            lastInputs.current = inputs
            try {
                renderFrame(canvas, frameArt, view)
            } catch (e) {
                lastInputs.current = null
                // The canvas is the external system here; a failure (rare) is the one result it reports back.
                // eslint-disable-next-line react-hooks/set-state-in-effect
                setDrawError(`Drawing failed: ${errorMessage(e)}`)
                // A failed draw is no frame for the probe.
                return
            }
            setDrawError(null)
            previewProbe.onFrame?.({ ...shown, canvas, rastered: false })
            return
        }
        lastInputs.current = inputs
        renderer.render(frameArt, view).then(
            ({ seq, bitmap }) => {
                const target = canvasRef.current
                const ctx = mounted.current && target && seq > shownSeq.current ? target.getContext('2d') : null
                if (!target || !ctx) {
                    bitmap.close()
                    return
                }
                shownSeq.current = seq
                // Setting the size clears the canvas, even when it stays the same.
                target.width = bitmap.width
                target.height = bitmap.height
                ctx.drawImage(bitmap, 0, 0)
                bitmap.close()
                setDrawError(null)
                previewProbe.onFrame?.({ ...shown, canvas: target, rastered: true })
            },
            (e: unknown) => {
                if (!mounted.current || e instanceof SupersededError) return
                // Not on screen: the same inputs may ask again (a crashed worker draws them on the next change).
                if (lastInputs.current === inputs) lastInputs.current = null
                setDrawError(`Drawing failed: ${errorMessage(e)}`)
            }
        )
    }, [
        box.w,
        box.h,
        vx,
        vy,
        vw,
        vh,
        rx,
        ry,
        rw,
        rh,
        mode,
        tool,
        params,
        dataW,
        dataH,
        data,
        geometry,
        pens,
        paper,
        renderer,
    ])

    // The offset copy: drawn here, it changes rarely (a new copy, or a param change).
    useEffect(() => {
        const canvas = copyRef.current
        if (!canvas) return
        const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
        const fit = fitViewBox([vx, vy, vw, vh], box.w, box.h)
        const view: FrameView = {
            w: Math.round(box.w * dpr),
            h: Math.round(box.h * dpr),
            scale: fit.scale * dpr,
            offset: { x: fit.offsetX * dpr, y: fit.offsetY * dpr },
        }
        drawCopy(canvas, fit.scale > 0 ? copy : null, pens, { x: rx, y: ry }, view)
    }, [copy, pens, box.w, box.h, vx, vy, vw, vh, rx, ry])

    const fit = fitViewBox(viewBox, box.w, box.h)
    const pairs = (flat: number[]) => flat.flatMap((v, i) => (i % 2 ? [] : [`${v},${flat[i + 1]}`]))
    // The viewBox with the reachable polygon cut out (even-odd), filled with hatching.
    const outside = reachable ? `M${vx},${vy}H${vx + vw}V${vy + vh}H${vx}Z M${pairs(reachable).join(' L')}Z` : null

    return (
        <div className="flex h-full w-full flex-col gap-2">
            <div className="flex min-h-10 flex-col gap-0.5 font-mono text-xs">
                <p className="text-muted">
                    {`Sheet · ${SHEET_NAMES[sheet.preset]} ${sheet.w} × ${sheet.h} mm · frame ${Math.round(rw)} × ${Math.round(rh)} mm`}
                </p>
                {frame.note && <p className="text-warn">{frame.note}</p>}
                {drawError && <p className="text-danger">{drawError}</p>}
                {computing && <p className="text-text">Computing…</p>}
            </div>
            <div ref={boxRef} className="group/preview relative min-h-0 flex-1 overflow-hidden">
                <svg
                    role="img"
                    aria-label="Sheet preview"
                    viewBox={`${vx} ${vy} ${vw} ${vh}`}
                    preserveAspectRatio="xMidYMid meet"
                    width="100%"
                    height="100%"
                    className="absolute inset-0"
                >
                    <defs>
                        <pattern id="xpen-studio-grid" width="10" height="10" patternUnits="userSpaceOnUse">
                            <path d="M10,0H0V10" fill="none" stroke="#000" strokeOpacity="0.08" strokeWidth="0.2" />
                        </pattern>
                        <pattern
                            id="xpen-studio-hatch"
                            width="3"
                            height="3"
                            patternUnits="userSpaceOnUse"
                            patternTransform="rotate(45)"
                        >
                            <path d="M0,0V3" stroke="#8b8b92" strokeOpacity="0.35" strokeWidth="0.4" />
                        </pattern>
                    </defs>
                    <g data-testid="paper">
                        <rect
                            x={0}
                            y={0}
                            width={sheet.w}
                            height={sheet.h}
                            fill={mode === 'lineArt' ? paper : 'var(--color-paper)'}
                        />
                        <rect x={0} y={0} width={sheet.w} height={sheet.h} fill="url(#xpen-studio-grid)" />
                    </g>
                    {outside && <path d={outside} fill="url(#xpen-studio-hatch)" fillRule="evenodd" />}
                    {reachable && (
                        <polygon
                            points={pairs(reachable).join(' ')}
                            fill="none"
                            stroke="var(--color-muted)"
                            strokeWidth="0.5"
                        />
                    )}
                    <rect
                        data-testid="frame"
                        x={rect.x}
                        y={rect.y}
                        width={rect.w}
                        height={rect.h}
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth="0.4"
                        strokeDasharray="3 2"
                    />
                </svg>
                <canvas
                    ref={canvasRef}
                    aria-label="Artwork"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                />
                <canvas
                    ref={copyRef}
                    aria-label="Offset copy"
                    hidden={!copy}
                    className="pointer-events-none absolute inset-0 h-full w-full mix-blend-multiply"
                />
                {gestures && gestures.gestures.length > 0 && fit.scale > 0 && (
                    <GestureOverlay frame={rect} viewBox={viewBox} mmPerPx={1 / fit.scale} {...gestures} />
                )}
                {points && points.value.length > 0 && fit.scale > 0 && (
                    <PointOverlay
                        frame={rect}
                        viewBox={viewBox}
                        points={points.value}
                        mmPerPx={1 / fit.scale}
                        onChange={points.onChange}
                        onEditStart={points.onEditStart}
                        onEditEnd={points.onEditEnd}
                    />
                )}
                {handles && fit.scale > 0 && (
                    <HandleOverlay
                        frame={rect}
                        viewBox={viewBox}
                        handles={handles.value}
                        mmPerPx={1 / fit.scale}
                        onChange={handles.onChange}
                        onEditStart={handles.onEditStart}
                        onEditEnd={handles.onEditEnd}
                    />
                )}
            </div>
        </div>
    )
}

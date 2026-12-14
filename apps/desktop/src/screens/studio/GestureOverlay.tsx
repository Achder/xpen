import { snap } from '@xpen/ui'
import type { CanvasGesture, GestureAxis, NumberSpec } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { fitViewBox, type ViewBox } from './viewport'

export interface GestureOverlayProps {
    /** The artwork frame in sheet mm. */
    frame: Rect
    viewBox: ViewBox
    gestures: CanvasGesture[]
    /** The number params the gestures name, with their current values. */
    specs: Record<string, NumberSpec>
    values: Record<string, number>
    /** Sheet mm per CSS px, so the knobs keep their on-screen size. */
    mmPerPx: number
    onChange(key: string, value: number): void
    onEditStart(): void
    onEditEnd(): void
}

interface Xy {
    x: number
    y: number
}

const KNOB_PX = 7
const SCALE_GAP_PX = 18
const KEY_MM = 1
const KEY_DEG = 1
const KEY_FACTOR = 1.02
const DEG = 180 / Math.PI

/** Clamps to the param's range on its step grid; a wrapping value goes around inside [min, max) instead. */
export function fitValue(spec: NumberSpec, v: number, wrap = false): number {
    if (!wrap) return snap(spec, v)
    const span = spec.max - spec.min
    const out = snap(spec, spec.min + ((((v - spec.min) % span) + span) % span))
    return out >= spec.max ? spec.min : out
}

/** The screen angle of `at` around `c` in degrees: 0 points up, clockwise is positive (y grows down). */
const angleOf = (c: Xy, at: Xy) => Math.atan2(at.x - c.x, -(at.y - c.y)) * DEG

/** The change from angle a to angle b, the short way round (-180..180). */
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

/**
 * The tool's gestures over the sheet: drag the art (move, pan or turn a 3D view), turn a knob on a ring (rotation)
 * and pull a knob to or from the center (size). The knobs show while the pointer is over the preview. The svg itself
 * lets pointer events through, so the canvas and other overlays still get them.
 */
export function GestureOverlay({
    frame,
    viewBox,
    gestures,
    specs,
    values,
    mmPerPx,
    onChange,
    onEditStart,
    onEditEnd,
}: GestureOverlayProps) {
    const svgRef = useRef<SVGSVGElement>(null)
    // Applies the pointer position (sheet mm) to the gesture being dragged.
    const drag = useRef<((at: Xy) => void) | null>(null)
    // Where the scale knob follows the pointer during its drag.
    const [pulled, setPulled] = useState<{ index: number; at: Xy } | null>(null)
    const endRef = useRef(onEditEnd)
    useEffect(() => {
        endRef.current = onEditEnd
    })
    // An unmount mid-drag must still close the undo gesture.
    useEffect(
        () => () => {
            if (drag.current) {
                drag.current = null
                endRef.current()
            }
        },
        []
    )
    const [vx, vy, vw, vh] = viewBox

    const toMm = (e: { clientX: number; clientY: number }): Xy | null => {
        const rect = svgRef.current!.getBoundingClientRect()
        const fit = fitViewBox(viewBox, rect.width, rect.height)
        if (fit.scale <= 0) return null
        return {
            x: (e.clientX - rect.left - fit.offsetX) / fit.scale,
            y: (e.clientY - rect.top - fit.offsetY) / fit.scale,
        }
    }
    const centerOf = (g: Extract<CanvasGesture, { center?: Xy }>): Xy =>
        g.center
            ? { x: frame.x + g.center.x, y: frame.y + g.center.y }
            : { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 }
    const set = (key: string, v: number, wrap?: boolean) => {
        const spec = specs[key]
        if (!spec) return
        const next = fitValue(spec, v, wrap)
        if (next !== values[key]) onChange(key, next)
    }
    const moveAxes = (axes: (GestureAxis | undefined)[], start: Record<string, number>, d: Xy) =>
        axes.forEach((a, i) => a && set(a.key, start[a.key] + (i === 0 ? d.x : d.y) * a.per, a.wrap))
    const scaled = (g: Extract<CanvasGesture, { kind: 'scale' }>, start: number, ratio: number) =>
        g.log ? start + Math.log2(ratio) : start * ratio

    const begin = (e: PointerEvent<SVGElement>, index: number) => {
        if (e.button !== 0) return
        const at = toMm(e)
        if (!at) return
        e.preventDefault()
        e.stopPropagation()
        // jsdom has no pointer capture.
        e.currentTarget.setPointerCapture?.(e.pointerId)
        const g = gestures[index]
        if (g.kind === 'drag') {
            const start = { ...values }
            drag.current = (p) => moveAxes([g.x, g.y], start, { x: p.x - at.x, y: p.y - at.y })
        } else if (g.kind === 'rotate') {
            const c = centerOf(g)
            const start = values[g.key]
            let last = angleOf(c, at)
            let total = 0
            drag.current = (p) => {
                const a = angleOf(c, p)
                total += turn(last, a)
                last = a
                set(g.key, start + g.sign * total, g.wrap)
            }
        } else {
            const c = centerOf(g)
            const start = values[g.key]
            const r0 = Math.hypot(at.x - c.x, at.y - c.y)
            if (!(r0 > 0)) return
            drag.current = (p) => {
                setPulled({ index, at: p })
                set(g.key, scaled(g, start, Math.hypot(p.x - c.x, p.y - c.y) / r0))
            }
        }
        onEditStart()
    }
    const move = (e: PointerEvent<SVGElement>) => {
        if (!drag.current) return
        // The button was released where we could not see it (a context menu): stop following the pointer.
        if (e.buttons === 0) return end(e)
        const at = toMm(e)
        if (at) drag.current(at)
    }
    const end = (e: PointerEvent<SVGElement>) => {
        if (!drag.current) return
        drag.current = null
        setPulled(null)
        e.currentTarget.releasePointerCapture?.(e.pointerId)
        onEditEnd()
    }

    const key = (e: KeyboardEvent<SVGElement>, g: CanvasGesture) => {
        const big = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        if (dx === 0 && dy === 0) return
        e.preventDefault()
        // No begin/end: key repeats merge through the store's 400 ms window, like a slider's arrow keys.
        if (g.kind === 'drag') {
            moveAxes([g.x, g.y], values, { x: dx * KEY_MM * big, y: dy * KEY_MM * big })
        } else if (g.kind === 'rotate') {
            set(g.key, values[g.key] + g.sign * (dx || dy) * KEY_DEG * (e.shiftKey ? 15 : 1), g.wrap)
        } else {
            const up = dx + -dy > 0
            const factor = KEY_FACTOR ** big
            set(g.key, scaled(g, values[g.key], up ? factor : 1 / factor))
        }
    }

    const handlers = (index: number) => ({
        onPointerDown: (e: PointerEvent<SVGElement>) => begin(e, index),
        onPointerMove: move,
        onPointerUp: end,
        onPointerCancel: end,
        onLostPointerCapture: end,
        onKeyDown: (e: KeyboardEvent<SVGElement>) => key(e, gestures[index]),
    })

    const accent = 'var(--color-accent)'
    const ringR = 0.35 * Math.min(frame.w, frame.h)
    const knobR = KNOB_PX * mmPerPx
    const knob = 'pointer-events-auto touch-none focus-visible:outline-2 focus-visible:outline-accent'
    // Knobs fade in while the pointer is over the preview, a knob has focus or a drag runs.
    const shown = 'opacity-0 transition-opacity group-hover/preview:opacity-100 focus-within:opacity-100'
    return (
        <svg
            ref={svgRef}
            aria-label="Gestures"
            viewBox={`${vx} ${vy} ${vw} ${vh}`}
            preserveAspectRatio="xMidYMid meet"
            width="100%"
            height="100%"
            className="pointer-events-none absolute inset-0"
        >
            {/* Drag areas first, so the knobs sit on top of them. */}
            {gestures.map((g, i) =>
                g.kind === 'drag' ? (
                    <rect
                        key={i}
                        role="button"
                        tabIndex={0}
                        aria-label={`${g.label}: drag the art`}
                        x={frame.x}
                        y={frame.y}
                        width={frame.w}
                        height={frame.h}
                        fill="transparent"
                        className={`${knob} cursor-grab active:cursor-grabbing`}
                        {...handlers(i)}
                    >
                        <title>{g.label}</title>
                    </rect>
                ) : null
            )}
            <g className={pulled ? undefined : shown}>
                {gestures.map((g, i) => {
                    if (g.kind === 'drag') return null
                    const c = centerOf(g)
                    if (g.kind === 'rotate') {
                        const a = (g.sign * values[g.key]) / DEG
                        const kx = c.x + ringR * Math.sin(a)
                        const ky = c.y - ringR * Math.cos(a)
                        return (
                            <g key={i}>
                                <circle
                                    cx={c.x}
                                    cy={c.y}
                                    r={ringR}
                                    fill="none"
                                    stroke={accent}
                                    strokeOpacity={0.5}
                                    strokeWidth={mmPerPx}
                                    strokeDasharray={`${4 * mmPerPx} ${3 * mmPerPx}`}
                                />
                                <line x1={c.x} y1={c.y} x2={kx} y2={ky} stroke={accent} strokeWidth={mmPerPx} />
                                <circle
                                    role="slider"
                                    tabIndex={0}
                                    aria-label={`${g.label}: drag around the ring`}
                                    aria-valuenow={values[g.key]}
                                    cx={kx}
                                    cy={ky}
                                    r={knobR}
                                    fill={accent}
                                    stroke="var(--color-paper)"
                                    strokeWidth={2 * mmPerPx}
                                    className={`${knob} cursor-alias`}
                                    {...handlers(i)}
                                >
                                    <title>{g.label}</title>
                                </circle>
                            </g>
                        )
                    }
                    const rest = (ringR + SCALE_GAP_PX * mmPerPx) / Math.SQRT2
                    const at = pulled?.index === i ? pulled.at : { x: c.x + rest, y: c.y + rest }
                    const s = knobR * 1.7
                    return (
                        <g key={i}>
                            <line
                                x1={c.x}
                                y1={c.y}
                                x2={at.x}
                                y2={at.y}
                                stroke={accent}
                                strokeOpacity={0.5}
                                strokeWidth={mmPerPx}
                                strokeDasharray={`${2 * mmPerPx} ${2 * mmPerPx}`}
                            />
                            <rect
                                role="slider"
                                tabIndex={0}
                                aria-label={`${g.label}: drag to or from the center`}
                                aria-valuenow={values[g.key]}
                                x={at.x - s / 2}
                                y={at.y - s / 2}
                                width={s}
                                height={s}
                                fill="var(--color-paper)"
                                stroke={accent}
                                strokeWidth={2 * mmPerPx}
                                className={`${knob} cursor-nwse-resize`}
                                {...handlers(i)}
                            >
                                <title>{g.label}</title>
                            </rect>
                        </g>
                    )
                })}
            </g>
        </svg>
    )
}

import type { Point } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { fitViewBox, type ViewBox } from './viewport'

export interface OverlayPoint {
    key: string
    label: string
    value: Point
}

export interface PointOverlayProps {
    /** The artwork frame in sheet mm. */
    frame: Rect
    viewBox: ViewBox
    points: OverlayPoint[]
    /** Sheet mm per CSS px, so the dots keep their on-screen size. */
    mmPerPx: number
    onChange(key: string, value: Point): void
    onEditStart(): void
    onEditEnd(): void
}

const DOT_PX = 7
const STEP_MM = 1
const BIG_STEP_MM = 10
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const round = (v: number) => Math.round(v * 1e6) / 1e6

interface Drag {
    key: string
    startX: number
    startY: number
    start: Point
}

/**
 * One labelled dot per point param over the sheet: drag it, or focus it and use the arrow keys (Shift for larger
 * steps). Points stay inside the frame. The svg itself lets pointer events through to the canvas.
 */
export function PointOverlay({ frame, viewBox, points, mmPerPx, onChange, onEditStart, onEditEnd }: PointOverlayProps) {
    const svgRef = useRef<SVGSVGElement>(null)
    const drag = useRef<Drag | null>(null)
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

    const toMm = (e: { clientX: number; clientY: number }) => {
        const rect = svgRef.current!.getBoundingClientRect()
        const fit = fitViewBox(viewBox, rect.width, rect.height)
        if (fit.scale <= 0) return null
        return {
            x: (e.clientX - rect.left - fit.offsetX) / fit.scale,
            y: (e.clientY - rect.top - fit.offsetY) / fit.scale,
        }
    }

    const begin = (e: PointerEvent<SVGElement>, p: OverlayPoint) => {
        if (e.button !== 0) return
        const at = toMm(e)
        if (!at) return
        e.preventDefault()
        e.stopPropagation()
        // jsdom has no pointer capture.
        e.currentTarget.setPointerCapture?.(e.pointerId)
        drag.current = { key: p.key, startX: at.x, startY: at.y, start: p.value }
        onEditStart()
    }
    const move = (e: PointerEvent<SVGElement>) => {
        const d = drag.current
        if (!d) return
        // The button was released where we could not see it (a context menu): stop following the pointer.
        if (e.buttons === 0) return end(e)
        const at = toMm(e)
        if (!at || !(frame.w > 0 && frame.h > 0)) return
        onChange(d.key, {
            x: round(clamp01(d.start.x + (at.x - d.startX) / frame.w)),
            y: round(clamp01(d.start.y + (at.y - d.startY) / frame.h)),
        })
    }
    const end = (e: PointerEvent<SVGElement>) => {
        if (!drag.current) return
        drag.current = null
        e.currentTarget.releasePointerCapture?.(e.pointerId)
        onEditEnd()
    }

    const key = (e: KeyboardEvent<SVGElement>, p: OverlayPoint) => {
        if (!(frame.w > 0 && frame.h > 0)) return
        const mm = e.shiftKey ? BIG_STEP_MM : STEP_MM
        const [dx, dy] =
            e.key === 'ArrowLeft'
                ? [-mm, 0]
                : e.key === 'ArrowRight'
                  ? [mm, 0]
                  : e.key === 'ArrowUp'
                    ? [0, -mm]
                    : e.key === 'ArrowDown'
                      ? [0, mm]
                      : [0, 0]
        if (dx === 0 && dy === 0) return
        e.preventDefault()
        // No begin/end: key repeats merge through the store's 400 ms window, like a slider's arrow keys.
        onChange(p.key, {
            x: round(clamp01(p.value.x + dx / frame.w)),
            y: round(clamp01(p.value.y + dy / frame.h)),
        })
    }

    const accent = 'var(--color-accent)'
    return (
        <svg
            ref={svgRef}
            aria-label="Positions"
            viewBox={`${vx} ${vy} ${vw} ${vh}`}
            preserveAspectRatio="xMidYMid meet"
            width="100%"
            height="100%"
            className="pointer-events-none absolute inset-0"
        >
            {points.map((p) => {
                const cx = frame.x + p.value.x * frame.w
                const cy = frame.y + p.value.y * frame.h
                const r = DOT_PX * mmPerPx
                return (
                    <g key={p.key}>
                        <circle
                            role="button"
                            tabIndex={0}
                            aria-label={`${p.label}: drag to move`}
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill={accent}
                            fillOpacity={0.35}
                            stroke={accent}
                            strokeWidth={2 * mmPerPx}
                            className="pointer-events-auto cursor-move touch-none focus-visible:outline-2 focus-visible:outline-accent"
                            onPointerDown={(e) => begin(e, p)}
                            onPointerMove={move}
                            onPointerUp={end}
                            onPointerCancel={end}
                            onLostPointerCapture={end}
                            onKeyDown={(e) => key(e, p)}
                        />
                        <text
                            x={cx + r + 4 * mmPerPx}
                            y={cy}
                            dominantBaseline="middle"
                            fontSize={11 * mmPerPx}
                            fill={accent}
                            stroke="var(--color-paper)"
                            strokeWidth={3 * mmPerPx}
                            paintOrder="stroke"
                            className="select-none"
                        >
                            {p.label}
                        </text>
                    </g>
                )
            })}
        </svg>
    )
}

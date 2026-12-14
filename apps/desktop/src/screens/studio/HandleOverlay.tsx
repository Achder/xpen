import type { Handle } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { fitViewBox, type ViewBox } from './viewport'

export interface HandleOverlayProps {
    /** The artwork frame in sheet mm. */
    frame: Rect
    viewBox: ViewBox
    handles: Handle[]
    /** Sheet mm per CSS px, so the controls keep their on-screen size. */
    mmPerPx: number
    onChange(handles: Handle[]): void
    onEditStart(): void
    onEditEnd(): void
}

const BODY_PX = 12
const KNOB_PX = 14
const STEP = 0.01
const BIG_STEP = 0.1
const round = (v: number) => Math.round(v * 1e6) / 1e6

interface Drag {
    index: number
    part: 'body' | 'knob'
    startX: number
    startY: number
    start: Handle
}

/** Draggable circles over the sheet, one per handle; the svg itself lets pointer events through to the canvas. */
export function HandleOverlay({
    frame,
    viewBox,
    handles,
    mmPerPx,
    onChange,
    onEditStart,
    onEditEnd,
}: HandleOverlayProps) {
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

    const replace = (index: number, next: Handle) => onChange(handles.map((h, i) => (i === index ? next : h)))

    const begin = (e: PointerEvent<SVGCircleElement>, index: number, part: Drag['part']) => {
        if (e.button !== 0) return
        const at = toMm(e)
        if (!at) return
        e.preventDefault()
        e.stopPropagation()
        // jsdom has no pointer capture.
        e.currentTarget.setPointerCapture?.(e.pointerId)
        drag.current = { index, part, startX: at.x, startY: at.y, start: handles[index] }
        onEditStart()
    }
    const move = (e: PointerEvent<SVGCircleElement>) => {
        const d = drag.current
        const at = toMm(e)
        if (!d) return
        // The button was released where we could not see it (a context menu): stop following the pointer.
        if (e.buttons === 0) return end(e)
        if (!at || !(frame.w > 0)) return
        const dx = (at.x - d.startX) / frame.w
        const dy = (at.y - d.startY) / frame.w
        replace(
            d.index,
            d.part === 'body'
                ? { ...d.start, x: round(d.start.x + dx), y: round(d.start.y + dy) }
                : { ...d.start, radius: round(d.start.radius + dx) }
        )
    }
    const end = (e: PointerEvent<SVGCircleElement>) => {
        if (!drag.current) return
        drag.current = null
        e.currentTarget.releasePointerCapture?.(e.pointerId)
        onEditEnd()
    }

    const key = (e: KeyboardEvent<SVGCircleElement>, index: number) => {
        const h = handles[index]
        const step = e.shiftKey ? BIG_STEP : STEP
        let next: Handle | null = null
        switch (e.key) {
            case 'ArrowLeft':
                next = { ...h, x: round(h.x - step) }
                break
            case 'ArrowRight':
                next = { ...h, x: round(h.x + step) }
                break
            case 'ArrowUp':
                next = { ...h, y: round(h.y - step) }
                break
            case 'ArrowDown':
                next = { ...h, y: round(h.y + step) }
                break
            case '+':
            case '=':
                next = { ...h, radius: round(h.radius + STEP) }
                break
            case '-':
                next = { ...h, radius: round(h.radius - STEP) }
                break
        }
        if (!next) return
        e.preventDefault()
        // No begin/end: key repeats merge through the store's 400 ms window, like a slider's arrow keys.
        replace(index, next)
    }

    const stroke = 'var(--color-accent)'
    return (
        <svg
            ref={svgRef}
            aria-label="Handles"
            viewBox={`${vx} ${vy} ${vw} ${vh}`}
            preserveAspectRatio="xMidYMid meet"
            width="100%"
            height="100%"
            className="pointer-events-none absolute inset-0"
        >
            {handles.map((h, i) => {
                const cx = frame.x + h.x * frame.w
                const cy = frame.y + h.y * frame.w
                const r = BODY_PX * mmPerPx
                const kx = cx + KNOB_PX * mmPerPx
                const ky = cy - KNOB_PX * mmPerPx
                return (
                    <g key={i}>
                        <line x1={cx} y1={cy} x2={kx} y2={ky} stroke={stroke} strokeWidth={mmPerPx} />
                        <circle
                            role="button"
                            tabIndex={0}
                            aria-label={`Ball ${i + 1}`}
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill={stroke}
                            fillOpacity={h.radius >= 0 ? 0.35 : 0}
                            stroke={stroke}
                            strokeWidth={2 * mmPerPx}
                            className="pointer-events-auto cursor-grab touch-none focus-visible:outline-2 focus-visible:outline-accent"
                            onPointerDown={(e) => begin(e, i, 'body')}
                            onPointerMove={move}
                            onPointerUp={end}
                            onPointerCancel={end}
                            onLostPointerCapture={end}
                            onKeyDown={(e) => key(e, i)}
                        />
                        <circle
                            role="button"
                            tabIndex={-1}
                            aria-label={`Ball ${i + 1} size`}
                            cx={kx}
                            cy={ky}
                            r={4 * mmPerPx}
                            fill="var(--color-paper)"
                            stroke={stroke}
                            strokeWidth={2 * mmPerPx}
                            className="pointer-events-auto cursor-ew-resize touch-none"
                            onPointerDown={(e) => begin(e, i, 'knob')}
                            onPointerMove={move}
                            onPointerUp={end}
                            onPointerCancel={end}
                            onLostPointerCapture={end}
                            onKeyDown={(e) => key(e, i)}
                        />
                    </g>
                )
            })}
        </svg>
    )
}

import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

export interface SplitHandleProps {
    /** The height of the panel below, px. */
    height: number
    min: number
    max: number
    onChange(height: number): void
}

const KEY_STEP = 16

/** The bar between the preview and the panel below it: drag it (or press ArrowUp / ArrowDown) to resize the panel. */
export function SplitHandle({ height, min, max, onChange }: SplitHandleProps) {
    // Where the drag started: the pointer's y and the height then.
    const drag = useRef<{ y: number; height: number } | null>(null)
    const set = (h: number) => {
        const next = Math.min(max, Math.max(min, h))
        if (next !== height) onChange(next)
    }

    const begin = (e: PointerEvent<HTMLDivElement>) => {
        drag.current = { y: e.clientY, height }
        e.currentTarget.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent<HTMLDivElement>) => {
        // Up makes the panel below higher.
        if (drag.current) set(drag.current.height + drag.current.y - e.clientY)
    }
    const end = (e: PointerEvent<HTMLDivElement>) => {
        drag.current = null
        e.currentTarget.releasePointerCapture(e.pointerId)
    }
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        set(height + (e.key === 'ArrowUp' ? KEY_STEP : -KEY_STEP))
    }

    return (
        <div
            role="separator"
            aria-label="Node editor height"
            aria-orientation="horizontal"
            aria-valuenow={height}
            aria-valuemin={min}
            aria-valuemax={max}
            tabIndex={0}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={onKeyDown}
            className="group flex h-2 shrink-0 cursor-row-resize touch-none items-center focus-visible:outline-none"
        >
            <div className="h-px w-full bg-line transition-colors group-hover:bg-muted group-focus-visible:h-0.5 group-focus-visible:bg-accent" />
        </div>
    )
}

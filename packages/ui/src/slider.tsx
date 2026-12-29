import { useEffect, useId, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { format, fraction, snap, trackPointer } from './controls/math'
import { ValueField } from './controls/value-field'

export interface SliderProps {
    label: string
    value: number
    min: number
    max: number
    step: number
    /**
     * The ends of the track; default `min` and `max`, which stay the limits of the value field. A value outside them
     * puts the thumb at the end.
     */
    range?: { min: number; max: number }
    /** Value restored on double-click; defaults to the value at mount. */
    reset?: number
    onChange(v: number): void
    /** Fires when an interaction ends (the input's native `change` event) and on reset. */
    onCommit?(v: number): void
    /** Fires on pointerdown on the input: a drag begins. */
    onEditStart?(): void
    /** Fires on the first window pointerup or pointercancel after a start, whether or not the value changed. */
    onEditEnd?(): void
    /** Shown after the value, e.g. 'mm'. */
    unit?: string
    /** An opacity: the track fades from transparent to this CSS color over a checkerboard. */
    tint?: string
    /** A drawing of the value above the track; dragging across it sets the value too. */
    preview?: ReactNode
}

const CHECKER = 'repeating-conic-gradient(var(--color-line) 0 25%, var(--color-surface-2) 0 50%) 0 0 / 6px 6px'

export function Slider({
    label,
    value,
    min,
    max,
    step,
    range = { min, max },
    reset,
    onChange,
    onCommit,
    onEditStart,
    onEditEnd,
    unit,
    tint,
    preview,
}: SliderProps) {
    const id = useId()
    const inputRef = useRef<HTMLInputElement>(null)
    const mountValue = useRef(value)
    const commitRef = useRef(onCommit)

    const startRef = useRef(onEditStart)
    const endRef = useRef(onEditEnd)
    const endActive = useRef<(() => void) | null>(null)
    /** Whether the value is outside the ends of the track, and whether the press now down moved the thumb. */
    const outside = useRef(false)
    const moved = useRef(false)
    const changeRef = useRef(onChange)

    useEffect(() => {
        changeRef.current = onChange
        outside.current = value < range.min || value > range.max
        commitRef.current = onCommit
        startRef.current = onEditStart
        endRef.current = onEditEnd
    })

    // A drag still running at unmount ends, so a gesture never stays open.
    useEffect(() => () => endActive.current?.(), [])

    function beginDrag(e: PointerEvent<HTMLInputElement>) {
        if (e.button !== 0 || endActive.current) return
        moved.current = false
        const end = (ev?: Event) => {
            window.removeEventListener('pointerup', end)
            window.removeEventListener('pointercancel', end)
            endActive.current = null
            // The thumb is at the end already, so the input reports no change for a press there.
            if (ev?.type === 'pointerup' && outside.current && !moved.current && inputRef.current) {
                const at = Number(inputRef.current.value)
                changeRef.current(at)
                commitRef.current?.(at)
            }
            endRef.current?.()
        }
        endActive.current = end
        window.addEventListener('pointerup', end)
        window.addEventListener('pointercancel', end)
        startRef.current?.()
    }

    // React's onChange maps to the native `input` event; commit needs the native `change` event.
    useEffect(() => {
        const input = inputRef.current
        if (!input) return
        const handler = () => commitRef.current?.(Number(input.value))
        input.addEventListener('change', handler)
        return () => input.removeEventListener('change', handler)
    }, [])

    // A range that spans zero fills from zero, so the sign of the value is visible.
    const at = fraction(range, value) * 100
    const zero = range.min < 0 && range.max > 0 ? fraction(range, 0) * 100 : 0
    const thumb = Math.min(range.max, Math.max(range.min, value))
    const track = tint
        ? `linear-gradient(to right, transparent, ${tint}), ${CHECKER}`
        : `linear-gradient(to right, var(--color-line) 0 ${Math.min(zero, at)}%, var(--color-accent) ${Math.min(zero, at)}% ${Math.max(zero, at)}%, var(--color-line) ${Math.max(zero, at)}% 100%)`

    return (
        <div className="flex min-w-0 flex-col justify-between gap-1">
            <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={id} className="truncate text-xs text-muted">
                    {label}
                </label>
                <ValueField
                    label={label}
                    value={value}
                    min={min}
                    max={max}
                    step={step}
                    unit={unit}
                    onChange={(v) => {
                        onChange(v)
                        onCommit?.(v)
                    }}
                    className="-mr-1"
                />
            </div>
            {preview && (
                <div
                    onPointerDown={(e) => {
                        if (e.button !== 0) return
                        e.preventDefault()
                        const box = e.currentTarget.getBoundingClientRect()
                        const place = (ev: { clientX: number }) =>
                            onChange(
                                snap(
                                    { ...range, step },
                                    range.min + ((ev.clientX - box.left) / box.width) * (range.max - range.min)
                                )
                            )
                        startRef.current?.()
                        place(e)
                        trackPointer(e, place, () => endRef.current?.())
                    }}
                    onDoubleClick={() => onChange(reset ?? mountValue.current)}
                    className="cursor-ew-resize touch-none"
                >
                    {preview}
                </div>
            )}
            <input
                ref={inputRef}
                id={id}
                type="range"
                min={range.min}
                max={range.max}
                step={step}
                value={thumb}
                // a screen reader would read the place of the thumb
                aria-valuetext={thumb === value ? undefined : format(value, step)}
                onPointerDown={beginDrag}
                onChange={(e) => {
                    moved.current = true
                    onChange(Number(e.target.value))
                }}
                onDoubleClick={() => {
                    const next = reset ?? mountValue.current
                    onChange(next)
                    onCommit?.(next)
                }}
                style={{ '--track': track } as CSSProperties}
                className="xp-slider"
            />
        </div>
    )
}

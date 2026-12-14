import { useId, type PointerEvent, type ReactNode } from 'react'
import { cn } from '../cn'
import type { NumberControlProps } from './dial'
import { snap, trackPointer } from './math'
import { ValueField } from './value-field'

/**
 * A small integer range as a row of rising bars, filled up to the value. Click or drag across the bars to set it;
 * double-click resets.
 */
export function Steps({
    label,
    value,
    min,
    max,
    step,
    reset,
    unit,
    onChange,
    onEditStart,
    onEditEnd,
    preview,
}: NumberControlProps & { preview?: ReactNode }) {
    const id = useId()
    const count = Math.round((max - min) / step) + 1
    const values = Array.from({ length: count }, (_, i) => snap({ min, max, step }, min + i * step))

    function onPointerDown(e: PointerEvent<HTMLDivElement>) {
        if (e.button !== 0) return
        e.preventDefault()
        const box = e.currentTarget.getBoundingClientRect()
        const place = (ev: { clientX: number }) => {
            const i = Math.floor(((ev.clientX - box.left) / box.width) * count)
            onChange(values[Math.min(count - 1, Math.max(0, i))])
        }
        onEditStart?.()
        place(e)
        trackPointer(e, place, onEditEnd)
    }

    return (
        <div className="flex min-w-0 flex-col justify-between gap-1">
            <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={id} className="truncate text-xs text-muted">
                    {label}
                </label>
                <ValueField
                    label={label}
                    value={value}
                    unit={unit}
                    min={min}
                    max={max}
                    step={step}
                    onChange={onChange}
                />
            </div>
            {preview}
            <div
                onPointerDown={onPointerDown}
                onDoubleClick={() => onChange(reset)}
                className="relative flex h-7 cursor-pointer touch-none items-end gap-[2px] rounded-xs outline-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
            >
                {values.map((v, i) => (
                    <div
                        key={v}
                        className={cn(
                            'min-w-0 flex-1 rounded-t-[2px] transition-colors',
                            v <= value ? 'bg-accent' : 'bg-line hover:bg-muted/60',
                            v === value && 'bg-text'
                        )}
                        style={{ height: `${30 + (70 * i) / Math.max(1, count - 1)}%` }}
                    />
                ))}
                <input
                    id={id}
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    onChange={(e) => onChange(Number(e.target.value))}
                    className="sr-only"
                />
            </div>
        </div>
    )
}

import { useState } from 'react'
import { cn } from '../cn'
import { format, snap, type Range } from './math'

export interface ValueFieldProps extends Range {
    /** The param's name, for the field's accessible name ("Type Rotation"). */
    label: string
    value: number
    unit?: string
    onChange(v: number): void
    className?: string
}

/** The value as text. Click it to type an exact value: Enter or leaving the field sets it, Escape cancels. */
export function ValueField({ label, value, unit, min, max, step, onChange, className }: ValueFieldProps) {
    const [draft, setDraft] = useState<string | null>(null)
    const text = format(value, step)

    function commit() {
        if (draft === null) return
        const n = Number(draft.replace('−', '-').replace(',', '.'))
        setDraft(null)
        // only clicked: the value can have more digits than the step
        if (draft === String(value)) return
        if (draft.trim() !== '' && Number.isFinite(n)) onChange(snap({ min, max, step }, n))
    }

    if (draft !== null) {
        return (
            <input
                aria-label={`Type ${label}`}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') commit()
                    if (e.key === 'Escape') setDraft(null)
                    e.stopPropagation()
                }}
                className={cn(
                    'w-16 rounded-xs border border-accent bg-bg px-1 text-right font-mono text-xs tabular-nums text-text outline-none',
                    className
                )}
            />
        )
    }
    return (
        <button
            type="button"
            aria-label={`Type ${label}`}
            onClick={() => setDraft(String(value))}
            className={cn(
                'cursor-text rounded-xs px-1 font-mono text-xs tabular-nums text-text transition-colors',
                'hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent',
                className
            )}
        >
            {text}
            {unit && <span className="text-muted">{unit === '°' ? unit : ` ${unit}`}</span>}
        </button>
    )
}

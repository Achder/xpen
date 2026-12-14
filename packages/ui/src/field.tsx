import { useId } from 'react'
import { cn } from './cn'

export interface TextFieldProps {
    label: string
    value: string
    onChange(v: string): void
    error?: string
    hint?: string
    placeholder?: string
    disabled?: boolean
    id?: string
}

type InternalProps = TextFieldProps & { unit?: string; inputMode?: 'decimal' | 'text'; mono?: boolean }

function Field({
    label,
    value,
    onChange,
    error,
    hint,
    placeholder,
    disabled,
    id,
    unit,
    inputMode,
    mono,
}: InternalProps) {
    const autoId = useId()
    const inputId = id ?? autoId
    const hintId = `${inputId}-hint`
    const errorId = `${inputId}-error`
    const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-xs text-muted">
                {label}
            </label>
            <div
                className={cn(
                    'flex h-9 items-center rounded-sm border bg-surface-2 transition-colors',
                    'focus-within:border-accent focus-within:outline-1 focus-within:outline-accent',
                    error ? 'border-danger' : 'border-line',
                    disabled && 'opacity-40'
                )}
            >
                <input
                    id={inputId}
                    value={value}
                    disabled={disabled}
                    placeholder={placeholder}
                    inputMode={inputMode}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => onChange(e.target.value)}
                    className={cn(
                        'h-full w-full min-w-0 flex-1 bg-transparent px-3 text-sm text-text outline-none',
                        'placeholder:text-muted/60',
                        mono && 'font-mono tabular-nums'
                    )}
                />
                {unit && <span className="pr-3 font-mono text-xs text-muted">{unit}</span>}
            </div>
            {error && (
                <p id={errorId} className="text-xs text-danger">
                    {error}
                </p>
            )}
            {hint && (
                <p id={hintId} className="text-xs text-muted">
                    {hint}
                </p>
            )}
        </div>
    )
}

export function TextField(props: TextFieldProps) {
    return <Field {...props} />
}

export function NumberField(props: TextFieldProps & { unit?: string }) {
    return <Field {...props} inputMode="decimal" mono />
}

/** A multi-line text field: Enter adds a line. */
export function TextArea({ label, value, onChange, disabled, id, rows = 4 }: TextFieldProps & { rows?: number }) {
    const autoId = useId()
    const inputId = id ?? autoId
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-xs text-muted">
                {label}
            </label>
            <textarea
                id={inputId}
                value={value}
                rows={rows}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                className={cn(
                    'w-full resize-y rounded-sm border border-line bg-surface-2 px-3 py-2 text-sm text-text outline-none',
                    'transition-colors focus:border-accent focus:outline-1 focus:outline-accent',
                    disabled && 'opacity-40'
                )}
            />
        </div>
    )
}

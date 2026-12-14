import { useId } from 'react'

export interface ColorFieldProps {
    label: string
    /** `#rrggbb` */
    value: string
    onChange(hex: string): void
}

export function ColorField({ label, value, onChange }: ColorFieldProps) {
    const id = useId()
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-xs text-muted">
                {label}
            </label>
            <div className="flex h-9 items-center gap-3 rounded-sm border border-line bg-surface-2 px-2 transition-colors focus-within:border-accent">
                <input
                    id={id}
                    type="color"
                    value={value}
                    onChange={(e) => onChange(e.target.value.toLowerCase())}
                    className="h-6 w-8 cursor-pointer rounded-sm border-0 bg-transparent p-0 accent-accent"
                />
                <span className="font-mono text-xs tabular-nums text-text">{value}</span>
            </div>
        </div>
    )
}

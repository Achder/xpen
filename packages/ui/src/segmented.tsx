import { ToggleGroup } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from './cn'

export function Segmented<T extends string>({
    label,
    value,
    options,
    onChange,
    className,
}: {
    className?: string
    label: string
    value: T
    /** `icon`: a small drawing shown above the label. */
    options: { value: T; label: string; icon?: ReactNode }[]
    onChange(v: T): void
}) {
    return (
        <ToggleGroup.Root
            type="single"
            value={value}
            aria-label={label}
            // Radix reports '' when the active item is clicked again; a segmented control always has a value.
            onValueChange={(v) => v && onChange(v as T)}
            className={cn('inline-flex rounded-sm border border-line bg-surface-2 p-0.5', className)}
        >
            {options.map((o) => (
                <ToggleGroup.Item
                    key={o.value}
                    value={o.value}
                    className={cn(
                        'flex-1 whitespace-nowrap rounded-xs px-2.5 font-mono text-xs text-muted transition-colors hover:text-text',
                        o.icon
                            ? 'flex h-12 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[10px]'
                            : 'h-7',
                        'focus-visible:outline-2 focus-visible:outline-accent',
                        'data-[state=on]:bg-accent data-[state=on]:text-bg'
                    )}
                >
                    {o.icon}
                    {o.icon ? <span className="max-w-full truncate">{o.label}</span> : o.label}
                </ToggleGroup.Item>
            ))}
        </ToggleGroup.Root>
    )
}

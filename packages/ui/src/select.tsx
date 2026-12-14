import { Select as RadixSelect } from 'radix-ui'
import { useId } from 'react'
import { cn } from './cn'

export function Select({
    label,
    value,
    options,
    onChange,
    disabled,
    placeholder,
    variant = 'field',
}: {
    label: string
    value: string
    options: { value: string; label: string }[]
    onChange(v: string): void
    disabled?: boolean
    placeholder?: string
    /** `inline` is a compact, borderless trigger for dense bars; its label is for screen readers only. */
    variant?: 'field' | 'inline'
}) {
    const id = useId()
    const inline = variant === 'inline'
    return (
        <div className={inline ? 'flex' : 'flex flex-col gap-1.5'}>
            <label id={id} className={inline ? 'sr-only' : 'text-xs text-muted'}>
                {label}
            </label>
            <RadixSelect.Root value={value} onValueChange={onChange} disabled={disabled}>
                <RadixSelect.Trigger
                    aria-labelledby={id}
                    title={options.find((o) => o.value === value)?.label}
                    className={cn(
                        'flex items-center justify-between rounded-sm text-text transition-colors',
                        inline
                            ? 'h-5 gap-1 px-1.5 hover:bg-surface-2 data-[state=open]:bg-surface-2'
                            : 'h-9 gap-2 border border-line bg-surface-2 px-3 text-sm hover:border-muted',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                        'disabled:cursor-not-allowed disabled:opacity-40'
                    )}
                >
                    <span className="min-w-0 flex-1 truncate text-left">
                        <RadixSelect.Value placeholder={placeholder} />
                    </span>
                    <RadixSelect.Icon aria-hidden="true" className="shrink-0 text-muted">
                        ▾
                    </RadixSelect.Icon>
                </RadixSelect.Trigger>
                <RadixSelect.Portal>
                    <RadixSelect.Content
                        position="popper"
                        sideOffset={4}
                        className="z-50 min-w-(--radix-select-trigger-width) rounded-sm border border-line bg-surface p-1 shadow-xl"
                    >
                        <RadixSelect.Viewport>
                            {options.map((o) => (
                                <RadixSelect.Item
                                    key={o.value}
                                    value={o.value}
                                    className={cn(
                                        'cursor-default rounded-sm px-2.5 py-1.5 text-text outline-none',
                                        inline ? 'font-mono text-[11px]' : 'text-sm',
                                        'data-highlighted:bg-surface-2 data-[state=checked]:text-accent'
                                    )}
                                >
                                    <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                                </RadixSelect.Item>
                            ))}
                        </RadixSelect.Viewport>
                    </RadixSelect.Content>
                </RadixSelect.Portal>
            </RadixSelect.Root>
        </div>
    )
}

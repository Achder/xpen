import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md'

const variants: Record<Variant, string> = {
    primary: 'bg-accent text-bg font-semibold hover:brightness-110',
    secondary: 'bg-surface-2 text-text border border-line hover:border-muted',
    ghost: 'bg-transparent text-text hover:bg-surface-2',
    danger: 'bg-transparent text-danger border border-danger/50 hover:bg-danger/10',
}

const sizes: Record<Size, string> = {
    sm: 'h-7 px-2.5 text-xs',
    md: 'h-9 px-4 text-sm',
}

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export function Button({
    variant = 'secondary',
    size = 'md',
    loading = false,
    disabled,
    className,
    children,
    type = 'button',
    ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
    return (
        <button
            type={type}
            {...rest}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            className={cn(
                'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-sm font-sans transition-colors',
                'disabled:cursor-not-allowed disabled:opacity-40',
                focusRing,
                variants[variant],
                sizes[size],
                className
            )}
        >
            {loading && (
                <span
                    aria-hidden="true"
                    className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                />
            )}
            {children}
        </button>
    )
}

export function IconButton({
    label,
    icon,
    className,
    type = 'button',
    ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ReactNode }) {
    return (
        <button
            type={type}
            title={label}
            {...rest}
            aria-label={label}
            className={cn(
                'inline-flex size-8 items-center justify-center rounded-sm text-muted transition-colors',
                'hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-40',
                focusRing,
                className
            )}
        >
            {icon}
        </button>
    )
}

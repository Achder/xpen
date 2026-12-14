import { cn } from './cn'

const tones = {
    ok: 'bg-ok shadow-[0_0_6px_var(--color-ok)]',
    warn: 'bg-warn',
    danger: 'bg-danger',
    idle: 'bg-muted',
}

export function StatusDot({ tone, label }: { tone: keyof typeof tones; label: string }) {
    return (
        <span
            role="img"
            aria-label={label}
            title={label}
            className={cn('inline-block size-2 rounded-full', tones[tone])}
        />
    )
}

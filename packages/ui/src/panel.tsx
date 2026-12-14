import { useId, type ReactNode } from 'react'
import { cn } from './cn'

export function Panel({
    title,
    actions,
    children,
    className,
}: {
    title: string
    actions?: ReactNode
    children: ReactNode
    className?: string
}) {
    const id = useId()
    return (
        <section aria-labelledby={id} className={cn('rounded-md border border-line bg-surface', className)}>
            <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 id={id} className="text-sm font-semibold text-text">
                    {title}
                </h2>
                {actions && <div className="flex items-center gap-1">{actions}</div>}
            </header>
            <div className="p-4">{children}</div>
        </section>
    )
}

import type { LucideIcon } from 'lucide-react'
import { ListOrdered, PenTool, Printer } from 'lucide-react'
import { cn } from '@xpen/ui'

/** Top-level screens: design in the Studio, set up the Plotter, follow the Jobs. */
export type Screen = 'studio' | 'plotter' | 'jobs'

const items: { screen: Screen; label: string; icon: LucideIcon }[] = [
    { screen: 'studio', label: 'Studio', icon: PenTool },
    { screen: 'plotter', label: 'Plotter', icon: Printer },
    { screen: 'jobs', label: 'Jobs', icon: ListOrdered },
]

export function NavRail({ screen, onNavigate }: { screen: Screen; onNavigate: (screen: Screen) => void }) {
    return (
        <nav aria-label="Main" className="flex h-full w-20 flex-col items-center gap-1 py-3">
            {items.map(({ screen: target, label, icon: Icon }) => {
                const active = target === screen
                return (
                    <button
                        key={target}
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        onClick={() => onNavigate(target)}
                        className={cn(
                            'flex w-16 flex-col items-center gap-1 rounded-sm py-2 text-[11px] font-medium transition-colors',
                            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                            active ? 'bg-surface-2 text-accent' : 'text-muted hover:bg-surface-2 hover:text-text'
                        )}
                    >
                        <Icon aria-hidden="true" className="size-5" strokeWidth={1.75} />
                        {label}
                    </button>
                )
            })}
        </nav>
    )
}

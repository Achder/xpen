import type { GraphGroup } from '@xpen/tools'

export interface GroupPathProps {
    /** The name of the template: the top level. */
    root: string
    /** From the outermost group to the open one. */
    path: readonly GraphGroup[]
    onOpen(id: string | null): void
}

/** Where the open group is, "Grid › Warped Grid": each part above it opens that level. Nothing at the top level. */
export function GroupPath({ root, path, onOpen }: GroupPathProps) {
    if (path.length === 0) return null
    const above = [{ id: null, name: root }, ...path.slice(0, -1)]
    return (
        <nav
            aria-label="Open group"
            className="max-w-[calc(100cqw-30px)] rounded-sm border border-line bg-surface px-2 py-1 text-xs text-muted"
        >
            <ol className="flex items-center gap-x-1.5">
                {above.map(({ id, name }) => (
                    <li key={id ?? ''} className="flex min-w-0 items-center gap-1.5">
                        <button
                            type="button"
                            className="max-w-40 min-w-0 truncate rounded-sm hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
                            onClick={() => onOpen(id)}
                        >
                            {name}
                        </button>
                        <span aria-hidden="true">›</span>
                    </li>
                ))}
                <li aria-current="location" className="max-w-40 min-w-0 truncate text-text">
                    {path[path.length - 1].name}
                </li>
            </ol>
        </nav>
    )
}

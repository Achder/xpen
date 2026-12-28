import { hasRoom, nodeTypes, subGraphs, type Graph } from '@xpen/tools'
import { Button, TextField } from '@xpen/ui'
import { useEffect, useMemo, useRef, useState } from 'react'

export interface AddNodeMenuProps {
    graph: Graph
    /** The open group, where a new node goes; null for the top level. */
    group: string | null
    onAdd(type: string): void
}

const GROUPS = [
    { category: 'source', title: 'Sources' },
    { category: 'pattern', title: 'Patterns' },
    { category: 'points', title: 'Points' },
    { category: 'number', title: 'Numbers' },
    { category: 'modify', title: 'Modifiers' },
] as const

const rank = (category: string) => GROUPS.findIndex((g) => g.category === category)

/**
 * What can be added, in the order shown (by group, then name): the node types of the groups shown, not the output node,
 * and the sub graphs. Each of these is a source.
 */
const addable = [
    ...[...nodeTypes.values()].filter((t) => t.output !== null && rank(t.category) >= 0),
    ...[...subGraphs].map(([type, { name }]) => ({ type, name, category: 'source' as const })),
]
    .map((t) => ({ type: t.type, name: t.name, category: t.category }))
    .sort((a, b) => rank(a.category) - rank(b.category) || a.name.localeCompare(b.name))

/** A button that opens a searchable list of node types; picking one (or Enter on the first match with room) adds it. */
export function AddNodeMenu({ graph, group, onAdd }: AddNodeMenuProps) {
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const root = useRef<HTMLDivElement>(null)
    const matches = useMemo(() => {
        const q = query.trim().toLowerCase()
        return addable.filter((t) => t.name.toLowerCase().includes(q))
    }, [query])
    /** The entries that the graph has no room for; only the open menu needs them. */
    const noRoom = useMemo(
        () => new Set(open ? addable.filter((t) => !hasRoom(graph, t.type, group)).map((t) => t.type) : []),
        [open, graph, group]
    )
    const first = matches.find((t) => !noRoom.has(t.type))

    function close() {
        setOpen(false)
        setQuery('')
    }

    /** Before the element with the focus goes away: on the page the keys of the editor would do nothing. */
    const focusButton = () => root.current?.querySelector('button')?.focus()

    function add(type: string) {
        focusButton()
        close()
        onAdd(type)
    }

    // The search field has the focus on open; a click outside closes. So does Escape, wherever the focus is: the open
    // menu takes the key before anything else sees it, so that the editor does not leave the group too.
    useEffect(() => {
        if (!open) return
        root.current?.querySelector('input')?.focus()
        const onDown = (e: PointerEvent) => {
            if (e.target instanceof Node && !root.current?.contains(e.target)) {
                setOpen(false)
                setQuery('')
            }
        }
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            focusButton()
            setOpen(false)
            setQuery('')
        }
        document.addEventListener('pointerdown', onDown)
        document.addEventListener('keydown', onKey, true)
        return () => {
            document.removeEventListener('pointerdown', onDown)
            document.removeEventListener('keydown', onKey, true)
        }
    }, [open])

    return (
        <div ref={root} className="relative">
            <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
                Add node
            </Button>
            {open && (
                <div
                    role="dialog"
                    aria-label="Add node"
                    className="absolute top-full left-0 z-10 mt-1 flex max-h-[min(18rem,calc(100cqh-4rem))] w-56 flex-col gap-2 overflow-y-auto rounded-sm border border-line bg-surface p-2 shadow-xl"
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && first) {
                            e.preventDefault()
                            add(first.type)
                        }
                    }}
                >
                    <TextField label="Search nodes" value={query} onChange={setQuery} />
                    {noRoom.size > 0 && (
                        <p role="status" className="text-xs text-muted">
                            {noRoom.size === addable.length
                                ? 'The graph is full. Delete nodes to add more.'
                                : 'Some nodes have no room here.'}
                        </p>
                    )}
                    {GROUPS.map(({ category, title }) => {
                        const entries = matches.filter((t) => t.category === category)
                        return (
                            entries.length > 0 && (
                                <div key={category} className="flex flex-col gap-0.5">
                                    <h3 className="text-xs text-muted">{title}</h3>
                                    {entries.map((t) => (
                                        <button
                                            key={t.type}
                                            type="button"
                                            disabled={noRoom.has(t.type)}
                                            className="rounded-sm px-2 py-1 text-left text-sm text-text not-disabled:hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent"
                                            onClick={() => add(t.type)}
                                        >
                                            {t.name}
                                        </button>
                                    ))}
                                </div>
                            )
                        )
                    })}
                </div>
            )}
        </div>
    )
}

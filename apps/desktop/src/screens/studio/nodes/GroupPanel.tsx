import { borderLimit, groupPath, editorLevel, nodesIn, type Graph, type GraphGroup } from '@xpen/tools'
import { TextField } from '@xpen/ui'
import { useRef, useState } from 'react'
import { useStudio } from '../../../state/studio'
import { limitText } from './limit-text'

export interface GroupNameProps {
    templateId: string
    group: GraphGroup
}

/** The name of a group as a text field: Enter or leaving the field sets it, Escape gives back the old name. */
export function GroupName(props: GroupNameProps) {
    // a new field for another group: text typed for one must not go to the next (templates can share group ids)
    return <NameField key={`${props.templateId}/${props.group.id}`} {...props} />
}

function NameField({ templateId, group }: GroupNameProps) {
    const [draft, setDraft] = useState<string | null>(null)
    function commit() {
        if (draft === null) return
        setDraft(null)
        useStudio.getState().renameGroup(templateId, group.id, draft)
    }
    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                commit()
            }}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === 'Escape') setDraft(null)
            }}
        >
            <TextField label="Group name" value={draft ?? group.name} onChange={setDraft} />
        </form>
    )
}

interface Socket {
    key: string
    label: string
    socket: { node: string; input?: string }
}

/** The sockets of an item of the level `open`: its inputs, then its outputs. */
function socketsOf(graph: Graph, open: string | null, id: string): Socket[] {
    const item = editorLevel(graph, open).items.find((i) => i.id === id)
    if (!item) return []
    return [
        ...item.inputs.map(({ label, wire }) => ({
            key: `${wire.to}.${wire.input}`,
            label,
            socket: { node: wire.to, input: wire.input },
        })),
        ...item.outputs.map(({ label, from }) => ({
            key: from,
            // a group names its outputs after their nodes
            label: item.kind === 'group' ? `${label} · Output` : label,
            socket: { node: from },
        })),
    ]
}

/**
 * Which sockets of `item`, a node or group in the group `open`, that group shows on its border. A socket whose wire
 * crosses the border always shows. A socket that an inner group hides now, but the open one still has, is in the list:
 * it could not be taken away otherwise. A socket that the border has no room for is disabled; its tooltip says why.
 */
export function ShowOnGroup({
    templateId,
    graph,
    open,
    item,
}: {
    templateId: string
    graph: Graph
    open: string
    item: string
}) {
    const list = useRef<HTMLFieldSetElement>(null)
    const parent = groupPath(graph, open).at(-2)?.id ?? null
    const border = socketsOf(graph, parent, open)
    const shown = new Set(border.map((s) => s.key))
    const wired = new Set(
        editorLevel(graph, parent).wires.flatMap((w) => [
            ...(w.source === open ? [w.sourceHandle] : []),
            ...(w.target === open ? [w.targetHandle] : []),
        ])
    )
    const own = socketsOf(graph, open, item)
    const inner = new Set(nodesIn(graph, item))
    const hidden = border.filter((b) => inner.has(b.socket.node) && !own.some((s) => s.key === b.key))
    const sockets = [...own, ...hidden]
    return (
        <fieldset
            ref={list}
            tabIndex={-1}
            className="flex flex-col rounded-sm focus-visible:outline-2 focus-visible:outline-accent"
        >
            <legend className="text-xs text-muted">Show on group</legend>
            {sockets.length === 0 && <p className="text-xs text-muted">No sockets.</p>}
            {sockets.map(({ key, label, socket }) => {
                const limit = shown.has(key) ? null : borderLimit(graph, open, socket)
                const reason = limit ? limitText[limit] : undefined
                return (
                    <label key={key} title={reason} className="flex min-h-7 items-center gap-2.5 text-xs text-text">
                        <input
                            type="checkbox"
                            className="xp-switch disabled:cursor-not-allowed disabled:opacity-40"
                            checked={shown.has(key)}
                            disabled={wired.has(key) || limit !== null}
                            title={reason}
                            onChange={(e) => {
                                // This row goes away: with the focus on the page, the next Backspace would delete the item.
                                if (hidden.some((h) => h.key === key)) list.current?.focus()
                                useStudio.getState().showOnGroup(templateId, open, socket, e.target.checked)
                            }}
                        />
                        <span className="min-w-0">
                            {label}
                            {wired.has(key) && <span className="text-muted"> (wired outside the group)</span>}
                        </span>
                    </label>
                )
            })}
        </fieldset>
    )
}

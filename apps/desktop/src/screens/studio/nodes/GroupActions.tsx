import { duplicateItems, duplicateLimit, groupItems, groupLimit, type Graph, type Limit } from '@xpen/tools'
import { Button } from '@xpen/ui'
import { useImperativeHandle, useMemo, type Ref } from 'react'
import { useStudio } from '../../../state/studio'
import { limitText } from './limit-text'

/** What the shortcuts of the editor call; when the button is disabled, each only reports the limit that stops it. */
export interface GroupKeys {
    group(): void
    ungroup(): void
    duplicate(): void
}

export interface GroupActionsProps {
    templateId: string
    graph: Graph
    /** The selected items of the open level. */
    ids: readonly string[]
    /** Runs a store action, and selects and shows what it made. */
    run(action: () => void): void
    /** A shortcut did nothing because of this limit. */
    onLimit(limit: Limit): void
    ref: Ref<GroupKeys>
}

/**
 * The buttons that make and dissolve a group and copy items; each is disabled when it would do nothing. Its tooltip is
 * the shortcut, or the limit that stops it.
 */
export function GroupActions({ templateId, graph, ids, run, onLimit, ref }: GroupActionsProps) {
    // The edit functions know the rules (the Plot node, the limits): they give back the same graph for nothing to do.
    // A drag renders this for each move with the same selection in a new array. No id has a space.
    const selection = ids.join(' ')
    const { canGroup, canDuplicate, noGroup, noCopy } = useMemo(() => {
        const items = selection === '' ? [] : selection.split(' ')
        return {
            canGroup: groupItems(graph, items) !== graph,
            canDuplicate: duplicateItems(graph, items) !== graph,
            noGroup: groupLimit(graph, items),
            noCopy: duplicateLimit(graph, items),
        }
    }, [graph, selection])
    const canUngroup = ids.length === 1 && !!graph.groups?.some((g) => g.id === ids[0])
    const actions: GroupKeys = {
        group: () => {
            if (canGroup) run(() => useStudio.getState().groupItems(templateId, ids))
            else if (noGroup) onLimit(noGroup)
        },
        ungroup: () => canUngroup && run(() => useStudio.getState().ungroup(templateId, ids[0])),
        duplicate: () => {
            if (canDuplicate) run(() => useStudio.getState().duplicateItems(templateId, ids))
            else if (noCopy) onLimit(noCopy)
        },
    }
    useImperativeHandle(ref, () => actions)

    return (
        <>
            <Button
                size="sm"
                title={noGroup ? limitText[noGroup] : 'Cmd/Ctrl+G'}
                disabled={!canGroup}
                onClick={actions.group}
            >
                Group
            </Button>
            <Button size="sm" title="Cmd/Ctrl+Shift+G" disabled={!canUngroup} onClick={actions.ungroup}>
                Ungroup
            </Button>
            <Button
                size="sm"
                title={noCopy ? limitText[noCopy] : 'Cmd/Ctrl+D'}
                disabled={!canDuplicate}
                onClick={actions.duplicate}
            >
                Duplicate
            </Button>
        </>
    )
}

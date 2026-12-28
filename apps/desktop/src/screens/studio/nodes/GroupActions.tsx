import { duplicateItems, groupItems, type Graph } from '@xpen/tools'
import { Button } from '@xpen/ui'
import { useReactFlowStoreApi } from '@xyflow/react'
import { useImperativeHandle, type Ref } from 'react'
import { useStudio } from '../../../state/studio'

/** What the shortcuts of the editor call; each does nothing when its button is disabled. */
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
    /** Runs a store action and selects what it made; false when nothing changed. */
    edit(action: () => void): boolean
    ref: Ref<GroupKeys>
}

/** The buttons that make and dissolve a group and copy items; each is disabled when it would do nothing. */
export function GroupActions({ templateId, graph, ids, edit, ref }: GroupActionsProps) {
    const { optionsStore } = useReactFlowStoreApi()
    const run = (action: () => void) => {
        // The frame of a box selection would stay above the new items and take their clicks.
        if (edit(action)) optionsStore.setState({ nodesSelectionActive: false })
    }
    // The edit functions know the rules (the Plot node, the limits): they give back the same graph for nothing to do.
    const canGroup = groupItems(graph, ids) !== graph
    const canUngroup = ids.length === 1 && !!graph.groups?.some((g) => g.id === ids[0])
    const canDuplicate = duplicateItems(graph, ids) !== graph
    const actions: GroupKeys = {
        group: () => canGroup && run(() => useStudio.getState().groupItems(templateId, ids)),
        ungroup: () => canUngroup && run(() => useStudio.getState().ungroup(templateId, ids[0])),
        duplicate: () => canDuplicate && run(() => useStudio.getState().duplicateItems(templateId, ids)),
    }
    useImperativeHandle(ref, () => actions)

    return (
        <>
            <Button size="sm" title="Cmd/Ctrl+G" disabled={!canGroup} onClick={actions.group}>
                Group
            </Button>
            <Button size="sm" title="Cmd/Ctrl+Shift+G" disabled={!canUngroup} onClick={actions.ungroup}>
                Ungroup
            </Button>
            <Button size="sm" title="Cmd/Ctrl+D" disabled={!canDuplicate} onClick={actions.duplicate}>
                Duplicate
            </Button>
        </>
    )
}

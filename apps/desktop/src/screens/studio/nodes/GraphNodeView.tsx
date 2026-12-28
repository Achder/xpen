import { hasInputRows, type SocketType } from '@xpen/tools'
import { cn } from '@xpen/ui'
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react'
import { memo, useEffect, useRef } from 'react'
import type { FlowNode, FlowSocket } from './flow-model'

/** Each socket type has a shape of its own; its colour (`wire-<type>` in styles.css) is also the one of its wires. */
const SOCKETS: Record<SocketType, { title: string; className: string }> = {
    art: { title: 'Art', className: 'wire-art' },
    shapes: { title: 'Shapes', className: 'wire-shapes rounded-none' },
    field: {
        title: 'Field',
        className: 'wire-field size-[11px] rounded-none [clip-path:polygon(50%_0,100%_50%,50%_100%,0_50%)]',
    },
    points: {
        title: 'Points',
        className: 'wire-points rounded-none border-2 border-(color:--xy-handle-background-color) bg-surface',
    },
    number: {
        title: 'Number',
        className: 'wire-number border-2 border-(color:--xy-handle-background-color) bg-surface',
    },
}

/** A socket: round for art, square for shapes, a diamond for a field, a square with a hole for points, a ring for a number. */
function SocketHandle({ type, socket }: { type: 'source' | 'target'; socket: FlowSocket }) {
    const { title, className } = SOCKETS[socket.type]
    return (
        <Handle
            type={type}
            position={type === 'target' ? Position.Left : Position.Right}
            id={socket.handle}
            title={title}
            className={className}
        />
    )
}

/** A text in one line, cut at the largest width of the item; its title has all of it. */
const Cut = ({ text }: { text: string }) => (
    <div className="truncate" title={text}>
        {text}
    </div>
)

/**
 * One row for each socket of a side, with its label. The space below is a margin, not padding: the handle is at the
 * middle of the row, so the row must be only as high as the text.
 */
function SocketRows({ type, sockets }: { type: 'source' | 'target'; sockets: readonly FlowSocket[] }) {
    return sockets.map((socket) => (
        <div key={socket.handle} className={cn('relative mb-1.5 px-3 text-muted', type === 'source' && 'text-right')}>
            <Cut text={socket.label} />
            <SocketHandle type={type} socket={socket} />
        </div>
    ))
}

/**
 * An item of the open level: its name, the input sockets on the left and the output sockets on the right. A side with
 * one socket has it beside the name, a side with several has a row with a label for each; a number input always has its
 * row. A group has a double border; a node outside the open group is faint. The params stay in the panel.
 */
const GraphNodeView = memo(function GraphNodeView({ id, data, selected }: NodeProps<FlowNode>) {
    const { kind, name, inputs, outputs } = data
    const inputRows = hasInputRows(inputs)
    // The library measures the sockets when the size of the node changes. A border socket can come, go or change place
    // while the size stays, and its wire would end at the old place or not show.
    const updateInternals = useUpdateNodeInternals()
    const sockets = JSON.stringify([inputs.map((s) => s.handle), outputs.map((s) => s.handle)])
    const measured = useRef(sockets)
    useEffect(() => {
        if (measured.current === sockets) return
        measured.current = sockets
        updateInternals(id)
    }, [id, sockets, updateInternals])

    return (
        <div
            className={cn(
                // the largest width is `ITEM_WIDTH` of the tools package: less than one step of a chain
                'max-w-[200px] min-w-24 rounded-md border bg-surface font-mono text-xs',
                kind === 'group' && 'border-4 border-double',
                kind === 'outside' ? 'border-dashed bg-bg text-muted' : 'text-text',
                selected ? 'border-accent' : kind === 'group' ? 'border-muted' : 'border-line'
            )}
        >
            <div className="relative px-3 py-1.5">
                <Cut text={name} />
                {!inputRows && inputs.length === 1 && <SocketHandle type="target" socket={inputs[0]} />}
                {outputs.length === 1 && <SocketHandle type="source" socket={outputs[0]} />}
            </div>
            {inputRows && <SocketRows type="target" sockets={inputs} />}
            {outputs.length > 1 && <SocketRows type="source" sockets={outputs} />}
        </div>
    )
})

/** The library's node types: a module constant, so that the flow does not re-create its nodes. */
export const flowNodeTypes = { graph: GraphNodeView }

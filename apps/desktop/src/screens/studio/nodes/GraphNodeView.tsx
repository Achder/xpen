import type { SocketType } from '@xpen/tools'
import { cn } from '@xpen/ui'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { FlowNode } from './flow-model'

const SOCKET_TITLES: Record<SocketType, string> = {
    art: 'Art',
    shapes: 'Shapes',
    field: 'Field',
    points: 'Points',
}

/** A socket: round for art, square for shapes. */
function SocketHandle({ type, id, socket }: { type: 'source' | 'target'; id?: string; socket: SocketType }) {
    return (
        <Handle
            type={type}
            position={type === 'target' ? Position.Left : Position.Right}
            id={id}
            title={SOCKET_TITLES[socket]}
            data-socket={socket}
            className={socket === 'shapes' ? 'rounded-none' : undefined}
        />
    )
}

/**
 * A graph node in the editor: its name, an input socket on the left for each input (with the input's label when there
 * are several) and the output socket on the right. The params stay in the panel.
 */
const GraphNodeView = memo(function GraphNodeView({ data, selected }: NodeProps<FlowNode>) {
    const { name, inputs, outputType } = data
    const labelled = inputs.length > 1
    return (
        <div
            className={cn(
                'min-w-24 rounded-md border bg-surface font-mono text-xs text-text',
                selected ? 'border-accent' : 'border-line'
            )}
        >
            <div className="relative px-3 py-1.5">
                {name}
                {inputs.length === 1 && <SocketHandle type="target" id={inputs[0].key} socket={inputs[0].type} />}
                {outputType && <SocketHandle type="source" socket={outputType} />}
            </div>
            {labelled &&
                inputs.map((input) => (
                    <div key={input.key} className="relative px-3 pb-1.5 text-muted">
                        {input.label}
                        <SocketHandle type="target" id={input.key} socket={input.type} />
                    </div>
                ))}
        </div>
    )
})

/** The library's node types: a module constant, so that the flow does not re-create its nodes. */
export const flowNodeTypes = { graph: GraphNodeView }

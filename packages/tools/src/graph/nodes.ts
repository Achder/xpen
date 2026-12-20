import { borderNode, plotNode } from '../border'
import { positionNode } from '../placement'
import { defineNode, type NodeLookup, type NodeType } from './types'

/** Draws the back art, then the front art over it. */
export const mergeNode = defineNode({
    type: 'merge',
    name: 'Merge',
    category: 'modify',
    inputs: [
        { key: 'back', label: 'Back', type: 'art' },
        { key: 'front', label: 'Front', type: 'art' },
    ],
    output: 'art',
    params: {},
    lineArt: (_p, _ctx, inputs) => [...inputs.back, ...inputs.front],
})

/** Every node type, by its permanent `type` name. */
export const nodeTypes = new Map<string, NodeType<any, any>>(
    [plotNode, borderNode, positionNode, mergeNode].map((t): [string, NodeType<any, any>] => [t.type, t])
)

export const getNodeType: NodeLookup = (type) => nodeTypes.get(type)

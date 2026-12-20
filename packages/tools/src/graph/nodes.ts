import type { NodeLookup, NodeType } from './types'

/** Every node type, by its permanent `type` name. */
export const nodeTypes = new Map<string, NodeType<any, any>>()

export const getNodeType: NodeLookup = (type) => nodeTypes.get(type)

import type { Limit } from '@xpen/tools'

/** Why an edit is refused at a limit of the graph, and what to do. */
export const limitText: Record<Limit, string> = {
    nodes: 'Too many nodes for one graph. Delete nodes first.',
    wires: 'Too many wires for one graph. Delete wires first.',
    pins: 'Too many pinned parameters. Unpin some first.',
    groups: 'Too many groups for one graph. Ungroup some first.',
    depth: 'Too many groups inside each other. Ungroup one first.',
    sockets: 'Too many sockets on this group. Hide some first.',
}

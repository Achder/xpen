// What is read of a graph from storage. In a module of their own, so that `graph.ts` and `splits.ts` share them.

export const MAX_NODES = 200
/**
 * Raw wires read from storage; later ones are ignored. The usual graph has far fewer, but one with a number wire into
 * almost every param of many nodes can have more. Also the limit of the sockets on each side of a group border.
 */
export const MAX_WIRES = 2000
/** Raw exposed entries read from storage; later ones are ignored. */
export const MAX_EXPOSED = 2000
/** Raw shown sockets read of one stored node; later ones are ignored. */
export const MAX_SOCKETS = 200
/** Groups in a graph; later ones of a stored graph are ignored. */
export const MAX_GROUPS = 100
/** Groups in groups: the outermost one counts too. */
export const MAX_GROUP_DEPTH = 8

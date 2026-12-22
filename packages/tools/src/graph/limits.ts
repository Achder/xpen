// What is read of a graph from storage. In a module of their own, so that `graph.ts` and `splits.ts` share them.

export const MAX_NODES = 200
/** Raw wires read from storage; a valid graph has far fewer. */
export const MAX_WIRES = 2000
/** Raw exposed entries read from storage; later ones are ignored. */
export const MAX_EXPOSED = 2000

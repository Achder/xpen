/** Plotter pen slots are numbered 1..PEN_SLOTS. */
export const PEN_SLOTS = 8

export function isPenSlot(v: unknown): v is number {
    return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= PEN_SLOTS
}

/** The pen for item `i` of `n`: the pen list is spread evenly across the items. */
export function spreadPen(list: readonly number[], i: number, n: number): number {
    return list[Math.floor((i * list.length) / n)]
}

/** The pen of each of `n` items (see `spreadPen`). */
export function spreadPens(list: readonly number[], n: number): number[] {
    return Array.from({ length: n }, (_, i) => spreadPen(list, i, n))
}

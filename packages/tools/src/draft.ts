// Draft prepares: a fast, coarser first preview while a param is dragged. The rules for a draft:
// 1. Same composition: only the sampling of continuous things (points per curve, mesh or mask resolution) may drop.
// 2. Line art within about 1 mm of the full result, except near an occluding edge of a coarser mask.
// 3. The data stays valid for `lineArt`, `color`, `messages` and `dynamicOptions`, which read sizes from the data,
//    not from the params: the render worker runs `lineArt` on draft data outside the draft state.
// 4. Full-quality output stays bit-identical (`golden.test.ts`).
// 5. A result that is not exactly the full result must call `isDraft()`, so it is marked coarse: a result not marked
//    coarse is plotted and exported as final (`draft.test.ts` checks it).

/** Set while `draftPrepare` runs; `used` records that some step took the coarse path. */
let state: { used: boolean } | null = null

/**
 * Runs `fn` (a tool's prepare) as a draft: steps that ask `isDraft()` take a faster, coarser path, for a quick first
 * preview. `coarse` is false when no step did, so the value is already the full-quality result. Only the synchronous
 * part of `fn` is drafted.
 */
export function draftPrepare<T>(fn: () => T): { value: T; coarse: boolean } {
    const mine = { used: false }
    state = mine
    try {
        const value = fn()
        return { value, coarse: mine.used }
    } finally {
        state = null
    }
}

/** True inside `draftPrepare`. Call it only where the answer changes the result: it marks the result coarse. */
export function isDraft(): boolean {
    if (state) state.used = true
    return state !== null
}

/**
 * A sample count for the current prepare: `n` at full quality, `n * factor` (rounded, at least `min`) in a draft.
 * For the sampling of continuous things only (points per line, mesh or mask resolution), never for drawn elements.
 */
export function coarser(n: number, factor: number, min = 2): number {
    return isDraft() ? Math.max(min, Math.round(n * factor)) : n
}

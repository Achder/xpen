import { useEffect, useMemo } from 'react'
import type { PlotterInstance } from '@xpen/api-client'
import { PEN_SLOTS } from '@xpen/tools'
import { DEFAULT_PEN, sanitizePen, type PenStyle } from '@xpen/vector/line-art-svg'
import { selectedPlotter, useServer } from './server'
import { useSettings } from './settings'

/** The plotter's pens by slot (index 0 = slot 1); slots it does not define use the default pen. */
export function resolvePens(instance: PlotterInstance | null, count = PEN_SLOTS): PenStyle[] {
    return Array.from({ length: count }, (_, i) => {
        const pen = instance?.pens.find((p) => p.slot === i + 1)
        return pen ? sanitizePen(pen) : DEFAULT_PEN
    })
}

const samePens = (a: readonly PenStyle[], b: readonly PenStyle[]) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The selected plotter's pens; the last seen set while no plotter is known; else the defaults. The cached set itself
 * while it has the same pens, so the array stays the same (a preview does not draw again for it).
 */
export function usePens(): PenStyle[] {
    const plotter = useServer(selectedPlotter)
    const lastPens = useSettings((s) => s.lastPens)
    const setLastPens = useSettings((s) => s.setLastPens)
    const pens = useMemo(() => {
        if (!plotter && lastPens.length > 0) return lastPens
        const resolved = resolvePens(plotter)
        return samePens(resolved, lastPens) ? lastPens : resolved
    }, [plotter, lastPens])
    useEffect(() => {
        if (plotter && pens !== lastPens) setLastPens(pens)
    }, [plotter, pens, lastPens, setLastPens])
    return pens
}

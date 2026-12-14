const MAX_DECIMALS = 5

/** Digits after the decimal point of a step, e.g. 2 for 0.05 and 7 for 1e-7 (at most 5). */
export function decimalsOf(step: number): number {
    const [mantissa, exponent] = String(step).split('e')
    const fraction = (mantissa.split('.')[1] ?? '').length
    const decimals = exponent ? Math.max(0, fraction - Number(exponent)) : fraction
    return Math.min(decimals, MAX_DECIMALS)
}

export interface Range {
    min: number
    max: number
    step: number
}

/** Clamps to [min, max] and rounds to the step grid counted from min, without float noise. */
export function snap({ min, max, step }: Range, v: number): number {
    const clamped = Math.min(max, Math.max(min, v))
    if (!(step > 0)) return clamped
    const k = Math.round((clamped - min) / step)
    const out = Number((min + k * step).toFixed(Math.max(decimalsOf(step), decimalsOf(min))))
    return out > max ? Number((min + (k - 1) * step).toFixed(Math.max(decimalsOf(step), decimalsOf(min)))) : out
}

/** 0..1 position of v in [min, max]. */
export function fraction({ min, max }: Pick<Range, 'min' | 'max'>, v: number): number {
    return max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0
}

export function format(v: number, step: number): string {
    // A minus sign, not a hyphen, so negative values line up with positive ones.
    return v.toFixed(decimalsOf(step)).replace('-', '−')
}

/**
 * Follows one pointer from a pointerdown until it is released: `move` gets every pointermove, `end` runs once.
 * The pointer is captured, so a drag keeps working outside the element.
 */
export function trackPointer(
    e: { currentTarget: Element; pointerId: number },
    move: (ev: PointerEvent) => void,
    end?: () => void
) {
    const el = e.currentTarget as HTMLElement
    const id = e.pointerId
    try {
        el.setPointerCapture(id)
    } catch {
        // A synthetic pointer (tests, scripts) cannot be captured; the drag still works over the element.
    }
    let done = false
    const onMove = (ev: PointerEvent) => {
        if (ev.pointerId === id) move(ev)
    }
    const stop = (ev: PointerEvent) => {
        if (done || ev.pointerId !== id) return
        done = true
        el.removeEventListener('pointermove', onMove)
        el.removeEventListener('pointerup', stop)
        el.removeEventListener('pointercancel', stop)
        el.removeEventListener('lostpointercapture', stop)
        end?.()
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', stop)
    el.addEventListener('pointercancel', stop)
    el.addEventListener('lostpointercapture', stop)
}

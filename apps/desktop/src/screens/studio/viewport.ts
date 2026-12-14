import type { Size } from '@xpen/vector/types'

export type ViewBox = [x: number, y: number, w: number, h: number]

const PAD_MM = 10

/**
 * Maps a viewBox (mm) into a box (CSS px) like SVG `preserveAspectRatio="xMidYMid meet"`: a box point is
 * `offset + mm × scale`, so `scale` is CSS px per mm.
 */
export function fitViewBox(
    viewBox: ViewBox,
    boxW: number,
    boxH: number
): { scale: number; offsetX: number; offsetY: number } {
    const [x, y, w, h] = viewBox
    const scale = w > 0 && h > 0 ? Math.max(0, Math.min(boxW / w, boxH / h)) : 0
    return {
        scale,
        offsetX: (boxW - w * scale) / 2 - x * scale,
        offsetY: (boxH - h * scale) / 2 - y * scale,
    }
}

/** The paper ∪ the reachable polygon (flat mm points), padded 10 mm. */
export function studioViewBox(sheet: Size, reachable: number[] | null): ViewBox {
    const xs = [0, sheet.w, ...(reachable ?? []).filter((_, i) => i % 2 === 0)]
    const ys = [0, sheet.h, ...(reachable ?? []).filter((_, i) => i % 2 === 1)]
    const minX = Math.min(...xs)
    const minY = Math.min(...ys)
    return [minX - PAD_MM, minY - PAD_MM, Math.max(...xs) - minX + 2 * PAD_MM, Math.max(...ys) - minY + 2 * PAD_MM]
}

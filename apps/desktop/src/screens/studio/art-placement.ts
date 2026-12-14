import type { Mode } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'

/**
 * Where the artwork goes on a surface drawn at `scale` px/mm with the sheet origin at `offset` px: the clip in
 * device px (color mode clips to `local`, a frame-local mm rect, or else the frame; line art is clipped already) and the
 * canvas transform (both modes draw frame-local mm, so the frame origin is in the transform).
 */
export function artPlacement(
    mode: Mode,
    frame: Rect,
    scale: number,
    offset: { x: number; y: number },
    local: Rect | null = null
): { clip: Rect | null; transform: [number, number, number, number, number, number] } {
    const fx = offset.x + frame.x * scale
    const fy = offset.y + frame.y * scale
    const r = local ?? { x: 0, y: 0, w: frame.w, h: frame.h }
    const clip = mode === 'color' ? { x: fx + r.x * scale, y: fy + r.y * scale, w: r.w * scale, h: r.h * scale } : null
    return { clip, transform: [scale, 0, 0, scale, fx, fy] }
}

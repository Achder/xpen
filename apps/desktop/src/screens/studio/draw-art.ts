import type { Mode, ParamValue } from '@xpen/tools'
import { DEFAULT_PEN, LINE_ART_STROKE_MM, type PenStyle } from '@xpen/vector/line-art-svg'
import type { Rect } from '@xpen/vector/geometry'
import type { PackedGeometry } from '@xpen/vector/packed'
import type { Size, Style, VectorTarget } from '@xpen/vector/types'
import type { AnyTool } from './prepare-runner'

export interface ArtInput {
    mode: Mode
    tool: AnyTool
    /** The params `data` is drawn with (`ToolOutput.dataParams`). */
    params: Record<string, ParamValue>
    /** Sheet mm. */
    frame: Rect
    /** The frame size color mode draws `data` in (`ToolOutput.dataFrame`). */
    dataFrame: Size
    data: unknown
    /** The line art in frame-local mm (`ToolOutput.geometry`). */
    geometry: PackedGeometry
    /** The pens line art draws in, by slot (index 0 = slot 1); a slot past the end draws in the default pen. */
    pens: readonly PenStyle[]
    /** The paper color line art is drawn on. */
    paper: string
}

/**
 * The frame-local mm rect color mode clips to, or null for the whole frame: the tool's `clipRect`, grown by half a
 * stroke so a line on its edge (the border) shows whole.
 */
export function colorClip(input: Pick<ArtInput, 'tool' | 'params' | 'dataFrame'>): Rect | null {
    const rect = input.tool.clipRect?.(input.params, input.dataFrame) ?? null
    if (!rect) return null
    const e = LINE_ART_STROKE_MM / 2
    return { x: rect.x - e, y: rect.y - e, w: rect.w + 2 * e, h: rect.h + 2 * e }
}

/** How one pen draws a line and a dot (radius half its width). */
interface PenPaint {
    line: Style
    dot: Style
    r: number
}

function penPaint(pen: PenStyle): PenPaint {
    return { line: { stroke: pen.color, strokeWidth: pen.widthMm }, dot: { fill: pen.color }, r: pen.widthMm / 2 }
}

/**
 * Draws line art (frame-local mm) in its pens: one path per polyline, a dot as a filled circle half the pen's width
 * across. A pen the set does not have draws in the default pen.
 */
export function drawLines(target: VectorTarget, geometry: PackedGeometry, pens: readonly PenStyle[]): void {
    const { points, ends, pens: lines } = geometry
    // The paints by slot, made once (slot 0 is no pen): the loop only looks them up.
    const fallback = penPaint(DEFAULT_PEN)
    const paints = [fallback, ...pens.map(penPaint)]
    let start = 0
    for (let i = 0; i < ends.length; i++) {
        const end = ends[i]
        const paint = paints[lines[i]] ?? fallback
        if (end - start === 2) target.ellipse(points[start], points[start + 1], paint.r, paint.r, 0, paint.dot)
        else target.path([points.subarray(start, end)], false, paint.line)
        start = end
    }
}

/** True when the lines are in more than one pen (stops at the first line whose pen differs from the first's). */
export function usesSeveralPens(geometry: PackedGeometry): boolean {
    const lines = geometry.pens
    for (let i = 1; i < geometry.ends.length; i++) if (lines[i] !== lines[0]) return true
    return false
}

/**
 * Draws the artwork in frame-local mm (the caller maps them onto the frame, see `artPlacement`): the tool's color
 * drawing, or the line art on the paper (the frame filled with `paper`, the pens multiplied over it, like ink, when
 * there are several; one pen draws normally, which is much faster; see `drawLines`). Sets no transform itself.
 */
export function drawArt(target: VectorTarget, input: ArtInput): void {
    const { mode, tool, params, dataFrame, data, geometry } = input
    if (mode === 'color') {
        // A tool with prepare has nothing to paint until its first result arrives.
        if (!tool.color || (tool.prepare && data === undefined)) return
        tool.color(target, params, { frame: { w: dataFrame.w, h: dataFrame.h } }, data)
        return
    }
    target.rect(0, 0, input.frame.w, input.frame.h, { fill: input.paper })
    if (usesSeveralPens(geometry)) target.composite?.('multiply')
    drawLines(target, geometry, input.pens)
}

// The line-art step shared by the tool worker and the main thread. No DOM and no React: it runs in a worker.
import { clipToRect } from '@xpen/plot'
import type { ParamSpec, ParamValue } from '@xpen/tools'
import { packGeometry, type PackedGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import type { AnyTool } from './prepare-runner'

/** The tool's line art for `data`, clipped to the frame (or the tool's `clipRect`) unless the tool opts out, packed; frame-local mm. */
export function lineArtGeometry(
    tool: AnyTool,
    params: Record<string, ParamValue>,
    frame: Size,
    data: unknown
): PackedGeometry {
    const size = { w: frame.w, h: frame.h }
    const local = tool.lineArt(params, { frame: size }, data)
    const rect = tool.clipRect?.(params, size) ?? { x: 0, y: 0, ...size }
    const clipped = tool.clipToFrame === false ? local : clipToRect(local, rect).geometry
    return packGeometry(clipped)
}

/** What line art reads: the tool, its data, the params (those with `only: 'color'` do not count) and frame size. */
export interface LineArtInputs {
    tool: AnyTool
    data: unknown
    params: Record<string, ParamValue>
    w: number
    h: number
}

export function sameLineArt(a: LineArtInputs | null, b: LineArtInputs | null): boolean {
    if (!a || !b || a.tool !== b.tool || a.data !== b.data || a.w !== b.w || a.h !== b.h) return false
    for (const [k, spec] of Object.entries<ParamSpec>(a.tool.params)) {
        // Object.is: a NaN param equals itself, so the kept inputs stay kept.
        if (spec.only !== 'color' && !Object.is(a.params[k], b.params[k])) return false
    }
    return true
}

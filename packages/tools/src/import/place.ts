import { geometryBounds, mapPoints, type Geometry } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import type { ImportFile } from '../define'
import { ImportError, type ImportedDrawing } from './drawing'
import { parseHpgl } from './hpgl'
import { parseSvg } from './svg'

export type Fit = 'fit' | 'actual' | 'scale'
export type Align =
    'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'

export interface Placement {
    fit: Fit
    scalePct: number
    rotation: 0 | 90 | 180 | 270
    align: Align
}

// Offset of an item of `size` inside `frame` for one axis: start, middle or end.
function offset(side: 'start' | 'middle' | 'end', frame: number, size: number): number {
    if (side === 'start') return 0
    if (side === 'middle') return (frame - size) / 2
    return frame - size
}

function axisOf(align: Align): { h: 'start' | 'middle' | 'end'; v: 'start' | 'middle' | 'end' } {
    const h =
        align.endsWith('left') || align === 'left'
            ? 'start'
            : align.endsWith('right') || align === 'right'
              ? 'end'
              : 'middle'
    const v = align.startsWith('top') ? 'start' : align.startsWith('bottom') ? 'end' : 'middle'
    return { h, v }
}

// Rotates (clockwise on screen, y down), scales and aligns drawing geometry inside the frame. Frame-local mm.
export function placeDrawing(geometry: Geometry, placement: Placement, frame: Size): Geometry {
    if (geometry.length === 0) return []

    const rad = (placement.rotation * Math.PI) / 180
    const cos = Math.round(Math.cos(rad))
    const sin = Math.round(Math.sin(rad))
    const rotated = mapPoints(geometry, (x, y) => [x * cos - y * sin, x * sin + y * cos])
    const b = geometryBounds(rotated)
    if (!b) return []

    let scale = 1
    if (placement.fit === 'scale') scale = placement.scalePct / 100
    else if (placement.fit === 'fit') {
        const fits = [b.w > 0 ? frame.w / b.w : Infinity, b.h > 0 ? frame.h / b.h : Infinity]
        const s = Math.min(...fits)
        if (Number.isFinite(s)) scale = s
    }

    const { h, v } = axisOf(placement.align)
    const dx = offset(h, frame.w, b.w * scale) - b.x * scale
    const dy = offset(v, frame.h, b.h * scale) - b.y * scale
    return mapPoints(rotated, (x, y) => [x * scale + dx, y * scale + dy])
}

// Parses a file by its extension (case-insensitive).
export function readDrawing(file: ImportFile, includeFills = false): ImportedDrawing {
    const dot = file.name.lastIndexOf('.')
    const ext = dot > 0 || (dot === 0 && file.name.length > 1) ? file.name.slice(dot).toLowerCase() : ''
    if (ext === '.svg') return parseSvg(file.text, includeFills)
    if (ext === '.hpgl' || ext === '.plt' || ext === '.hpg') return parseHpgl(file.text)
    if (!ext || ext === '.') throw new ImportError('Unsupported file type (use SVG or HPGL).')
    throw new ImportError(`Unsupported file type: ${ext} (use SVG or HPGL).`)
}

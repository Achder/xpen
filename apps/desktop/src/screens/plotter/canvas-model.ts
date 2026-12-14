import type { Limits } from '@xpen/api-client'
import {
    apply as applyMatrix,
    invert as invertMatrix,
    reachablePolygon,
    reachableRect,
    sheetToDevice,
} from '@xpen/plot'
import type { Matrix } from '@xpen/plot'

export interface CanvasInput {
    sheet: { w: number; h: number }
    marginMm: number
    limits: Limits | null
    unitsPerMm: number
    calibration: Matrix | null
    position: { x: number; y: number } | null
    /** Device units. */
    targets?: [number, number][]
}

export interface CanvasModel {
    frame: 'sheet' | 'device' | 'none'
    /** mm: bounds of paper ∪ hardClip (sheet frame) or the limits rect (device frame), padded 10 mm. */
    viewBox: [number, number, number, number]
    /** Sheet frame only. */
    paper: { x: number; y: number; w: number; h: number } | null
    /** Polygon, flat mm points: reachablePolygon (sheet) or the limits rect (device). */
    hardClip: number[] | null
    safe: { x: number; y: number; w: number; h: number } | null
    /** mm in the active frame. */
    pen: [number, number] | null
    /** mm in the active frame. */
    targets: [number, number][]
}

const PAD_MM = 10

function padded(minX: number, minY: number, maxX: number, maxY: number): [number, number, number, number] {
    return [minX - PAD_MM, minY - PAD_MM, maxX - minX + 2 * PAD_MM, maxY - minY + 2 * PAD_MM]
}

/**
 * Sheet frame when calibration && limits; device frame when limits only
 * (mm = (x − xmin)/u, (ymax − y)/u, so +Y is up); none when there are no limits.
 */
export function canvasModel(input: CanvasInput): CanvasModel {
    const { sheet, marginMm, limits, unitsPerMm: u, calibration, position, targets = [] } = input
    if (!limits) {
        return {
            frame: 'none',
            viewBox: [0, 0, 100, 100],
            paper: null,
            hardClip: null,
            safe: null,
            pen: null,
            targets: [],
        }
    }

    if (calibration) {
        const inv = invertMatrix(sheetToDevice(calibration, sheet.h))
        const toMm = (x: number, y: number) => applyMatrix(inv, x, y)
        const hardClip = reachablePolygon(limits, calibration, sheet)
        const xs = [0, sheet.w, ...hardClip.filter((_, i) => i % 2 === 0)]
        const ys = [0, sheet.h, ...hardClip.filter((_, i) => i % 2 === 1)]
        return {
            frame: 'sheet',
            viewBox: padded(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)),
            paper: { x: 0, y: 0, w: sheet.w, h: sheet.h },
            hardClip,
            safe: reachableRect(limits, calibration, sheet, marginMm),
            pen: position ? toMm(position.x, position.y) : null,
            targets: targets.map(([x, y]) => toMm(x, y)),
        }
    }

    const w = (limits.xmax - limits.xmin) / u
    const h = (limits.ymax - limits.ymin) / u
    const toMm = (x: number, y: number): [number, number] => [(x - limits.xmin) / u, (limits.ymax - y) / u]
    return {
        frame: 'device',
        viewBox: padded(0, 0, w, h),
        paper: null,
        hardClip: [0, 0, w, 0, w, h, 0, h],
        safe: null,
        pen: position ? toMm(position.x, position.y) : null,
        targets: targets.map(([x, y]) => toMm(x, y)),
    }
}

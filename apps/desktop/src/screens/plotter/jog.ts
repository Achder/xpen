import { type Matrix, sheetToDevice } from '@xpen/plot'

export type JogDir = 'left' | 'right' | 'up' | 'down'

/** Screen direction as a unit vector: x right, y down. */
const SCREEN: Record<JogDir, [number, number]> = {
    left: [-1, 0],
    right: [1, 0],
    up: [0, -1],
    down: [0, 1],
}

/**
 * Device delta for a step. Device frame (`frame` null): right=+X, up=+Y.
 * Sheet frame: the screen direction in sheet mm (right=+x, up=−y) through the linear part of
 * sheetToDevice(calibration, sheetH) (which already carries units/mm), rounded to whole device units.
 */
export function jogDelta(
    dir: JogDir,
    stepMm: number,
    unitsPerMm: number,
    frame: { calibration: Matrix; sheetH: number } | null
): { dx: number; dy: number } {
    const [sx, sy] = SCREEN[dir]
    let dx: number
    let dy: number
    if (frame) {
        const [a, b, c, d] = sheetToDevice(frame.calibration, frame.sheetH)
        dx = (a * sx + c * sy) * stepMm
        dy = (b * sx + d * sy) * stepMm
    } else {
        dx = sx * stepMm * unitsPerMm
        dy = -sy * stepMm * unitsPerMm
    }
    // `+ 0` turns -0 into 0.
    return { dx: Math.round(dx) + 0, dy: Math.round(dy) + 0 }
}

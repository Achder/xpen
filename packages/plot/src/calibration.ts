import type { JobStats, Limits, PlotterProfile } from '@xpen/api-client/types'
import type { Geometry, Rect } from '@xpen/vector/geometry'
import { getEncoder } from './encoders'
import { validateLimits } from './limits'
import { deviceStats, PlotRequestError } from './pipeline'

export type DevicePoint = [number, number]

const DEFAULT_INSET_MM = 25
const ARM_MM = 5
const SQUARE_SIDE_MM = 1.5
const SQUARE_OFFSET_MM = 4
const SQUARE_PITCH_MM = 3
const MIN_RULER_MM = 10
const MAX_RULER_MM = 100

/** Three device points `insetMm` inside the hard-clip rect: top-left, top-right, bottom-left corners. */
export function calibrationTargets(
    limits: Limits,
    unitsPerMm: number,
    insetMm = DEFAULT_INSET_MM
): [DevicePoint, DevicePoint, DevicePoint] {
    const i = Math.round(insetMm * unitsPerMm)
    return [
        [limits.xmin + i, limits.ymin + i],
        [limits.xmax - i, limits.ymin + i],
        [limits.xmin + i, limits.ymax - i],
    ]
}

/** Device-unit geometry, pen 1: per target k (1-based) two crosshair lines, then k squares (R3). */
export function crosshairGeometry(targets: DevicePoint[], unitsPerMm: number): Geometry {
    const u = unitsPerMm
    const g: Geometry = []
    targets.forEach(([x, y], index) => {
        g.push({ pen: 1, points: [x - ARM_MM * u, y, x + ARM_MM * u, y] })
        g.push({ pen: 1, points: [x, y - ARM_MM * u, x, y + ARM_MM * u] })
        const h = (SQUARE_SIDE_MM / 2) * u
        for (let i = 0; i <= index; i++) {
            const d = (SQUARE_OFFSET_MM + SQUARE_PITCH_MM * i) * u
            const cx = x + d
            const cy = y + d
            g.push({
                pen: 1,
                points: [cx - h, cy - h, cx + h, cy - h, cx + h, cy + h, cx - h, cy + h, cx - h, cy - h],
            })
        }
    })
    return g
}

export interface CalibrationPlot {
    targets: [DevicePoint, DevicePoint, DevicePoint]
    language: string
    payload: string
    stats: JobStats
}

export function calibrationPlot(profile: PlotterProfile, limits: Limits, insetMm = DEFAULT_INSET_MM): CalibrationPlot {
    validateLimits(limits)
    const u = profile.unitsPerMm
    const minSpan = (2 * insetMm + 10) * u
    if (limits.xmax - limits.xmin < minSpan || limits.ymax - limits.ymin < minSpan) {
        throw new PlotRequestError(
            `limits are too small for calibration targets inset ${insetMm} mm; each side must span at least ${2 * insetMm + 10} mm`
        )
    }
    const targets = calibrationTargets(limits, u, insetMm)
    const geometry = crosshairGeometry(targets, u)
    const payload = getEncoder(profile.language).encode(geometry, { capabilities: profile.capabilities })
    return {
        targets,
        language: profile.language,
        payload,
        stats: deviceStats(geometry, profile, limits),
    }
}

export interface VerificationSheet {
    geometry: Geometry
    rulerMm: { h: number; v: number }
}

function rulerLength(available: number): number {
    return Math.min(MAX_RULER_MM, Math.floor(available / 10) * 10)
}

/** Sheet-mm verification drawing inside `area`: outline, a horizontal and a vertical ruler with ticks. */
export function verificationGeometry(area: Rect): VerificationSheet {
    const L = rulerLength(area.w - 20)
    const Lv = rulerLength(area.h - 40)
    if (!(L >= MIN_RULER_MM && Lv >= MIN_RULER_MM)) throw new RangeError('verification area too small')
    const tick = (mm: number) => (mm % 50 === 0 ? 5 : 3)
    const { x, y, w, h } = area
    const g: Geometry = [{ pen: 1, points: [x, y, x + w, y, x + w, y + h, x, y + h, x, y] }]

    const x0 = x + 10
    const yh = y + 20
    g.push({ pen: 1, points: [x0, yh, x0 + L, yh] })
    for (let mm = 0; mm <= L; mm += 10) g.push({ pen: 1, points: [x0 + mm, yh, x0 + mm, yh + tick(mm)] })

    const xv = x + 20
    const y0 = y + 30
    g.push({ pen: 1, points: [xv, y0, xv, y0 + Lv] })
    for (let mm = 0; mm <= Lv; mm += 10) g.push({ pen: 1, points: [xv, y0 + mm, xv + tick(mm), y0 + mm] })

    return { geometry: g, rulerMm: { h: L, v: Lv } }
}

import type { JobStats, Limits, PlotterProfile } from '@xpen/api-client/types'
import { mapPoints, type Geometry } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import { apply, invert, type Matrix } from './affine'
import { clipToRect } from './clip'
import { getEncoder, InvalidGeometryError } from './encoders'
import { sheetToDevice } from './frames'
import { validateLimits } from './limits'
import { optimize, type OptimizeOptions } from './optimize'
import { simplified } from './points'
import { computeStats } from './stats'

export interface PlotRequest {
    /** Sheet mm. */
    geometry: Geometry
    /** Sheet size in mm. */
    sheet: Size
    marginMm: number
    profile: PlotterProfile
    /** Registration mm -> device units. */
    calibration: Matrix
    /** Device hard-clip. */
    limits: Limits
    /** In the profile's speed unit; clamped to profile.speed.min..max. Absent means profile.speed.default. */
    speed?: number
    /** `false` keeps the input order. `start` is always overridden with the hard-clip corner (limits.xmin, limits.ymin) in sheet mm. */
    optimize?: OptimizeOptions | false
}

export interface PlotResult {
    language: string
    payload: string
    /** In mm, from the final device geometry divided by unitsPerMm. */
    stats: JobStats
    clipped: { sheetMm: number; deviceMm: number }
    /** Device units, after the device clip and before rounding. */
    device: Geometry
}

export class NothingToPlotError extends Error {
    name = 'NothingToPlotError'
}

/** A request parameter (margin, sheet, speed or calibration) is unusable. */
export class PlotRequestError extends RangeError {
    name = 'PlotRequestError'
}

// Without measured profile timing: constant speed and a nominal lift.
const PEN_LIFT_SECONDS = 0.1
/**
 * Device units a dropped vertex may be off the plotted line (the encoder rounds to whole units anyway). The plotter
 * stops at every vertex (see `moveSeconds`), and generators and curve flattening emit one every 0.1-0.5 mm, often on
 * nearly straight runs: such moves never reach the set speed. Fewer vertices mean fewer stops.
 */
const SIMPLIFY_UNITS = 1
const DEFAULT_SPEED_MM_PER_S = 100

function toMmPerS(value: number, unit: string): number {
    return unit === 'cm/s' ? value * 10 : value
}

function validate(req: PlotRequest): void {
    const { sheet, marginMm, profile } = req
    if (!(Number.isFinite(sheet.w) && sheet.w > 0 && Number.isFinite(sheet.h) && sheet.h > 0)) {
        throw new PlotRequestError(`sheet size must be finite and positive, got ${sheet.w} x ${sheet.h}`)
    }
    if (!(Number.isFinite(marginMm) && marginMm >= 0)) {
        throw new PlotRequestError(`marginMm must be finite and >= 0, got ${marginMm}`)
    }
    if (2 * marginMm >= Math.min(sheet.w, sheet.h)) {
        throw new PlotRequestError(`marginMm ${marginMm} leaves no printable area on a ${sheet.w} x ${sheet.h} sheet`)
    }
    validateLimits(req.limits)
    const m = req.calibration
    if (!m.every(Number.isFinite)) throw new PlotRequestError(`calibration must be finite, got [${m.join(', ')}]`)
    invert(m) // Throws CalibrationError('singular matrix') when |det| < 1e-12.
    if (req.speed !== undefined && !Number.isFinite(req.speed)) {
        throw new PlotRequestError(`speed must be finite, got ${req.speed}`)
    }
    req.geometry.forEach(({ pen, points }, index) => {
        if (!(Number.isInteger(pen) && pen >= 1 && pen <= profile.pens)) {
            throw new InvalidGeometryError(
                `polyline ${index} has pen ${pen}; expected an integer in 1..${profile.pens}`
            )
        }
        if (points.length < 2 || points.length % 2 !== 0) {
            throw new InvalidGeometryError(
                `polyline ${index} has ${points.length} coordinates; expected an even count >= 2`
            )
        }
        for (const v of points) {
            if (!Number.isFinite(v)) throw new InvalidGeometryError(`polyline ${index} has a non-finite coordinate`)
        }
    })
}

/** Stats in mm for device-unit geometry; `speed` is in the profile's unit, absent means the plotter's max. */
export function deviceStats(device: Geometry, profile: PlotterProfile, limits: Limits, speed?: number): JobStats {
    const spec = profile.speed
    const speedMmPerS = spec ? toMmPerS(speed ?? spec.max, spec.unit) : DEFAULT_SPEED_MM_PER_S
    const k = 1 / profile.unitsPerMm
    const timing = profile.timing
    return computeStats(
        mapPoints(device, (x, y) => [x * k, y * k]),
        {
            speedMmPerS,
            // HP-GL VS sets the pen-down speed only; pen-up moves run at the plotter's max.
            penUpSpeedMmPerS: spec ? toMmPerS(spec.max, spec.unit) : speedMmPerS,
            accelerationMmPerS2: timing?.accelerationMmPerS2,
            penLiftSeconds: timing?.penLiftSeconds ?? PEN_LIFT_SECONDS,
            penSelectSeconds: profile.capabilities.penSelect ? timing?.penSelectSeconds : undefined,
            start: [limits.xmin * k, limits.ymin * k],
        }
    )
}

export function preparePlot(req: PlotRequest): PlotResult {
    validate(req)
    const { profile, limits, sheet, marginMm } = req
    const toDevice = sheetToDevice(req.calibration, sheet.h)

    const sheetClip = clipToRect(req.geometry, {
        x: marginMm,
        y: marginMm,
        w: sheet.w - 2 * marginMm,
        h: sheet.h - 2 * marginMm,
    })

    let ordered = sheetClip.geometry
    if (req.optimize !== false) {
        const start = apply(invert(toDevice), limits.xmin, limits.ymin)
        ordered = optimize(ordered, { ...req.optimize, start: [start[0], start[1]] })
    }

    const mapped = mapPoints(ordered, (x, y) => apply(toDevice, x, y))
    const deviceClip = clipToRect(mapped, {
        x: limits.xmin,
        y: limits.ymin,
        w: limits.xmax - limits.xmin,
        h: limits.ymax - limits.ymin,
    })
    const device = deviceClip.geometry.map((p) => ({ ...p, points: simplified(p.points, SIMPLIFY_UNITS) }))
    if (device.length === 0) throw new NothingToPlotError('nothing left to plot inside the sheet and device limits')

    const spec = profile.speed
    // Absent: the profile's default, so the pen-down speed does not depend on the design (sparse paths would
    // otherwise run at the plotter's max, while dense ones are slowed by the serial link).
    const wanted = req.speed ?? spec?.default ?? undefined
    const given = wanted !== undefined && spec ? Math.min(spec.max, Math.max(spec.min, wanted)) : undefined
    const payload = getEncoder(profile.language).encode(device, { capabilities: profile.capabilities, speed: given })

    // Without a speed command the plotter runs at its own (max) speed, so a given speed does not apply.
    const stats = deviceStats(device, profile, limits, profile.capabilities.speed ? given : undefined)

    return {
        language: profile.language,
        payload,
        stats,
        clipped: { sheetMm: sheetClip.clippedLength, deviceMm: deviceClip.clippedLength / profile.unitsPerMm },
        device,
    }
}

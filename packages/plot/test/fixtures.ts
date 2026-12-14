import type { Limits, PlotterProfile } from '@xpen/api-client/types'
import type { Matrix } from '../src/affine'

/** Reference A4 calibration (registration mm -> device units), from diagnosis.txt. */
export const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]
export const A4_LIMITS: Limits = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
/** Sheet size in mm. */
export const A4_SHEET = { w: 210, h: 297 }

/** Full-sheet identity-ish calibration: device area covers the whole A4 sheet. */
export const FULL_SHEET_MATRIX: Matrix = [40, 0, 0, 40, 0, 0]
export const FULL_SHEET_LIMITS: Limits = { xmin: 0, ymin: 0, xmax: 8400, ymax: 11880 }
export const FULL_SHEET = { matrix: FULL_SHEET_MATRIX, limits: FULL_SHEET_LIMITS }

/** Sekonic-like profile. */
export const SEKONIC_PROFILE: PlotterProfile = {
    id: 'sekonic-spl450',
    name: 'Sekonic SPL-450',
    driver: 'serial',
    language: 'hpgl',
    unitsPerMm: 40,
    bufferSize: null,
    pens: 1,
    limits: { source: 'static', rect: A4_LIMITS },
    serial: null,
    speed: { command: 'VS', min: 1, max: 40, unit: 'cm/s', default: null },
    capabilities: { penSelect: true, speed: true, force: false, dots: true, queryPosition: false },
    paperModes: [],
}

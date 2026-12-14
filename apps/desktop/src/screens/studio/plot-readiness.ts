import type { Calibration, PlotterInstance, PlotterProfile, PlotterStatus } from '@xpen/api-client'
import { SHEET_NAMES, sheetMismatch, type Sheet } from '../../state/settings'
import type { ConnectionState } from '../../state/server'

export interface PlotReadinessInput {
    connection: ConnectionState
    plotter: PlotterInstance | null
    profile: PlotterProfile | null
    status: PlotterStatus | undefined
    calibration: Calibration | null
    sheet: Sheet
    /** True while the preview is recomputing: the geometry may be the previous one. */
    computing: boolean
    /** The tool's error, if any: the geometry may be the previous one. */
    error: string | null
    geometryCount: number
    /** How many different pens the plot uses. */
    penCount: number
}

export type PlotReadiness = { ok: true } | { ok: false; reason: string }

/** Whether the artwork can be plotted now; the first failing check explains why not. */
export function plotReadiness(input: PlotReadinessInput): PlotReadiness {
    const { connection, plotter, profile, status, calibration, sheet } = input
    const no = (reason: string): PlotReadiness => ({ ok: false, reason })
    if (connection !== 'online') return no('Server offline')
    if (!plotter || !profile) return no('Add a plotter on the Plotter screen')
    if (!status?.limits || !status.paperMode) return no('Probe the plotter on the Plotter screen')
    if (!calibration) {
        const mode = profile.paperModes.find((m) => m.id === status.paperMode)?.name ?? status.paperMode
        return no(`Calibrate the plotter for ${mode}`)
    }
    const mismatch = sheetMismatch(status.paperMode, sheet)
    if (mismatch) {
        return no(
            `The sheet setting (${SHEET_NAMES[sheet.preset]}) is larger than the loaded ${SHEET_NAMES[mismatch.expected]} paper`
        )
    }
    if (input.computing) return no('Wait for the preview to finish')
    if (input.error) return no('Fix the error above first')
    if (input.geometryCount === 0) return no('Nothing to plot')
    if (!profile.capabilities.penSelect && input.penCount > 1) return no('This plotter cannot change pens: use one pen')
    return { ok: true }
}

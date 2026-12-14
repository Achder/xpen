import { Button, Panel } from '@xpen/ui'
import { activeJob, calibrationFor, profileFor, selectedPlotter, useServer } from '../../../state/server'

/** Calibration state for the loaded paper mode, and the entry point to the wizard. */
export function CalibrationPanel({ onCalibrate }: { onCalibrate(): void }) {
    const plotter = useServer(selectedPlotter)
    const profile = useServer((s) => profileFor(s, plotter))
    const online = useServer((s) => s.connection === 'online')
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const busy = useServer((s) => (plotter ? activeJob(s, plotter.id) !== null : false))

    if (!plotter) return <Panel title="Calibration">Add a plotter to get started.</Panel>

    const paperMode = status?.paperMode ?? null
    // Limits without a paper mode means a probe ran and matched none of the profile's modes.
    const unknownMode = paperMode === null && !!status?.limits
    const modeName = paperMode ? (profile?.paperModes.find((m) => m.id === paperMode)?.name ?? paperMode) : null
    const calibration = calibrationFor(plotter, paperMode)

    let text: string
    if (unknownMode) {
        text = 'Unknown paper mode — check the paper size switch and probe again. Calibration needs a known paper size.'
    } else if (!modeName) {
        text = 'Probe the plotter to see which paper is loaded.'
    } else if (calibration) {
        text = `Calibrated for ${modeName} on ${calibration.createdAt.slice(0, 10)}`
    } else {
        text = `Not calibrated for ${modeName}`
    }

    return (
        <Panel title="Calibration">
            <div className="flex flex-col gap-3">
                <p className={unknownMode ? 'text-xs text-warn' : 'text-xs text-muted'}>{text}</p>
                <Button disabled={!online || busy || unknownMode} onClick={onCalibrate}>
                    Calibrate
                </Button>
            </div>
        </Panel>
    )
}

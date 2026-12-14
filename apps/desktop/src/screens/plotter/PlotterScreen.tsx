import { useCallback, useState } from 'react'
import { useServer } from '../../state/server'
import { CalibrationPanel } from './calibration/CalibrationPanel'
import { CalibrationWizard, type WizardPreview } from './calibration/CalibrationWizard'
import { ConnectionPanel } from './ConnectionPanel'
import { JogPanel } from './JogPanel'
import { PlotterCanvas } from './PlotterCanvas'
import { ServerPanel } from './ServerPanel'
import { SettingsPanel } from './SettingsPanel'

/** The paper preview on the left, the control panels (or the calibration wizard) on the right. */
export function PlotterScreen() {
    const selectedId = useServer((s) => s.selectedId)
    // The wizard belongs to the plotter it was opened for; switching plotters closes it.
    const [wizardFor, setWizardFor] = useState<string | null>(null)
    const [preview, setPreview] = useState<WizardPreview>({})
    if (wizardFor !== null && wizardFor !== selectedId) setWizardFor(null)
    const wizardOpen = wizardFor !== null && wizardFor === selectedId

    const closeWizard = useCallback(() => {
        setWizardFor(null)
        setPreview({})
    }, [])

    return (
        <div className="grid h-full grid-cols-[1fr_22rem]">
            <section aria-label="Preview" className="min-h-0 min-w-0 p-4">
                {wizardOpen ? (
                    <PlotterCanvas targets={preview.targets} calibration={preview.calibration} />
                ) : (
                    <PlotterCanvas />
                )}
            </section>
            <aside
                aria-label="Controls"
                className="flex min-h-0 flex-col gap-3 overflow-y-auto border-l border-line p-3"
            >
                {wizardOpen ? (
                    <CalibrationWizard key={wizardFor} onClose={closeWizard} onPreview={setPreview} />
                ) : (
                    <>
                        <ServerPanel />
                        <ConnectionPanel />
                        <JogPanel />
                        <CalibrationPanel onCalibrate={() => setWizardFor(selectedId)} />
                        <SettingsPanel />
                    </>
                )}
            </aside>
        </div>
    )
}

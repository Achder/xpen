import { useEffect, useState } from 'react'
import type { SerialPortInfo } from '@xpen/api-client'
import { Button, ErrorNote, Panel, Readout, Select } from '@xpen/ui'
import { errorMessage } from '../../lib/errors'
import { selectedPlotter, useServer } from '../../state/server'
import { connectionFor, portOptions, SIMULATED } from './plotter-form'

export function ConnectionPanel() {
    const plotter = useServer(selectedPlotter)
    const client = useServer((s) => s.client)
    const online = useServer((s) => s.connection === 'online')
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const control = useServer((s) => s.control)
    const savePlotter = useServer((s) => s.savePlotter)
    const [ports, setPorts] = useState<SerialPortInfo[]>([])
    const [error, setError] = useState<string | null>(null)
    const [probing, setProbing] = useState(false)

    useEffect(() => {
        if (!client) return
        let live = true
        client
            .ports()
            .then((p) => live && setPorts(p))
            .catch((e: unknown) => live && setError(errorMessage(e)))
        return () => {
            live = false
        }
    }, [client])

    if (!plotter) return <Panel title="Connection">Add a plotter to get started.</Panel>

    const value = plotter.connection.kind === 'serial' ? plotter.connection.port : SIMULATED
    const baud = plotter.connection.kind === 'serial' ? plotter.connection.baud : null

    async function run(fn: () => Promise<unknown>) {
        setError(null)
        try {
            await fn()
        } catch (e) {
            setError(errorMessage(e))
        }
    }

    const limits = status?.limits
    return (
        <Panel title="Connection">
            <div className="flex flex-col gap-3">
                <Select
                    label="Port"
                    value={value}
                    options={portOptions(ports, plotter.connection)}
                    disabled={!online}
                    onChange={(v) => void run(() => savePlotter({ ...plotter, connection: connectionFor(v, baud) }))}
                />
                <Button
                    disabled={!online}
                    loading={probing}
                    onClick={() => {
                        setProbing(true)
                        void run(() => control(plotter.id, { type: 'probe' })).finally(() => setProbing(false))
                    }}
                >
                    Probe
                </Button>
                {status?.identity && <Readout label="Identity" value={status.identity} />}
                {limits && (
                    <Readout label="Limits" value={`${limits.xmin},${limits.ymin} – ${limits.xmax},${limits.ymax}`} />
                )}
                {status?.paperMode ? (
                    <Readout label="Paper mode" value={status.paperMode} />
                ) : (
                    limits && (
                        <p className="text-xs text-muted">Unknown paper mode (limits don&apos;t match the profile)</p>
                    )
                )}
                {error && <ErrorNote>{error}</ErrorNote>}
            </div>
        </Panel>
    )
}

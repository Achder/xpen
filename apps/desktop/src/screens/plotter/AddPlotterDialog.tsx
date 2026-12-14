import { useEffect, useState } from 'react'
import type { SerialPortInfo } from '@xpen/api-client'
import { Button, ErrorNote, Select, TextField } from '@xpen/ui'
import { errorMessage } from '../../lib/errors'
import { useServer } from '../../state/server'
import { connectionFor, portOptions, SIMULATED, slugId } from './plotter-form'

/** Modal for creating a plotter instance. Mounted by `PlotterSelect`. */
export function AddPlotterDialog({ open, onClose }: { open: boolean; onClose(): void }) {
    return open ? <AddForm onClose={onClose} /> : null
}

function AddForm({ onClose }: { onClose(): void }) {
    const client = useServer((s) => s.client)
    const profiles = useServer((s) => s.profiles)
    const plotters = useServer((s) => s.plotters)
    const createPlotter = useServer((s) => s.createPlotter)
    const select = useServer((s) => s.select)
    const [name, setName] = useState('')
    const [profile, setProfile] = useState(profiles[0]?.id ?? '')
    const [port, setPort] = useState(SIMULATED)
    const [ports, setPorts] = useState<SerialPortInfo[]>([])
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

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

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    const nameError = name.trim() === '' ? 'Enter a name' : undefined

    async function submit() {
        if (nameError || !profile) return
        setError(null)
        setBusy(true)
        try {
            const created = await createPlotter({
                id: slugId(
                    name,
                    plotters.map((p) => p.id)
                ),
                name: name.trim(),
                profile,
                connection: connectionFor(port, null),
                defaultSpeed: null,
                pens: [],
                calibrations: [],
            })
            select(created.id)
            onClose()
        } catch (e) {
            setError(errorMessage(e))
            setBusy(false)
        }
    }

    return (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-bg/80">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-plotter-title"
                className="flex w-[min(24rem,90vw)] flex-col gap-3 rounded-md border border-line bg-surface p-5 shadow-2xl"
            >
                <h2 id="add-plotter-title" className="text-base font-semibold text-text">
                    Add plotter
                </h2>
                <TextField label="Name" value={name} onChange={setName} />
                <Select
                    label="Profile"
                    value={profile}
                    options={profiles.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={setProfile}
                />
                <Select
                    label="Connection"
                    value={port}
                    options={portOptions(ports, { kind: 'simulated' })}
                    onChange={setPort}
                />
                {error && <ErrorNote>{error}</ErrorNote>}
                <div className="mt-2 flex justify-end gap-2">
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        variant="primary"
                        loading={busy}
                        disabled={!!nameError || !profile}
                        onClick={() => void submit()}
                    >
                        Add plotter
                    </Button>
                </div>
            </div>
        </div>
    )
}

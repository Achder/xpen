import { useState } from 'react'
import { Select } from '@xpen/ui'
import { useServer } from '../state/server'
import { AddPlotterDialog } from '../screens/plotter/AddPlotterDialog'

const ADD = '__add__'

/** Picks the active plotter instance; the last entry opens the add dialog. */
export function PlotterSelect() {
    const plotters = useServer((s) => s.plotters)
    const selectedId = useServer((s) => s.selectedId)
    const select = useServer((s) => s.select)
    const [adding, setAdding] = useState(false)
    const options = [...plotters.map((p) => ({ value: p.id, label: p.name })), { value: ADD, label: 'Add plotter…' }]
    return (
        <>
            <Select
                label="Plotter"
                variant="inline"
                value={selectedId ?? ''}
                options={options}
                onChange={(v) => (v === ADD ? setAdding(true) : select(v))}
            />
            <AddPlotterDialog open={adding} onClose={() => setAdding(false)} />
        </>
    )
}

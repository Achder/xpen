import { useState } from 'react'
import { Button, ColorField, ConfirmDialog, ErrorNote, NumberField, Panel, Select, TextField } from '@xpen/ui'
import { errorMessage } from '../../lib/errors'
import { parseMm } from '../../lib/numbers'
import { profileFor, selectedPlotter, useServer } from '../../state/server'
import { SHEET_NAMES, SHEET_PRESETS, useSettings, type SheetPreset } from '../../state/settings'
import { resolvePens } from '../../state/pens'
import { validateSpeed, withPens } from './plotter-form'

const SHEET_OPTIONS = (Object.keys(SHEET_NAMES) as SheetPreset[]).map((value) => ({ value, label: SHEET_NAMES[value] }))

function positive(text: string): { value: number | null; error?: string } {
    const n = parseMm(text)
    return n !== null && n > 0 ? { value: n } : { value: null, error: 'Enter a number above 0' }
}

/** Remounts per plotter (keyed by id) so the drafts always start from the saved instance. */
export function SettingsPanel() {
    const plotter = useServer(selectedPlotter)
    return plotter ? <SettingsForm key={plotter.id} /> : <Panel title="Settings">No plotter selected.</Panel>
}

function SettingsForm() {
    const plotter = useServer(selectedPlotter)!
    const profile = useServer((s) => profileFor(s, plotter))
    const online = useServer((s) => s.connection === 'online')
    const savePlotter = useServer((s) => s.savePlotter)
    const deletePlotter = useServer((s) => s.deletePlotter)
    const { sheet, marginMm, paperColor, setSheetPreset, setCustomSheet, setMargin, setPaperColor } = useSettings()

    const [name, setName] = useState(plotter.name)
    const [speed, setSpeed] = useState(plotter.defaultSpeed === null ? '' : String(plotter.defaultSpeed))
    const [pens, setPens] = useState(() =>
        resolvePens(plotter).map((p) => ({ color: p.color, width: String(p.widthMm) }))
    )
    const [sheetW, setSheetW] = useState(String(sheet.w))
    const [sheetH, setSheetH] = useState(String(sheet.h))
    const [margin, setMarginText] = useState(String(marginMm))
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const [confirmDelete, setConfirmDelete] = useState(false)

    const speedSpec = profile?.capabilities.speed && profile.speed ? profile.speed : null
    const speedCheck = speedSpec ? validateSpeed(speed, speedSpec) : { value: null }
    const widthChecks = pens.map((p) => positive(p.width))
    const nameError = name.trim() === '' ? 'Enter a name' : undefined
    const blocked = !!(nameError || speedCheck.error || widthChecks.some((c) => c.error))

    function onSheetDims(w: string, h: string) {
        const pw = parseMm(w)
        const ph = parseMm(h)
        if (pw !== null && ph !== null) setCustomSheet(pw, ph)
    }

    async function save() {
        if (blocked) return
        setError(null)
        setSaving(true)
        try {
            const next = withPens(
                { ...plotter, name: name.trim(), defaultSpeed: speedSpec ? speedCheck.value : plotter.defaultSpeed },
                pens.map((p, i) => ({ color: p.color, widthMm: widthChecks[i]!.value! }))
            )
            await savePlotter(next)
        } catch (e) {
            setError(errorMessage(e))
        } finally {
            setSaving(false)
        }
    }

    async function remove() {
        setError(null)
        try {
            await deletePlotter(plotter.id)
        } catch (e) {
            setError(errorMessage(e))
        }
    }

    return (
        <Panel title="Settings">
            <div className="flex flex-col gap-3">
                <TextField label="Name" value={name} onChange={setName} error={nameError} />
                {speedSpec && (
                    <NumberField
                        label={`Default speed (${speedSpec.unit})`}
                        value={speed}
                        onChange={setSpeed}
                        unit={speedSpec.unit}
                        error={speedCheck.error}
                        hint={
                            speedSpec.default === null
                                ? "Leave empty to use the plotter's own speed."
                                : `Pen-down speed. Leave empty to use ${speedSpec.default} ${speedSpec.unit}.`
                        }
                    />
                )}
                {pens.map((pen, i) => (
                    <div key={i} className="flex items-end gap-3">
                        <div className="flex shrink-0 flex-col gap-1.5">
                            <label htmlFor={`pen${i + 1}-color`} className="text-xs whitespace-nowrap text-muted">
                                Pen {i + 1} colour
                            </label>
                            <input
                                id={`pen${i + 1}-color`}
                                type="color"
                                value={pen.color}
                                onChange={(e) =>
                                    setPens(pens.map((p, j) => (j === i ? { ...p, color: e.target.value } : p)))
                                }
                                className="h-9 w-12 cursor-pointer rounded-sm border border-line bg-surface-2"
                            />
                        </div>
                        <div className="min-w-0 flex-1">
                            <NumberField
                                label={`Pen ${i + 1} width`}
                                value={pen.width}
                                onChange={(v) => setPens(pens.map((p, j) => (j === i ? { ...p, width: v } : p)))}
                                unit="mm"
                                error={widthChecks[i]!.error}
                            />
                        </div>
                    </div>
                ))}
                <ColorField label="Paper colour" value={paperColor} onChange={setPaperColor} />
                <Select
                    label="Sheet"
                    value={sheet.preset}
                    options={SHEET_OPTIONS}
                    onChange={(value) => {
                        const v = value as SheetPreset
                        const size = v === 'custom' ? sheet : SHEET_PRESETS[v]
                        if (v === 'custom') setCustomSheet(sheet.w, sheet.h)
                        else setSheetPreset(v)
                        setSheetW(String(size.w))
                        setSheetH(String(size.h))
                    }}
                />
                {sheet.preset === 'custom' && (
                    <div className="flex gap-3">
                        <NumberField
                            label="Sheet width"
                            value={sheetW}
                            unit="mm"
                            onChange={(v) => {
                                setSheetW(v)
                                onSheetDims(v, sheetH)
                            }}
                            error={parseMm(sheetW) === null ? 'Enter a number' : undefined}
                        />
                        <NumberField
                            label="Sheet height"
                            value={sheetH}
                            unit="mm"
                            onChange={(v) => {
                                setSheetH(v)
                                onSheetDims(sheetW, v)
                            }}
                            error={parseMm(sheetH) === null ? 'Enter a number' : undefined}
                        />
                    </div>
                )}
                <NumberField
                    label="Margin"
                    value={margin}
                    unit="mm"
                    onChange={(v) => {
                        setMarginText(v)
                        const n = parseMm(v)
                        if (n !== null) setMargin(n)
                    }}
                    error={parseMm(margin) === null ? 'Enter a number' : undefined}
                />
                {error && <ErrorNote>{error}</ErrorNote>}
                <div className="flex justify-between">
                    <Button variant="danger" disabled={!online} onClick={() => setConfirmDelete(true)}>
                        Delete plotter
                    </Button>
                    <Button
                        variant="primary"
                        disabled={!online || blocked}
                        loading={saving}
                        onClick={() => void save()}
                    >
                        Save
                    </Button>
                </div>
            </div>
            <ConfirmDialog
                open={confirmDelete}
                onOpenChange={setConfirmDelete}
                title="Delete plotter?"
                description={`"${plotter.name}" and its calibrations will be removed.`}
                confirmLabel="Delete"
                tone="danger"
                onConfirm={() => void remove()}
            />
        </Panel>
    )
}

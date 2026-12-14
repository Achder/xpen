import type { ParamValue } from '@xpen/tools'
import { Button, ConfirmDialog, Select, TextField } from '@xpen/ui'
import { useState } from 'react'
import { PRESET_NAME_MAX, presetName, usePresets, type Preset } from '../../state/presets'
import { presetParams, useStudio, type OffsetCopy, type PresetOffset } from '../../state/studio'

const NONE: Preset[] = []

/** The picked preset and the state right after it was applied or saved. */
interface PresetPick {
    name: string
    params: Record<string, ParamValue>
    copies: OffsetCopy[] | undefined
    strength: number
}

/** The current state of the tool, as a `PresetPick` named `name`. */
function pickNow(toolId: string, name: string): PresetPick {
    const s = useStudio.getState()
    return { name, params: s.params[toolId], copies: s.offsetCopies[toolId], strength: s.offsetStrength }
}

/** Saved parameter sets of one tool: pick one to apply it, save the current parameters, delete the picked one. */
export function PresetMenu({ toolId, params }: { toolId: string; params: Record<string, ParamValue> }) {
    const presets = usePresets((s) => s.presets[toolId]) ?? NONE
    // The selection holds until the params are edited afterwards (the tool changing remounts this: see StudioScreen).
    // It also ends when the offset copies or strength change, so the preset can be applied again.
    const copies = useStudio((s) => s.offsetCopies[toolId])
    const strength = useStudio((s) => s.offsetStrength)
    const [pick, setPick] = useState<PresetPick | null>(null)
    const selected =
        pick !== null && pick.params === params && pick.copies === copies && pick.strength === strength
            ? pick.name
            : null
    const [naming, setNaming] = useState(false)
    const [draft, setDraft] = useState('')
    const [error, setError] = useState<string | undefined>()
    const [replace, setReplace] = useState<string | null>(null)
    const [deleting, setDeleting] = useState(false)

    const chosen = presets.find((p) => p.name === selected)

    function apply(name: string) {
        const preset = presets.find((p) => p.name === name)
        if (!preset) return
        useStudio.getState().applyPreset(toolId, preset.params, preset.offset)
        setPick(pickNow(toolId, name))
    }

    function commit(name: string) {
        const { offsetCopies, offsetStrength } = useStudio.getState()
        const offset: PresetOffset = { copies: offsetCopies[toolId] ?? [], strength: offsetStrength }
        usePresets.getState().save(toolId, name, presetParams(toolId, params), offset)
        setPick(pickNow(toolId, name))
        setNaming(false)
        setDraft('')
        setError(undefined)
    }

    function submit() {
        const name = presetName(draft)
        if (name === null) {
            setError(`Name must be 1–${PRESET_NAME_MAX} characters.`)
            return
        }
        if (presets.some((p) => p.name.toLowerCase() === name.toLowerCase())) setReplace(name)
        else commit(name)
    }

    const existing = replace === null ? undefined : presets.find((p) => p.name.toLowerCase() === replace.toLowerCase())

    return (
        <div className="flex flex-col gap-2">
            <Select
                label="Preset"
                value={selected ?? ''}
                placeholder="Choose a preset…"
                options={presets.map((p) => ({ value: p.name, label: p.name }))}
                onChange={apply}
                disabled={presets.length === 0}
            />
            <div className="flex gap-2">
                <Button size="sm" onClick={() => setNaming(true)} disabled={naming}>
                    Save as…
                </Button>
                <Button size="sm" variant="danger" disabled={!chosen} onClick={() => setDeleting(true)}>
                    Delete
                </Button>
            </div>
            {naming && (
                <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => {
                        e.preventDefault()
                        submit()
                    }}
                >
                    <TextField
                        label="Preset name"
                        value={draft}
                        onChange={(v) => {
                            setDraft(v)
                            setError(undefined)
                        }}
                        error={error}
                    />
                    <div className="flex gap-2">
                        <Button size="sm" variant="primary" type="submit">
                            Save
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                setNaming(false)
                                setDraft('')
                                setError(undefined)
                            }}
                        >
                            Cancel
                        </Button>
                    </div>
                </form>
            )}
            <ConfirmDialog
                open={replace !== null}
                title={`Replace preset “${existing?.name ?? replace ?? ''}”?`}
                description="Its saved parameters are overwritten with the current ones."
                confirmLabel="Replace"
                onConfirm={() => replace !== null && commit(replace)}
                onOpenChange={(o) => !o && setReplace(null)}
            />
            <ConfirmDialog
                open={deleting}
                title={`Delete preset “${chosen?.name ?? ''}”?`}
                description="This cannot be undone."
                confirmLabel="Delete"
                tone="danger"
                onConfirm={() => {
                    if (chosen) usePresets.getState().remove(toolId, chosen.name)
                    setPick(null)
                }}
                onOpenChange={setDeleting}
            />
        </div>
    )
}

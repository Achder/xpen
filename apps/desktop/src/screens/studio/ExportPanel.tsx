import { useState } from 'react'
import { Button, ErrorNote, Panel, Select } from '@xpen/ui'
import type { Mode } from '@xpen/tools'
import type { Size } from '@xpen/vector/types'
import { errorMessage } from '../../lib/errors'
import { exportFileName, saveFile } from '../../lib/save-file'
import type { ArtInput } from './draw-art'
import { DEFAULT_PNG_DPI, PNG_DPI_OPTIONS, artSvg, renderPng } from './export'

const DPI_CHOICES = PNG_DPI_OPTIONS.map((d) => ({ value: String(d), label: `${d} dpi` }))

/** Saves the Studio's artwork as an SVG or a PNG. */
export function ExportPanel({
    toolName,
    mode,
    art,
    sheet,
    ready,
}: {
    toolName: string
    mode: Mode
    art: ArtInput
    sheet: Size
    /** False while the artwork is still being computed. */
    ready: boolean
}) {
    const [dpi, setDpi] = useState(String(DEFAULT_PNG_DPI))
    const [busy, setBusy] = useState<'svg' | 'png' | null>(null)
    const [savedName, setSavedName] = useState<string | null>(null)
    const [failure, setFailure] = useState<string | null>(null)

    async function run(kind: 'svg' | 'png') {
        if (busy) return
        setBusy(kind)
        setSavedName(null)
        setFailure(null)
        try {
            const data = kind === 'svg' ? artSvg(art, sheet) : await renderPng(art, sheet, Number(dpi))
            const result = await saveFile({
                suggestedName: exportFileName(toolName, kind, new Date()),
                filter:
                    kind === 'svg'
                        ? { name: 'SVG image', extensions: ['svg'] }
                        : { name: 'PNG image', extensions: ['png'] },
                data,
            })
            if (result.status === 'saved') setSavedName(result.name)
        } catch (e) {
            setFailure(errorMessage(e))
        } finally {
            setBusy(null)
        }
    }

    return (
        <Panel title="Export">
            <div className="flex flex-col gap-3">
                <p className="text-sm text-muted">
                    {mode === 'color' ? 'Exports the color version.' : 'Exports the line art.'}
                </p>
                <Button disabled={!ready || busy !== null} onClick={() => void run('svg')}>
                    Save SVG…
                </Button>
                <div className="flex items-end gap-2">
                    <Select
                        label="Resolution"
                        value={dpi}
                        options={DPI_CHOICES}
                        onChange={setDpi}
                        disabled={busy !== null}
                    />
                    <Button loading={busy === 'png'} disabled={!ready || busy !== null} onClick={() => void run('png')}>
                        Save PNG…
                    </Button>
                </div>
                {savedName && <p className="text-sm text-muted">Saved {savedName}</p>}
                {failure && <ErrorNote>{failure}</ErrorNote>}
            </div>
        </Panel>
    )
}

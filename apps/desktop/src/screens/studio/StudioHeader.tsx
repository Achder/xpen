import { IconButton, Segmented, Select, cn } from '@xpen/ui'
import { modesOf, type Mode } from '@xpen/tools'
import { Redo2, Undo2, Workflow } from 'lucide-react'
import { useEffect, useMemo, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { currentMode, currentTool, useStudio, type Layout } from '../../state/studio'
import { allTemplates, findTemplate, useTemplates } from '../../state/templates'

const MODE_LABELS: Record<Mode, string> = { color: 'Color', lineArt: 'Line art' }
const LAYOUTS: { value: Layout; label: string }[] = [
    { value: 'reachable', label: 'Reachable' },
    { value: 'sheet', label: 'Sheet' },
]
const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'radio', 'range', 'reset', 'submit'])

// Undo and redo close any open gesture first, so a later edit is not swallowed by it.
const undo = () => {
    useStudio.getState().endEdit()
    useStudio.temporal.getState().undo()
}
const redo = () => {
    useStudio.getState().endEdit()
    useStudio.temporal.getState().redo()
}

/** Typing there owns Mod+Z (the field's own undo). */
function isTextEntry(el: Element | null): boolean {
    if (el instanceof HTMLTextAreaElement) return true
    if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type)
    return el instanceof HTMLElement && el.isContentEditable
}

/** Mod+Z undoes, Mod+Shift+Z redoes, while mounted. */
function useUndoKeys() {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return
            if (isTextEntry(document.activeElement)) return
            e.preventDefault()
            if (e.shiftKey) redo()
            else undo()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [])
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1.5">
            <span aria-hidden="true" className="text-xs text-muted">
                {label}
            </span>
            {children}
        </div>
    )
}

export function StudioHeader() {
    const templateId = useStudio((s) => s.templateId)
    const tool = useStudio(currentTool)
    const mode = useStudio(currentMode)
    const layout = useStudio((s) => s.layout)
    const canUndo = useStore(useStudio.temporal, (s) => s.pastStates.length > 0)
    const canRedo = useStore(useStudio.temporal, (s) => s.futureStates.length > 0)
    const editorOpen = useStudio((s) => s.editorOpen)
    const userTemplates = useTemplates((s) => s.templates)
    const options = useMemo(
        () => allTemplates(userTemplates).map((t) => ({ value: t.id, label: t.name })),
        [userTemplates]
    )
    const modes = modesOf(tool)
    useUndoKeys()

    return (
        <header className="flex flex-wrap items-end gap-4">
            <div className="w-44">
                <Select
                    label="Template"
                    value={options.some((o) => o.value === templateId) ? templateId : ''}
                    placeholder="Template"
                    options={options}
                    onChange={(id) => {
                        const t = findTemplate(id)
                        if (t) useStudio.getState().selectTemplate(t)
                    }}
                />
            </div>
            {modes.length > 1 && (
                <Labelled label="Mode">
                    <Segmented
                        label="Mode"
                        value={mode}
                        options={modes.map((m) => ({ value: m, label: MODE_LABELS[m] }))}
                        onChange={(m) => useStudio.getState().setMode(m)}
                    />
                </Labelled>
            )}
            <Labelled label="Frame">
                <Segmented
                    label="Frame"
                    value={layout}
                    options={LAYOUTS}
                    onChange={(l) => useStudio.getState().setLayout(l)}
                />
            </Labelled>
            <div className="ml-auto flex items-center gap-1 pb-0.5">
                <IconButton
                    label="Nodes"
                    aria-pressed={editorOpen}
                    icon={<Workflow aria-hidden="true" className="size-4" />}
                    onClick={() => useStudio.getState().setEditorOpen(!editorOpen)}
                    className={cn(editorOpen && 'text-accent')}
                />
                <IconButton
                    label="Undo"
                    icon={<Undo2 aria-hidden="true" className="size-4" />}
                    disabled={!canUndo}
                    onClick={undo}
                />
                <IconButton
                    label="Redo"
                    icon={<Redo2 aria-hidden="true" className="size-4" />}
                    disabled={!canRedo}
                    onClick={redo}
                />
            </div>
        </header>
    )
}

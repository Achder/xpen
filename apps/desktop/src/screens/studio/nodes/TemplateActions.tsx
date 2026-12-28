import type { Graph } from '@xpen/tools'
import { Button, ConfirmDialog, TextField } from '@xpen/ui'
import { Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { usePresets } from '../../../state/presets'
import { deleteUserTemplate } from '../../../state/template-actions'
import { useStudio } from '../../../state/studio'
import {
    MAX_USER_TEMPLATES,
    TEMPLATE_NAME_MAX,
    allTemplates,
    isUserTemplateId,
    templateName,
    useTemplates,
} from '../../../state/templates'

export interface TemplateActionsProps {
    templateId: string
    graph: Graph
}

/** Save the graph as a user template, and delete the shown template when it is one. */
export function TemplateActions({ templateId, graph }: TemplateActionsProps) {
    const templates = useTemplates((s) => s.templates)
    const presetCount = usePresets((s) => (Object.hasOwn(s.presets, templateId) ? s.presets[templateId].length : 0))
    const [naming, setNaming] = useState(false)
    const [draft, setDraft] = useState('')
    const [error, setError] = useState<string | undefined>()
    const [deleting, setDeleting] = useState(false)
    const form = useRef<HTMLFormElement>(null)
    const current = isUserTemplateId(templateId) ? templates.find((t) => t.id === templateId) : undefined

    function close() {
        setNaming(false)
        setDraft('')
        setError(undefined)
    }

    // The name field has the focus when the form opens.
    useEffect(() => {
        if (naming) form.current?.querySelector('input')?.focus()
    }, [naming])

    function submit() {
        const trimmed = draft.trim()
        if (trimmed.length === 0) return setError('Enter a name.')
        if (trimmed.length > TEMPLATE_NAME_MAX) return setError(`Use ${TEMPLATE_NAME_MAX} characters or fewer.`)
        if (useTemplates.getState().stored.length >= MAX_USER_TEMPLATES)
            return setError(`You have ${MAX_USER_TEMPLATES} templates. Delete one first.`)
        const name = templateName(
            trimmed,
            allTemplates(templates).map((t) => t.name)
        )
        const saved = name === null ? null : useTemplates.getState().save(name, graph)
        if (saved === null) return setError('A template with this name already exists.')
        // The new template's working graph keeps the files of this graph (the saved template has none).
        useStudio.getState().selectTemplate(saved, graph)
        close()
    }

    return (
        <div className="flex flex-col items-end gap-2">
            {/* The full texts need 581 px beside the buttons on the left; a narrow editor shows short ones. */}
            <div className="flex gap-2 rounded-sm bg-surface @max-[600px]:gap-1">
                <Button
                    size="sm"
                    variant="secondary"
                    aria-label="Save as template…"
                    title="Save as template…"
                    disabled={naming}
                    onClick={() => setNaming(true)}
                >
                    <span className="@max-[600px]:hidden">Save as template…</span>
                    <span className="@min-[600px]:hidden">Save as…</span>
                </Button>
                {current && (
                    <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Delete template"
                        title="Delete template"
                        className="@max-[600px]:w-7 @max-[600px]:px-0"
                        onClick={() => setDeleting(true)}
                    >
                        <span className="@max-[600px]:hidden">Delete template</span>
                        <Trash2 className="size-4 @min-[600px]:hidden" aria-hidden="true" />
                    </Button>
                )}
            </div>
            {naming && (
                <form
                    ref={form}
                    className="flex w-56 flex-col gap-2 rounded-sm border border-line bg-surface p-2 shadow-xl"
                    onSubmit={(e) => {
                        e.preventDefault()
                        submit()
                    }}
                    onKeyDown={(e) => {
                        if (e.key !== 'Escape') return
                        e.stopPropagation()
                        close()
                    }}
                >
                    <TextField
                        label="Template name"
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
                        <Button size="sm" variant="ghost" onClick={close}>
                            Cancel
                        </Button>
                    </div>
                </form>
            )}
            <ConfirmDialog
                open={deleting}
                title={`Delete the template "${current?.name ?? ''}"?`}
                description={`Its presets (${presetCount}) are deleted too. You cannot undo this.`}
                confirmLabel="Delete"
                tone="danger"
                onConfirm={() => deleteUserTemplate(templateId)}
                onOpenChange={setDeleting}
            />
        </div>
    )
}

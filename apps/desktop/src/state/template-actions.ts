import { usePresets } from './presets'
import { useStudio } from './studio'
import { isUserTemplateId, useTemplates } from './templates'

/** Deletes a user template with its presets and its working graph. */
export function deleteUserTemplate(id: string): void {
    if (!isUserTemplateId(id)) return
    useTemplates.getState().remove(id)
    usePresets.getState().removeAll(id)
    useStudio.getState().dropTemplate(id)
}

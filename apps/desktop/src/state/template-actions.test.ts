import { getTemplate, templates } from '@xpen/tools'
import { beforeEach, expect, test } from 'vitest'
import { resetPresetsStore, usePresets } from './presets'
import { resetStudioStore, useStudio } from './studio'
import { deleteUserTemplate } from './template-actions'
import { findTemplate, resetTemplatesStore, useTemplates } from './templates'

beforeEach(async () => {
    resetStudioStore()
    resetPresetsStore()
    resetTemplatesStore()
    // The resets are written to storage a moment later; wait for them so they do not hide stored data.
    await new Promise((resolve) => setTimeout(resolve))
    localStorage.clear()
})

test('deleteUserTemplate removes the template, its presets, its working graph and its copies only', () => {
    const swirly = getTemplate('swirly')!.graph
    const first = useTemplates.getState().save('First', swirly)!
    const second = useTemplates.getState().save('Second', swirly)!
    const studio = () => useStudio.getState()
    for (const t of [second, first]) {
        studio().selectTemplate(t)
        studio().newOffsetCopy(t.id, 0)
        studio().addNode(t.id, 'warped-grid', { x: 0, y: 200 })
        usePresets.getState().save(t.id, 'P', swirly)
    }
    const secondGraph = studio().graphs[second.id]
    const secondCopies = studio().offsetCopies[second.id]
    expect(studio().templateId).toBe(first.id)

    deleteUserTemplate(first.id)
    expect(studio().templateId).toBe(templates[0].id)
    expect(findTemplate(first.id)).toBeUndefined()
    expect(usePresets.getState().presets).not.toHaveProperty(first.id)
    expect(studio().graphs).not.toHaveProperty(first.id)
    expect(studio().offsetCopies).not.toHaveProperty(first.id)

    expect(findTemplate(second.id)).toEqual(second)
    expect(usePresets.getState().presets[second.id]).toHaveLength(1)
    expect(studio().graphs[second.id]).toBe(secondGraph)
    expect(studio().offsetCopies[second.id]).toBe(secondCopies)

    useStudio.temporal.getState().undo()
    expect(studio().graphs).not.toHaveProperty(first.id)
})

test('deleteUserTemplate leaves a built-in template and its presets alone', () => {
    usePresets.getState().save('grid', 'P', getTemplate('grid')!.graph)
    deleteUserTemplate('grid')
    expect(useStudio.getState().graphs.grid).toBe(getTemplate('grid')!.graph)
    expect(usePresets.getState().presets.grid).toHaveLength(1)
})

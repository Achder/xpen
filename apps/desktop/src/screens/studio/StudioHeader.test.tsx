// @vitest-environment jsdom
import { getTemplate, templates } from '@xpen/tools'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { currentParams, resetStudioStore, useStudio } from '../../state/studio'
import { resetTemplatesStore, useTemplates } from '../../state/templates'
import { StudioHeader } from './StudioHeader'

beforeEach(() => {
    resetStudioStore()
    resetTemplatesStore()
})

test('Undo closes an open gesture so the next edit is recorded', async () => {
    render(<StudioHeader />)
    const s = useStudio.getState()
    s.beginEdit()
    s.setParam('grid', 'scale', 1)
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(currentParams(useStudio.getState()).scale).toBe(0.59)
    useStudio.getState().setParam('grid', 'scale', 1.5)
    expect(useStudio.temporal.getState().pastStates).toHaveLength(1)
})

test('Nodes shows and hides the node editor', async () => {
    render(<StudioHeader />)
    const button = screen.getByRole('button', { name: 'Nodes' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    expect(useStudio.getState().editorOpen).toBe(true)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(button)
    expect(useStudio.getState().editorOpen).toBe(false)
})

test('the Template select lists the built-in templates, then the saved ones, and a pick selects it', async () => {
    const saved = useTemplates.getState().save('My rings', getTemplate('grid')!.graph)!
    render(<StudioHeader />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Template' }))
    const names = screen.getAllByRole('option').map((o) => o.textContent)
    expect(names.slice(0, templates.length)).toEqual(templates.map((t) => t.name))
    expect(names.at(-1)).toBe('My rings')
    await userEvent.click(screen.getByRole('option', { name: 'My rings' }))
    expect(useStudio.getState().templateId).toBe(saved.id)
})

test('a selected template that is not in the list shows the placeholder', () => {
    // Deleted in another window: the list lost the template while this window still has it selected.
    const saved = useTemplates.getState().save('My rings', getTemplate('grid')!.graph)!
    useStudio.getState().selectTemplate(saved)
    useTemplates.getState().remove(saved.id)
    render(<StudioHeader />)
    expect(screen.getByRole('combobox', { name: 'Template' })).toHaveTextContent('Template')
})

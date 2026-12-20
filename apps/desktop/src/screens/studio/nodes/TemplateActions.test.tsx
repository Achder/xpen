// @vitest-environment jsdom
import { getTemplate, valuesOf, withValue } from '@xpen/tools'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { resetPresetsStore, usePresets } from '../../../state/presets'
import { currentGraph, resetStudioStore, useStudio } from '../../../state/studio'
import { MAX_USER_TEMPLATES, resetTemplatesStore, useTemplates } from '../../../state/templates'
import { TemplateActions } from './TemplateActions'

const grid = getTemplate('grid')!

beforeEach(() => {
    resetStudioStore()
    resetTemplatesStore()
    resetPresetsStore()
})

async function save(name: string) {
    await userEvent.click(screen.getByRole('button', { name: 'Save as template…' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Template name' }), name)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
}

test('a name that exists shows an error and saves nothing', async () => {
    render(<TemplateActions templateId="grid" graph={grid.graph} />)
    await save('Grid')
    expect(screen.getByText('A template with this name already exists.')).toBeInTheDocument()
    expect(useTemplates.getState().templates).toHaveLength(0)
})

test('an empty name and a name over 40 characters show their errors', async () => {
    render(<TemplateActions templateId="grid" graph={grid.graph} />)
    await save('   ')
    expect(screen.getByText('Enter a name.')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Template name' }), 'x'.repeat(41))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Use 40 characters or fewer.')).toBeInTheDocument()
    expect(useTemplates.getState().templates).toHaveLength(0)
})

test('saving adds the template, selects it and closes the form', async () => {
    const graph = { ...grid.graph, nodes: [...grid.graph.nodes, { id: 'n1', type: 'merge', x: 1, y: 2, params: {} }] }
    render(<TemplateActions templateId="grid" graph={graph} />)
    await save('My rings')
    const [saved] = useTemplates.getState().templates
    expect(saved.name).toBe('My rings')
    expect(useStudio.getState().templateId).toBe(saved.id)
    expect(currentGraph(useStudio.getState())).toEqual(saved.graph)
    expect(screen.queryByRole('textbox', { name: 'Template name' })).toBeNull()
})

test('the name field has the focus when the form opens', async () => {
    render(<TemplateActions templateId="grid" graph={grid.graph} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save as template…' }))
    expect(screen.getByRole('textbox', { name: 'Template name' })).toHaveFocus()
})

test('at the template limit, the error says so', async () => {
    useTemplates.setState({ stored: Array.from({ length: MAX_USER_TEMPLATES }, () => ({})) })
    render(<TemplateActions templateId="grid" graph={grid.graph} />)
    await save('My rings')
    expect(screen.getByText(`You have ${MAX_USER_TEMPLATES} templates. Delete one first.`)).toBeInTheDocument()
    expect(useTemplates.getState().templates).toHaveLength(0)
})

test('the new template keeps the import file of the graph it was saved from; storage never gets it', async () => {
    const file = { name: 'art.svg', text: '<svg>only-in-memory</svg>' }
    const graph = withValue(getTemplate('import')!.graph, 'file', file)
    render(<TemplateActions templateId="import" graph={graph} />)
    await save('My import')
    const [saved] = useTemplates.getState().templates
    expect(valuesOf(saved.graph).file).toBeNull()
    expect(valuesOf(currentGraph(useStudio.getState())).file).toEqual(file)
    // The stores write to storage a moment later.
    await new Promise((resolve) => setTimeout(resolve))
    for (let i = 0; i < localStorage.length; i++)
        expect(localStorage.getItem(localStorage.key(i)!)).not.toContain('only-in-memory')
    expect(localStorage.getItem('xpen-templates')).toContain('My import')
})

test('Delete template is absent for a built-in template', () => {
    render(<TemplateActions templateId="grid" graph={grid.graph} />)
    expect(screen.queryByRole('button', { name: 'Delete template' })).toBeNull()
})

test('Delete template asks, then deletes the template and its presets', async () => {
    const saved = useTemplates.getState().save('My rings', grid.graph)!
    useStudio.getState().selectTemplate(saved)
    usePresets.getState().save(saved.id, 'One', saved.graph, { copies: [], strength: 0 })
    render(<TemplateActions templateId={saved.id} graph={saved.graph} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete template' }))
    expect(screen.getByText('Delete the template "My rings"?')).toBeInTheDocument()
    expect(screen.getByText('Its presets (1) are deleted too. You cannot undo this.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(useTemplates.getState().templates).toHaveLength(0)
    expect(usePresets.getState().presets[saved.id]).toBeUndefined()
    expect(useStudio.getState().templateId).toBe('grid')
})

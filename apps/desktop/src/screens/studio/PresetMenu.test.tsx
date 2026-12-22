import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defineNode, nodeTypes, splitTemplate, templates, valuesOf, type Graph } from '@xpen/tools'
import { beforeEach, expect, test, vi } from 'vitest'
import { resetPresetsStore, usePresets } from '../../state/presets'
import { currentGraph, resetStudioStore, useStudio } from '../../state/studio'
import { PresetMenu } from './PresetMenu'

function Harness() {
    const graph = useStudio(currentGraph)
    return <PresetMenu templateId="grid" graph={graph} />
}

/** The menu of any template, with that template's working graph. */
function TemplateHarness({ templateId }: { templateId: string }) {
    const graph = useStudio((s) => s.graphs[templateId])
    return <PresetMenu templateId={templateId} graph={graph} />
}

beforeEach(() => {
    localStorage.clear()
    resetStudioStore()
    resetPresetsStore()
})

const names = () => (usePresets.getState().presets.grid ?? []).map((p) => p.name)

async function saveAs(name: string) {
    await userEvent.click(screen.getByRole('button', { name: 'Save as…' }))
    await userEvent.type(screen.getByLabelText('Preset name'), name)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
}

test('saves, replaces after a confirm, applies and deletes a preset', async () => {
    useStudio.getState().setParam('grid', 'xShapes', 12)
    const saved = valuesOf(useStudio.getState().graphs.grid)
    render(<Harness />)

    await saveAs('Wide')
    expect(names()).toEqual(['Wide'])
    expect(valuesOf(usePresets.getState().presets.grid[0].graph as Graph)).toEqual(saved)

    await saveAs('wide')
    const replace = await screen.findByRole('alertdialog')
    expect(within(replace).getByText('Replace preset “Wide”?')).toBeVisible()
    await userEvent.click(within(replace).getByRole('button', { name: 'Replace' }))
    expect(names()).toEqual(['wide'])

    useStudio.getState().setParam('grid', 'xShapes', 30)
    await userEvent.click(screen.getByRole('combobox', { name: 'Preset' }))
    await userEvent.click(await screen.findByRole('option', { name: 'wide' }))
    expect(valuesOf(useStudio.getState().graphs.grid)).toEqual(saved)

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const del = await screen.findByRole('alertdialog')
    expect(within(del).getByText('Delete preset “wide”?')).toBeVisible()
    await userEvent.click(within(del).getByRole('button', { name: 'Delete' }))
    expect(names()).toEqual([])
})

test('a blank name shows an error and saves nothing', async () => {
    render(<Harness />)
    await saveAs('   ')
    expect(screen.getByText('Name must be 1–40 characters.')).toBeVisible()
    expect(names()).toEqual([])
})

test('a preset saves the offset copies and strength, and applying it brings them back', async () => {
    const s = () => useStudio.getState()
    s().newOffsetCopy('grid', 0)
    s().newOffsetCopy('grid', 1)
    s().setOffsetPen('grid', 1, 1, 6)
    s().setOffsetStrength(40)
    const copies = s().offsetCopies.grid
    render(<Harness />)
    await saveAs('Copies')

    s().removeOffsetCopy('grid', 0)
    s().setOffsetStrength(10)
    await userEvent.click(screen.getByRole('combobox', { name: 'Preset' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Copies' }))
    expect(s().offsetCopies.grid).toEqual(copies)
    expect(s().offsetStrength).toBe(40)
})

test('a saved preset holds no file: not in the preset, not in storage', async () => {
    useStudio.getState().setParam('import', 'file', { name: 'secret.svg', text: '<svg>secret</svg>' })
    useStudio.getState().setParam('import', 'fit', 'actual')
    render(<TemplateHarness templateId="import" />)
    await saveAs('Mine')

    const graph = usePresets.getState().presets.import[0].graph as Graph
    expect(graph.nodes.find((n) => n.type === 'import')!.params.file).toBeNull()
    expect(valuesOf(graph).fit).toBe('actual')
    await vi.waitFor(() => expect(localStorage.getItem('xpen-presets-2')).toContain('Mine'))
    expect(localStorage.getItem('xpen-presets-2')).not.toContain('secret')
})

test('a saved preset holds no image: not in the preset, not in storage', async () => {
    const fake = defineNode({
        type: 'photo',
        name: 'Photo',
        category: 'source',
        inputs: [],
        output: 'art',
        params: { image: { kind: 'image', label: 'Image' }, n: { kind: 'seed', label: 'S', default: 0.5 } },
        lineArt: () => [],
    })
    nodeTypes.set(fake.type, fake)
    templates.push(splitTemplate(fake.type, fake.name, [{ suffix: '', type: fake.type, input: '' }], fake.params))
    try {
        resetStudioStore()
        const image = { id: 'i', name: 'secret.png', width: 1, height: 1, pixels: new Uint8ClampedArray(4) }
        useStudio.getState().setParam('photo', 'image', image)
        expect(valuesOf(useStudio.getState().graphs.photo).image).toBe(image)
        render(<TemplateHarness templateId="photo" />)
        await saveAs('Mine')

        const graph = usePresets.getState().presets.photo[0].graph as Graph
        expect(graph.nodes.find((n) => n.id === 'core')!.params.image).toBeNull()
        await vi.waitFor(() => expect(localStorage.getItem('xpen-presets-2')).toContain('Mine'))
        expect(localStorage.getItem('xpen-presets-2')).not.toContain('secret')
    } finally {
        templates.splice(
            templates.findIndex((t) => t.id === fake.type),
            1
        )
        nodeTypes.delete(fake.type)
        resetStudioStore()
    }
})

test('a preset with a node type this version lacks is not applied, and a note says which', async () => {
    const before = useStudio.getState().graphs.grid
    const future = { ...before, nodes: [...before.nodes, { id: 'f1', type: 'future', x: 0, y: 0, params: {} }] }
    usePresets.setState({
        presets: { grid: [{ name: 'Later', savedAt: '2026-12-20T00:00:00Z', graph: future as unknown as Graph }] },
    })
    render(<Harness />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Preset' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Later' }))

    expect(screen.getByRole('alert')).toHaveTextContent(
        'This preset cannot be used here. It needs a node type that this version does not have: future.'
    )
    expect(screen.getByRole('combobox', { name: 'Preset' })).toHaveTextContent('Choose a preset…')
    expect(useStudio.getState().graphs.grid).toBe(before)
})

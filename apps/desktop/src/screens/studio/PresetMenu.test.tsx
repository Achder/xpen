import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { valuesOf } from '@xpen/tools'
import { beforeEach, expect, test } from 'vitest'
import { resetPresetsStore, usePresets } from '../../state/presets'
import { currentGraph, resetStudioStore, useStudio } from '../../state/studio'
import { PresetMenu } from './PresetMenu'

function Harness() {
    const graph = useStudio(currentGraph)
    return <PresetMenu templateId="grid" graph={graph} />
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
    expect(valuesOf(usePresets.getState().presets.grid[0].graph)).toEqual(saved)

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

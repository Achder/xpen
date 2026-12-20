// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { currentParams, resetStudioStore, useStudio } from '../../state/studio'
import { StudioHeader } from './StudioHeader'

beforeEach(() => resetStudioStore())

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

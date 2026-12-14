import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultParams, gridTool } from '@xpen/tools'
import { packGeometry } from '@xpen/vector/packed'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ArtInput } from './draw-art'
import { ExportPanel } from './ExportPanel'
import type { AnyTool } from './prepare-runner'

const saveFile = vi.hoisted(() => vi.fn())
vi.mock('../../lib/save-file', async (orig) => ({
    ...(await orig<typeof import('../../lib/save-file')>()),
    saveFile,
}))
const renderPng = vi.hoisted(() => vi.fn())
vi.mock('./export', async (orig) => ({ ...(await orig<typeof import('./export')>()), renderPng }))

const art: ArtInput = {
    mode: 'lineArt',
    tool: gridTool as AnyTool,
    params: defaultParams(gridTool.params),
    frame: { x: 15, y: 15, w: 180, h: 267 },
    dataFrame: { w: 180, h: 267 },
    data: undefined,
    pens: [],
    paper: '#f7f5f0',
    geometry: packGeometry([{ pen: 1, points: [0, 0, 10, 10] }]),
}
const sheet = { w: 210, h: 297 }
const ui = (over: Partial<Parameters<typeof ExportPanel>[0]> = {}) => (
    <ExportPanel toolName="Grid" mode="lineArt" art={art} sheet={sheet} ready {...over} />
)

beforeEach(() => {
    saveFile.mockReset()
    renderPng.mockReset()
})

test('Save SVG saves SVG text under a .svg name', async () => {
    saveFile.mockResolvedValue({ status: 'saved', name: 'grid.svg' })
    render(ui())
    await userEvent.click(screen.getByRole('button', { name: 'Save SVG…' }))
    expect(await screen.findByText('Saved grid.svg')).toBeVisible()
    const req = saveFile.mock.calls[0][0]
    expect(req.suggestedName).toMatch(/^grid-.*\.svg$/)
    expect(req.filter).toEqual({ name: 'SVG image', extensions: ['svg'] })
    expect(req.data).toContain('<svg')
})

test('Save PNG renders at 300 dpi by default and saves the blob', async () => {
    const blob = new Blob(['x'])
    renderPng.mockResolvedValue(blob)
    saveFile.mockResolvedValue({ status: 'cancelled' })
    render(ui())
    await userEvent.click(screen.getByRole('button', { name: 'Save PNG…' }))
    await waitFor(() => expect(saveFile).toHaveBeenCalled())
    expect(renderPng).toHaveBeenCalledWith(art, sheet, 300)
    const req = saveFile.mock.calls[0][0]
    expect(req.data).toBe(blob)
    expect(req.suggestedName).toMatch(/\.png$/)
    expect(req.filter).toEqual({ name: 'PNG image', extensions: ['png'] })
    expect(screen.queryByText(/^Saved/)).toBeNull()
})

test('the resolution select changes the dpi', async () => {
    renderPng.mockResolvedValue(new Blob(['x']))
    saveFile.mockResolvedValue({ status: 'cancelled' })
    render(ui())
    await userEvent.click(screen.getByRole('combobox', { name: 'Resolution' }))
    await userEvent.click(await screen.findByRole('option', { name: '150 dpi' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save PNG…' }))
    await waitFor(() => expect(renderPng).toHaveBeenCalledWith(art, sheet, 150))
})

test('a render failure is shown', async () => {
    renderPng.mockRejectedValue(new Error('PNG would be too big'))
    render(ui())
    await userEvent.click(screen.getByRole('button', { name: 'Save PNG…' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('PNG would be too big')
    expect(saveFile).not.toHaveBeenCalled()
})

test('a plain-string rejection from the save plugin is shown', async () => {
    renderPng.mockResolvedValue(new Blob(['x']))
    saveFile.mockRejectedValue('forbidden path')
    render(ui())
    await userEvent.click(screen.getByRole('button', { name: 'Save PNG…' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('forbidden path')
})

test('both buttons are disabled when not ready', () => {
    render(ui({ ready: false }))
    expect(screen.getByRole('button', { name: 'Save SVG…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save PNG…' })).toBeDisabled()
})

test('buttons are disabled while a save is in flight', async () => {
    saveFile.mockReturnValue(new Promise(() => {}))
    render(ui())
    await userEvent.click(screen.getByRole('button', { name: 'Save SVG…' }))
    expect(screen.getByRole('button', { name: 'Save SVG…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save PNG…' })).toBeDisabled()
})

test('the caption names the version exported', () => {
    const { rerender } = render(ui())
    expect(screen.getByText('Exports the line art.')).toBeVisible()
    rerender(ui({ mode: 'color' }))
    expect(screen.getByText('Exports the color version.')).toBeVisible()
})

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Matrix } from '@xpen/plot'
import { packGeometry } from '@xpen/vector/packed'
import type { ServerInfo } from '../../lib/server'
import { FakeClient, fakePlotter, fakeProfile, fakeStatus } from '../../test/fake-client'
import { resetServerStore, useServer } from '../../state/server'
import { useSettings } from '../../state/settings'
import { remapPens } from './offset-copy'
import { PlotPanel } from './PlotPanel'

const saveFile = vi.hoisted(() => vi.fn())
vi.mock('../../lib/save-file', async (orig) => ({
    ...(await orig<typeof import('../../lib/save-file')>()),
    saveFile,
}))

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: false }
const A4_LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]

/** Where the panel places the frame-local geometry on the sheet. */
const FRAME = { x: 40, y: 90, w: 100, h: 100 }
/** A line between two sheet-mm points, as frame-local packed geometry. */
const line = (x1: number, y1: number, x2: number, y2: number) =>
    packGeometry([{ pen: 1, points: [x1 - FRAME.x, y1 - FRAME.y, x2 - FRAME.x, y2 - FRAME.y] }])
const INSIDE = line(50, 100, 60, 100)

async function setup() {
    const client = new FakeClient()
    client.plottersData = [
        fakePlotter({ calibrations: [{ paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-01-01T00:00:00Z' }] }),
    ]
    client.statusData = { spl450: fakeStatus({ limits: A4_LIMITS, paperMode: 'a4' }) }
    await act(() => useServer.getState().connect(info, client))
    return client
}

const plot = () => userEvent.click(screen.getByRole('button', { name: 'Plot' }))

beforeEach(() => {
    saveFile.mockReset()
    resetServerStore()
    useSettings.setState({ sheet: { preset: 'a4', w: 210, h: 297 }, marginMm: 15 })
})
afterEach(resetServerStore)

test('plots a line inside the frame and sends the job', async () => {
    const client = await setup()
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    expect(screen.getByText('Pen down')).toBeVisible()
    expect(screen.getByText('0.01')).toBeVisible()
    expect(screen.queryByText(/lies outside/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    expect(client.lastJob?.id).toBe('spl450')
    expect(client.lastJob?.job.name).toMatch(/^Grid \d\d:\d\d$/)
    expect(client.lastJob?.job.language).toBe('hpgl')
    expect(await screen.findByText('Sent — follow it on the Jobs screen.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Send to plotter' })).toBeNull()
})

test('in color mode the summary says the line-art version is plotted', async () => {
    await setup()
    render(<PlotPanel toolName="Grid" frame={FRAME} mode="color" geometry={INSIDE} computing={false} error={null} />)
    await plot()
    expect(screen.getByText('Plots the line-art version.')).toBeVisible()
})

test('in line-art mode the summary does not mention the line-art version', async () => {
    await setup()
    render(<PlotPanel toolName="Grid" frame={FRAME} mode="lineArt" geometry={INSIDE} computing={false} error={null} />)
    await plot()
    expect(screen.getByText('Pen down')).toBeVisible()
    expect(screen.queryByText('Plots the line-art version.')).toBeNull()
})

test('says how much line will not be drawn', async () => {
    await setup()
    render(
        <PlotPanel toolName="Grid" frame={FRAME} geometry={line(-50, 100, 50, 100)} computing={false} error={null} />
    )
    await plot()
    expect(screen.getByText(/\d+\.\d mm of line lies outside the plottable area and will not be drawn\./)).toBeVisible()
})

test('geometry entirely outside the plottable area', async () => {
    const client = await setup()
    render(
        <PlotPanel toolName="Grid" frame={FRAME} geometry={line(-90, 100, -50, 100)} computing={false} error={null} />
    )
    await plot()
    expect(screen.getByText('Nothing to plot inside the plottable area.')).toBeVisible()
    expect(client.calls.submitJob).toBeUndefined()
})

test('a send failure is shown and the summary stays open', async () => {
    const client = await setup()
    client.failNext = [new Error('disk full')]
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    await userEvent.click(screen.getByRole('button', { name: 'Send to plotter' }))
    expect(await screen.findByText('disk full')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Send to plotter' })).toBeVisible()
})

test('Cancel closes the summary without sending', async () => {
    const client = await setup()
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Pen down')).toBeNull()
    expect(client.calls.submitJob).toBeUndefined()
})

test('sheet setting that disagrees with the paper disables Plot', async () => {
    await setup()
    useSettings.setState({ sheet: { preset: 'a3', w: 420, h: 297 } })
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    expect(screen.getByRole('button', { name: 'Plot' })).toBeDisabled()
    expect(screen.getByText('The sheet setting (A3) is larger than the loaded A4 paper')).toBeVisible()
})

test('empty geometry says nothing to plot', async () => {
    await setup()
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={packGeometry([])} computing={false} error={null} />)
    expect(screen.getByRole('button', { name: 'Plot' })).toBeDisabled()
    expect(screen.getByText('Nothing to plot')).toBeVisible()
})

test('changing the geometry closes an open summary', async () => {
    await setup()
    const { rerender } = render(
        <PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />
    )
    await plot()
    expect(screen.getByText('Pen down')).toBeVisible()
    rerender(
        <PlotPanel toolName="Grid" frame={FRAME} geometry={line(50, 100, 70, 100)} computing={false} error={null} />
    )
    expect(screen.queryByText('Pen down')).toBeNull()
})

test('moving the frame closes an open summary', async () => {
    await setup()
    const { rerender } = render(
        <PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />
    )
    await plot()
    expect(screen.getByText('Pen down')).toBeVisible()
    rerender(<PlotPanel toolName="Grid" frame={{ ...FRAME, x: 30 }} geometry={INSIDE} computing={false} error={null} />)
    expect(screen.queryByText('Pen down')).toBeNull()
})

test('the preview starting to compute closes an open summary', async () => {
    await setup()
    const { rerender } = render(
        <PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />
    )
    await plot()
    rerender(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={true} error={null} />)
    expect(screen.queryByText('Pen down')).toBeNull()
    expect(screen.getByText('Wait for the preview to finish')).toBeVisible()
})

test('selecting another plotter closes an open summary', async () => {
    await setup()
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    act(() => useServer.setState({ selectedId: 'other' }))
    expect(screen.queryByText('Pen down')).toBeNull()
})

test('Save HPGL saves exactly the payload Send to plotter submits', async () => {
    const client = await setup()
    saveFile.mockResolvedValue({ status: 'saved', name: 'grid.hpgl' })
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    await userEvent.click(screen.getByRole('button', { name: 'Save HPGL…' }))
    expect(saveFile).toHaveBeenCalledTimes(1)
    const req = saveFile.mock.calls[0][0] as { data: string; filter: { extensions: string[] }; suggestedName: string }
    expect(req.filter.extensions).toEqual(['hpgl', 'plt'])
    expect(req.suggestedName).toMatch(/^grid-\d{4}-\d{2}-\d{2}-\d{4}\.hpgl$/)
    expect(await screen.findByText('Saved grid.hpgl')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    expect(req.data).toBe(client.lastJob?.job.payload)
})

test('a cancelled save shows nothing new', async () => {
    await setup()
    saveFile.mockResolvedValue({ status: 'cancelled' })
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    await userEvent.click(screen.getByRole('button', { name: 'Save HPGL…' }))
    await waitFor(() => expect(saveFile).toHaveBeenCalled())
    expect(screen.queryByText(/^Saved /)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
})

test('a failed save is shown in an alert', async () => {
    await setup()
    saveFile.mockRejectedValue('forbidden path')
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} computing={false} error={null} />)
    await plot()
    await userEvent.click(screen.getByRole('button', { name: 'Save HPGL…' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('forbidden path')
})

/** A plotter that changes pens itself, with 8 slots. */
async function setupMultiPen() {
    const client = new FakeClient()
    const profile = fakeProfile()
    client.profilesData = [
        { ...profile, pens: 8, capabilities: { ...profile.capabilities, penSelect: true } } as typeof profile,
    ]
    client.plottersData = [
        fakePlotter({ calibrations: [{ paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-01-01T00:00:00Z' }] }),
    ]
    client.statusData = { spl450: fakeStatus({ limits: A4_LIMITS, paperMode: 'a4' }) }
    await act(() => useServer.getState().connect(info, client))
    return client
}

test('with an offset copy on other pens, sends one job that selects both pens', async () => {
    const client = await setupMultiPen()
    const copy = remapPens(line(52, 102, 62, 101), { 1: 3 })
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} copies={[copy]} computing={false} error={null} />)
    await userEvent.click(screen.getByRole('button', { name: 'Plot original + offset copy' }))
    expect(screen.getByText('Pen 1')).toBeVisible()
    expect(screen.getByText('Pen 3')).toBeVisible()
    expect(screen.queryByText(/Step 1 of 2/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    expect(client.lastJob?.job.name).toMatch(/^Grid \d\d:\d\d$/)
    const payload = client.lastJob?.job.payload ?? ''
    expect(payload).toContain('SP1;')
    expect(payload).toContain('SP3;')
    expect(await screen.findByText('Sent — follow it on the Jobs screen.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Send offset copy' })).toBeNull()
})

test('with two offset copies, sends one job: copy 2, then copy 1, then the original, whatever their pen slots', async () => {
    const client = await setupMultiPen()
    const first = remapPens(line(52, 102, 62, 101), { 1: 5 })
    const second = remapPens(line(53, 103, 63, 102), { 1: 3 })
    render(
        <PlotPanel
            toolName="Grid"
            frame={FRAME}
            geometry={INSIDE}
            copies={[first, second]}
            computing={false}
            error={null}
        />
    )
    await userEvent.click(screen.getByRole('button', { name: 'Plot original + 2 offset copies' }))
    expect(screen.getByText('Pen 5')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    const payload = client.lastJob?.job.payload ?? ''
    const at = ['SP3;', 'SP5;', 'SP1;'].map((sp) => payload.indexOf(sp))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
})

test('a copy pen equal to an original pen still plots in one job', async () => {
    const client = await setupMultiPen()
    const copy = remapPens(line(52, 102, 62, 101), { 1: 1 })
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} copies={[copy]} computing={false} error={null} />)
    await userEvent.click(screen.getByRole('button', { name: 'Plot original + offset copy' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    expect(client.lastJob?.job.payload).toContain('SP1;')
    expect(client.lastJob?.job.payload).not.toContain('SP3;')
})

test('Plot is blocked when the plot uses several pens and the plotter cannot change pens', async () => {
    await setup()
    const copy = remapPens(line(52, 102, 62, 101), { 1: 3 })
    render(<PlotPanel toolName="Grid" frame={FRAME} geometry={INSIDE} copies={[copy]} computing={false} error={null} />)
    expect(screen.getByRole('button', { name: 'Plot original + offset copy' })).toBeDisabled()
    expect(screen.getByText('This plotter cannot change pens: use one pen')).toBeVisible()
})

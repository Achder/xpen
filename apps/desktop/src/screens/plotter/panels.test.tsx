import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ApiRequestError, type PlotterProfile } from '@xpen/api-client'
import type { ServerInfo } from '../../lib/server'
import { FakeClient, fakePlotter, fakeProfile, fakeStatus } from '../../test/fake-client'
import { resetServerStore, useServer } from '../../state/server'
import { PlotterSelect } from '../../shell/PlotterSelect'
import { ConnectionPanel } from './ConnectionPanel'
import { SettingsPanel } from './SettingsPanel'

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: false }
const BUSY = 'The plotter is busy (a job is running). Try again when it finishes.'

function withSpeed(): PlotterProfile {
    return { ...fakeProfile(), speed: { command: 'VS', min: 1, max: 40, unit: 'cm/s', default: null } }
}

async function setup(client = new FakeClient()) {
    await act(() => useServer.getState().connect(info, client))
    return client
}

beforeEach(resetServerStore)
afterEach(resetServerStore)

test('probe shows identity and limits', async () => {
    const client = await setup()
    client.controlResponse = {
        type: 'probed',
        identity: '7475A',
        limits: { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 },
        paperMode: 'a4',
    }
    render(<ConnectionPanel />)
    await userEvent.click(screen.getByRole('button', { name: 'Probe' }))
    expect(client.lastControl?.req).toEqual({ type: 'probe' })
    expect(await screen.findByText('7475A')).toBeVisible()
    expect(screen.getByText('0,0 – 11080,7720')).toBeVisible()
})

test('unknown paper mode is explained', async () => {
    const client = new FakeClient()
    client.statusData = {
        spl450: fakeStatus({ identity: 'X', limits: { xmin: 0, ymin: 0, xmax: 1, ymax: 1 }, paperMode: null }),
    }
    await setup(client)
    render(<ConnectionPanel />)
    expect(screen.getByText("Unknown paper mode (limits don't match the profile)")).toBeVisible()
})

test('probe failure shows a readable message', async () => {
    const client = await setup()
    render(<ConnectionPanel />)
    await waitFor(() => expect(client.calls.ports).toBe(1))
    client.failNext = [new ApiRequestError(500, 'serial', 'Port busy: /dev/cu.usbserial-A22JE3ZT')]
    await userEvent.click(screen.getByRole('button', { name: 'Probe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Port busy: /dev/cu.usbserial-A22JE3ZT')
})

test('choosing simulated saves the connection', async () => {
    const client = await setup()
    render(<ConnectionPanel />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Port' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Simulated' }))
    await waitFor(() => expect(client.plottersData[0].connection).toEqual({ kind: 'simulated' }))
})

test('port list failure shows an error', async () => {
    const client = new FakeClient()
    await act(() => useServer.getState().connect(info, client))
    client.failNext = [new ApiRequestError(500, 'serial', 'Cannot list ports')]
    render(<ConnectionPanel />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot list ports')
})

test('save while busy shows the busy message', async () => {
    const client = await setup()
    render(<SettingsPanel />)
    client.failNext = [new ApiRequestError(409, 'busy', 'busy')]
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(BUSY)
})

test('speed out of range blocks save', async () => {
    const client = new FakeClient()
    client.profilesData = [withSpeed()]
    await setup(client)
    render(<SettingsPanel />)
    const speed = screen.getByLabelText(/Default speed/)
    await userEvent.type(speed, '50')
    expect(screen.getByText('Between 1 and 40 cm/s')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(client.calls.updatePlotter).toBeUndefined()

    await userEvent.clear(speed)
    await userEvent.type(speed, '12')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(client.plottersData[0].defaultSpeed).toBe(12))
})

test('speed field hidden when the profile cannot set speed', async () => {
    await setup()
    render(<SettingsPanel />)
    expect(screen.queryByLabelText(/Default speed/)).toBeNull()
})

test('saving keeps defaultSpeed when the profile cannot set speed', async () => {
    const client = new FakeClient()
    client.plottersData = [fakePlotter({ defaultSpeed: 12 })]
    await setup(client)
    render(<SettingsPanel />)
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Renamed')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(client.plottersData[0].name).toBe('Renamed'))
    expect(client.plottersData[0].defaultSpeed).toBe(12)
})

test('delete asks for confirmation', async () => {
    const client = await setup()
    render(<SettingsPanel />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete plotter' }))
    expect(client.calls.deletePlotter).toBeUndefined()
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(client.plottersData).toHaveLength(0))
})

test('add plotter creates a unique slug id and selects it', async () => {
    const client = new FakeClient()
    client.plottersData = [fakePlotter({ id: 'spl-450' })]
    client.statusData = { 'spl-450': fakeStatus({ plotterId: 'spl-450' }) }
    await setup(client)
    render(<PlotterSelect />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Plotter' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Add plotter…' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'SPL-450+')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add plotter' }))
    await waitFor(() => expect(client.plottersData.map((p) => p.id)).toEqual(['spl-450', 'spl-450-2']))
    await waitFor(() => expect(useServer.getState().selectedId).toBe('spl-450-2'))
    expect(screen.queryByRole('dialog')).toBeNull()
})

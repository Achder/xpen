import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Matrix } from '@xpen/plot'
import type { ServerInfo } from '../../lib/server'
import { FakeClient, fakePlotter, fakeProfile, fakeStatus } from '../../test/fake-client'
import { resetServerStore, useServer } from '../../state/server'
import { useSettings } from '../../state/settings'
import { PlotterCanvas } from './PlotterCanvas'

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: false }
const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]
const LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }

async function setup(client: FakeClient) {
    await act(() => useServer.getState().connect(info, client))
}

function a4Client(paperMode: string | null) {
    const client = new FakeClient()
    client.profilesData = [
        {
            ...fakeProfile(),
            paperModes: [
                { id: 'a4', name: 'A4', limits: LIMITS },
                { id: 'a3', name: 'A3', limits: LIMITS },
            ],
        },
    ]
    client.plottersData = [
        fakePlotter({ calibrations: [{ paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-01-01T00:00:00Z' }] }),
    ]
    client.statusData = {
        spl450: fakeStatus({ limits: LIMITS, paperMode, position: { x: 1000, y: 1000, penDown: false } }),
    }
    return client
}

const initialSettings = useSettings.getInitialState()
beforeEach(() => {
    resetServerStore()
    useSettings.setState(initialSettings, true)
})
afterEach(resetServerStore)

test('draws the sheet when calibrated for the loaded paper', async () => {
    await setup(a4Client('a4'))
    render(<PlotterCanvas targets={[[10080, 1000]]} />)
    expect(screen.getByText('Sheet · A4 210 × 297 mm')).toBeVisible()
    expect(screen.getByTestId('paper')).toBeInTheDocument()
    expect(screen.getByTestId('pen')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
})

test('warns when the sheet setting does not match the loaded paper', async () => {
    await setup(a4Client('a4'))
    render(<PlotterCanvas />)
    expect(screen.queryByText(/Sheet setting is larger than/)).toBeNull()
    act(() => {
        useSettings.getState().setSheetPreset('a3')
    })
    expect(screen.getByText('Sheet · A3 420 × 297 mm')).toBeVisible()
    expect(screen.getByText('Sheet setting is larger than the loaded A4 paper')).toBeVisible()
})

test('says Not calibrated for A3 when only an A4 calibration exists', async () => {
    await setup(a4Client('a3'))
    render(<PlotterCanvas />)
    expect(screen.getByText('Not calibrated for A3')).toBeVisible()
    expect(screen.queryByTestId('paper')).toBeNull()
})

test('device frame caption when the paper mode is unknown', async () => {
    await setup(a4Client(null))
    render(<PlotterCanvas />)
    expect(screen.getByText('Device frame (not calibrated)')).toBeVisible()
})

test('a calibration prop overrides the stored one', async () => {
    await setup(a4Client('a3'))
    render(<PlotterCanvas calibration={A4_MATRIX} />)
    expect(screen.getByText('Sheet · A4 210 × 297 mm')).toBeVisible()
})

test('asks to probe when limits are unknown', async () => {
    await setup(new FakeClient())
    render(<PlotterCanvas />)
    expect(screen.getByText('Probe the plotter to see its drawing area')).toBeVisible()
})

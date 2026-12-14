import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { ServerInfo } from '../lib/server'
import { ApiRequestError } from '@xpen/api-client'
import { FakeClient, fakeJob, fakePlotter, fakeStatus } from '../test/fake-client'
import { resetServerStore, useServer } from '../state/server'
import { StatusBar } from './StatusBar'

const info: ServerInfo = { url: 'http://127.0.0.1:7475', embedded: true, simulate: true }

beforeEach(resetServerStore)
afterEach(resetServerStore)

test('status bar shows plotter, identity, paper mode and job progress', async () => {
    const client = new FakeClient()
    client.plottersData = [fakePlotter({ name: 'SPL-450+' })]
    client.statusData = { spl450: fakeStatus({ identity: '7475A', portOpen: true, paperMode: 'a4' }) }
    client.jobsData = {
        spl450: [
            fakeJob({
                name: 'Poster',
                state: 'drawing',
                bytes: 100,
                bytesSent: 72,
                stats: { penDownMm: 1, penUpMm: 1, segments: 1, estimatedSeconds: 600 },
            }),
        ],
    }
    await act(() => useServer.getState().connect(info, client))
    render(<StatusBar server={info} />)
    expect(screen.getByText('Server online')).toBeVisible()
    expect(screen.getByText(/embedded · simulated/)).toBeVisible()
    expect(screen.getByText('SPL-450+')).toBeVisible()
    expect(screen.getByText('7475A · A4 · port open')).toBeVisible()
    expect(screen.getByText('Poster')).toBeVisible()
    expect(screen.getByText('72%')).toBeVisible()
    expect(screen.getByText(/3m/)).toBeVisible() // ceil(600 * 0.28 / 60)

    act(() =>
        client.emit({
            type: 'progress',
            plotterId: 'spl450',
            jobId: 'j1',
            bytesSent: 90,
            bytesTotal: 100,
            bufferFree: 0,
        })
    )
    expect(screen.getByText('90%')).toBeVisible()
})

test('status bar exposes the last plotter error', async () => {
    const client = new FakeClient()
    client.statusData = { spl450: fakeStatus({ lastError: 'Pen stalled' }) }
    await act(() => useServer.getState().connect(info, client))
    render(<StatusBar server={info} />)
    expect(screen.getByRole('img', { name: 'Pen stalled' })).toBeVisible()
})

test('status bar says Server offline when the store is offline', async () => {
    const client = new FakeClient()
    client.down = true
    await act(() => useServer.getState().connect(info, client))
    render(<StatusBar server={info} />)
    expect(screen.getByText('Server offline')).toBeVisible()
})

test('status bar shows why the embedded server failed to start', async () => {
    const failed: ServerInfo = { url: 'http://127.0.0.1:7475', embedded: false, simulate: false, error: 'port in use' }
    const client = new FakeClient()
    client.down = true
    await act(() => useServer.getState().connect(failed, client))
    render(<StatusBar server={failed} />)
    expect(screen.getByText('Server offline — port in use')).toBeVisible()
})

test('status bar shows the host when attached to an external server', async () => {
    const attached: ServerInfo = { url: 'http://pi.local:7475', embedded: false, simulate: false }
    await act(() => useServer.getState().connect(attached, new FakeClient()))
    render(<StatusBar server={attached} />)
    expect(screen.getByText('pi.local:7475')).toBeVisible()
})

test('Cancel job cancels the running job; a failure is shown in the bar', async () => {
    const client = new FakeClient()
    client.jobsData = { spl450: [fakeJob({ id: 'job-7', name: 'Poster', state: 'sending' })] }
    await act(() => useServer.getState().connect(info, client))
    render(<StatusBar server={info} />)

    client.failNext = [new ApiRequestError(500, 'internal', 'Port write failed')]
    await userEvent.click(screen.getByRole('button', { name: 'Cancel job' }))
    expect(await screen.findByText('Port write failed')).toBeVisible()

    await userEvent.click(screen.getByRole('button', { name: 'Cancel job' }))
    await waitFor(() => expect(client.calls.cancelJob).toBe(2))
    expect(client.lastCancel).toEqual({ id: 'spl450', jobId: 'job-7' })
    expect(screen.queryByText('Port write failed')).toBeNull()
})

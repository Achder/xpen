import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FakeClient, fakeJob } from '../../test/fake-client'
import { resetServerStore, useServer } from '../../state/server'
import { JobsScreen } from './JobsScreen'

const info = { url: 'http://fake', embedded: false, simulate: true }
let client: FakeClient

beforeEach(() => {
    client = new FakeClient()
})
afterEach(() => {
    resetServerStore()
    vi.useRealTimers()
})

async function show(jobs = client.jobsData.spl450 ?? []) {
    client.jobsData = { spl450: jobs }
    await act(async () => {
        await useServer.getState().connect(info, client)
    })
    render(<JobsScreen />)
}

test('shows the active job with live progress', async () => {
    await show([
        fakeJob({
            id: 'a',
            name: 'Cat',
            state: 'sending',
            bytes: 1000,
            bytesSent: 100,
            startedAt: new Date().toISOString(),
        }),
    ])
    act(() =>
        client.emit({
            type: 'progress',
            plotterId: 'spl450',
            jobId: 'a',
            bytesSent: 400,
            bytesTotal: 1000,
            bufferFree: 1,
        })
    )
    const bar = screen.getByRole('progressbar')
    expect(bar).toHaveAttribute('aria-valuenow', '40')
    expect(screen.getByText('Cat')).toBeVisible()
    expect(screen.getByText('Sending')).toBeVisible()
    expect(screen.getByText('0.4 of 1.0 KB')).toBeVisible()
})

test('shows the time left from the estimate', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date('2026-01-01T10:01:00Z'))
    await show([
        fakeJob({
            id: 'a',
            state: 'drawing',
            startedAt: '2026-01-01T10:00:00Z',
            stats: { penDownMm: 1, penUpMm: 1, segments: 1, estimatedSeconds: 300 },
        }),
    ])
    expect(screen.getByText('about 4 min left')).toBeVisible()
    act(() => {
        vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByText('about 3 min left')).toBeVisible()
})

test('cancelling the active job asks first', async () => {
    await show([fakeJob({ id: 'a', name: 'Cat', state: 'drawing' })])
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Cancel “Cat”?')).toBeVisible()
    expect(client.lastCancel).toBeNull()
    const dialog = screen.getByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel job' }))
    expect(client.lastCancel).toEqual({ id: 'spl450', jobId: 'a' })
})

test('cancelling a queued job does not ask', async () => {
    await show([fakeJob({ id: 'q', name: 'Dog', state: 'queued' })])
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(client.lastCancel).toEqual({ id: 'spl450', jobId: 'q' })
})

test('history shows results and failure reasons', async () => {
    await show([
        fakeJob({
            id: 'd',
            name: 'A',
            state: 'done',
            createdAt: '2026-01-01T10:00:00Z',
            startedAt: '2026-01-01T10:00:00Z',
            finishedAt: '2026-01-01T10:02:00Z',
        }),
        fakeJob({
            id: 'f',
            name: 'B',
            state: 'failed',
            error: 'Port closed',
            createdAt: '2026-01-01T09:00:00Z',
            finishedAt: '2026-01-01T09:01:00Z',
        }),
        fakeJob({
            id: 'c',
            name: 'C',
            state: 'cancelled',
            createdAt: '2026-01-01T08:00:00Z',
            finishedAt: '2026-01-01T08:01:00Z',
        }),
    ])
    expect(screen.getByText('Done')).toBeVisible()
    expect(screen.getByText('Failed')).toBeVisible()
    expect(screen.getByText('Port closed')).toBeVisible()
    expect(screen.getByText('Cancelled')).toBeVisible()
})

test('empty states', async () => {
    await show([])
    expect(screen.getByText('No jobs yet. Plot something from the Studio.')).toBeVisible()
})

test('offline', async () => {
    await show([])
    act(() => useServer.setState({ connection: 'offline' }))
    expect(screen.getByText('The print server is offline.')).toBeVisible()
})

test('no plotters', () => {
    render(<JobsScreen />)
    expect(screen.getByText('Add a plotter on the Plotter screen.')).toBeVisible()
})

test('a rejected cancel shows the error', async () => {
    await show([fakeJob({ id: 'q', state: 'queued' })])
    client.failNext = [new Error('nope')]
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nope')
})

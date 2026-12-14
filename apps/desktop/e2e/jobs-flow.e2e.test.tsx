// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, inject, test } from 'vitest'
import { createApiClient, type WebSocketCtor } from '@xpen/api-client'
import { App } from '../src/App'
import type { ServerInfo } from '../src/lib/server'
import { upsertCalibration } from '../src/screens/plotter/calibration/wizard'
import { resetServerStore } from '../src/state/server'
import { resetStudioStore } from '../src/state/studio'

const PLOTTER_ID = 'spl450'
const A4_MATRIX = [0, -40, 40, 0, -400, 8880] as const
const JOB_TIMEOUT = { timeout: 60_000 }

let restore: (() => Promise<unknown>) | null = null

afterEach(async () => {
    resetServerStore()
    resetStudioStore()
    // The seeded calibration is shared server state, and the pen may be away from home.
    await restore?.()
    restore = null
})

/** The status bar is the row holding the connection label. */
function statusBar(): HTMLElement {
    const bar = screen.getByText('Server online').closest<HTMLElement>('.font-mono')
    if (!bar) throw new Error('status bar not found')
    return bar
}

test('queue, cancel and finish jobs against the simulated plotter', async () => {
    const baseUrl = inject('baseUrl')
    const client = createApiClient({
        baseUrl,
        fetch: globalThis.fetch,
        WebSocket: globalThis.WebSocket as unknown as WebSocketCtor,
    })
    const server: ServerInfo = { url: baseUrl, embedded: false, simulate: true }
    const user = userEvent.setup()

    const instance = (await client.plotters()).find((p) => p.id === PLOTTER_ID)
    if (!instance) throw new Error(`plotter ${PLOTTER_ID} not seeded`)
    restore = async () => {
        await client.control(PLOTTER_ID, { type: 'home' })
        await client.updatePlotter(instance)
    }
    await client.updatePlotter(upsertCalibration(instance, 'a4', [...A4_MATRIX], new Date()))

    render(<App server={server} client={client} />)
    await screen.findByText('Server online', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Probe' }))
    await waitFor(() => expect(statusBar()).toHaveTextContent('7475A · A4'))

    // 1. A long job and a short one, submitted straight through the API.
    const long = `IN;${'PU0,0;PD400,400;'.repeat(300)}PU0,0;`
    await client.submitJob(PLOTTER_ID, { name: 'E2E first', language: 'hpgl', payload: long, stats: null })
    await client.submitJob(PLOTTER_ID, {
        name: 'E2E second',
        language: 'hpgl',
        payload: 'IN;PU0,0;PD100,100;PU0,0;',
        stats: null,
    })

    // 2. The Jobs screen shows the first plotting with progress and the second queued.
    await user.click(screen.getByRole('button', { name: 'Jobs' }))
    const nowPanel = await screen.findByRole('region', { name: 'Now plotting' }, JOB_TIMEOUT)
    await within(nowPanel).findByText('E2E first')
    expect(within(nowPanel).getByRole('progressbar')).toBeInTheDocument()
    const queuedPanel = await screen.findByRole('region', { name: 'Queued' })
    await within(queuedPanel).findByText('E2E second')

    // 3. Cancelling the queued job needs no confirmation and moves it to History as Cancelled.
    await user.click(within(queuedPanel).getByRole('button', { name: 'Cancel' }))
    const historyPanel = await screen.findByRole('region', { name: 'History' })
    await waitFor(() => {
        const row = within(historyPanel).getByText('E2E second').closest('tr')
        expect(row).toHaveTextContent('Cancelled')
    })

    // 4. The first job runs to completion.
    await waitFor(() => {
        const row = within(historyPanel).getByText('E2E first').closest('tr')
        expect(row).toHaveTextContent('Done')
    }, JOB_TIMEOUT)
})

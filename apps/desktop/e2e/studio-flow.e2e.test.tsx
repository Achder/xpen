// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, inject, test } from 'vitest'
import { createApiClient, type ApiClient, type Job, type WebSocketCtor } from '@xpen/api-client'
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
    // The seeded calibration is shared server state: put the plotter back as it was.
    await restore?.()
    restore = null
})

/** The status bar is the row holding the connection label. */
function statusBar(): HTMLElement {
    const bar = screen.getByText('Server online').closest<HTMLElement>('.font-mono')
    if (!bar) throw new Error('status bar not found')
    return bar
}

/**
 * Clicks Plot once it is enabled: after a change the preview shows a draft (Plot disabled) until the full-quality
 * result arrives.
 */
async function clickPlot(user: ReturnType<typeof userEvent.setup>) {
    const plot = () => screen.getByRole('button', { name: 'Plot' })
    await waitFor(() => expect(plot()).toBeEnabled(), JOB_TIMEOUT)
    await user.click(plot())
}

/** Waits until `count` jobs beyond those in `before` exist and all of them are done. */
async function newJobsDone(client: ApiClient, before: Set<string>, count: number): Promise<Job[]> {
    let latest: Job[] = []
    await waitFor(
        async () => {
            latest = (await client.jobs(PLOTTER_ID)).filter((j) => !before.has(j.id))
            expect(latest).toHaveLength(count)
            expect(latest.every((j) => j.state === 'done')).toBe(true)
        },
        { ...JOB_TIMEOUT, interval: 250 }
    )
    return latest
}

test('studio grid and import plots against the simulated plotter', async () => {
    const baseUrl = inject('baseUrl')
    const client = createApiClient({
        baseUrl,
        fetch: globalThis.fetch,
        WebSocket: globalThis.WebSocket as unknown as WebSocketCtor,
    })
    const server: ServerInfo = { url: baseUrl, embedded: false, simulate: true }
    const user = userEvent.setup()

    // Jobs from other test files share this server.
    const before = new Set((await client.jobs(PLOTTER_ID)).map((j) => j.id))

    // 1. The server holds the A4 calibration, as after the wizard.
    const instance = (await client.plotters()).find((p) => p.id === PLOTTER_ID)
    if (!instance) throw new Error(`plotter ${PLOTTER_ID} not seeded`)
    restore = () => client.updatePlotter(instance)
    await client.updatePlotter(upsertCalibration(instance, 'a4', [...A4_MATRIX], new Date()))

    // 2. Probe: the plotter reports its identity and paper mode.
    render(<App server={server} client={client} />)
    await screen.findByText('Server online', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Probe' }))
    await waitFor(() => expect(statusBar()).toHaveTextContent('7475A · A4'))

    // 3. Studio opens on the Grid tool.
    await user.click(screen.getByRole('button', { name: 'Studio' }))
    expect(screen.getByRole('combobox', { name: 'Template' })).toHaveTextContent('Grid')

    // 4. A small grid keeps the job short.
    fireEvent.input(screen.getByRole('slider', { name: 'x - Shapes' }), { target: { value: '10' } })
    fireEvent.input(screen.getByRole('slider', { name: 'y - Shapes' }), { target: { value: '10' } })

    // 5. Plot, confirm the summary, send, and wait for the job to finish.
    await clickPlot(user)
    await screen.findByText('Pen down', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await screen.findByText('Sent — follow it on the Jobs screen.')
    // While it runs the status bar shows the job's name and progress.
    await within(statusBar()).findByRole('progressbar', { name: 'Job progress' }, JOB_TIMEOUT)
    expect(statusBar()).toHaveTextContent(/Grid/)
    await newJobsDone(client, before, 1)

    // 6. Import the 100 mm square at actual size.
    await user.click(screen.getByRole('combobox', { name: 'Template' }))
    await user.click(await screen.findByRole('option', { name: 'Import' }))
    const input = document.querySelector<HTMLInputElement>('input[type=file]')
    if (!input) throw new Error('file input not found')
    const svg = readFileSync(resolve(process.cwd(), 'e2e/fixtures/square-100mm.svg'), 'utf8')
    await user.upload(input, new File([svg], 'square-100mm.svg', { type: 'image/svg+xml' }))
    await screen.findByText('square-100mm.svg')
    await user.click(screen.getByRole('radio', { name: 'Actual size' }))

    // 7. Plot and send; the pen travels the square's perimeter.
    await clickPlot(user)
    await screen.findByText('Pen down', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await screen.findByText('Sent — follow it on the Jobs screen.')
    const all = await newJobsDone(client, before, 2)
    const second = all.reduce((a, b) => (a.createdAt > b.createdAt ? a : b))
    expect(second.stats?.penDownMm).toBeGreaterThanOrEqual(399)
    expect(second.stats?.penDownMm).toBeLessThanOrEqual(401)
})

test('studio Wordy line art and Swirly plot against the simulated plotter', async () => {
    const baseUrl = inject('baseUrl')
    const client = createApiClient({
        baseUrl,
        fetch: globalThis.fetch,
        WebSocket: globalThis.WebSocket as unknown as WebSocketCtor,
    })
    const server: ServerInfo = { url: baseUrl, embedded: false, simulate: true }
    const user = userEvent.setup()
    const before = new Set((await client.jobs(PLOTTER_ID)).map((j) => j.id))

    const instance = (await client.plotters()).find((p) => p.id === PLOTTER_ID)
    if (!instance) throw new Error(`plotter ${PLOTTER_ID} not seeded`)
    // The plots leave the pen away from home, and the plotter flow test reads the position first: home it again.
    restore = async () => {
        await client.control(PLOTTER_ID, { type: 'home' })
        await client.updatePlotter(instance)
    }
    await client.updatePlotter(upsertCalibration(instance, 'a4', [...A4_MATRIX], new Date()))

    render(<App server={server} client={client} />)
    await screen.findByText('Server online', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Probe' }))
    await waitFor(() => expect(statusBar()).toHaveTextContent('7475A · A4'))
    await user.click(screen.getByRole('button', { name: 'Studio' }))

    // Wordy in Hershey Sans line art.
    await user.click(screen.getByRole('combobox', { name: 'Template' }))
    await user.click(await screen.findByRole('option', { name: 'Wordy' }))
    await user.click(screen.getByRole('radio', { name: 'Line art' }))
    await user.click(await screen.findByRole('combobox', { name: 'Line Font' }))
    await user.click(await screen.findByRole('option', { name: 'Hershey Sans' }))
    await clickPlot(user)
    await screen.findByText('Pen down', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await screen.findByText('Sent — follow it on the Jobs screen.')
    const first = await newJobsDone(client, before, 1)
    expect(first[0].name).toMatch(/^Wordy/)
    expect(first[0].stats?.penDownMm).toBeGreaterThan(0)

    // Then Swirly (line art stays selected).
    await user.click(screen.getByRole('combobox', { name: 'Template' }))
    await user.click(await screen.findByRole('option', { name: 'Swirly' }))
    await user.click(screen.getByRole('radio', { name: 'Line art' }))
    // Few, small swirls keep the job short: the simulated plotter takes 400 bytes of HPGL per second.
    fireEvent.input(screen.getByRole('slider', { name: 'Stride' }), { target: { value: '1' } })
    fireEvent.input(screen.getByRole('slider', { name: 'Radius X' }), { target: { value: '0.1' } })
    fireEvent.input(screen.getByRole('slider', { name: 'Radius Y' }), { target: { value: '0.05' } })
    await clickPlot(user)
    await screen.findByText('Pen down', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await screen.findByText('Sent — follow it on the Jobs screen.')
    const all = await newJobsDone(client, before, 2)
    const second = all.reduce((a, b) => (a.createdAt > b.createdAt ? a : b))
    expect(second.name).toMatch(/^Swirly/)
    expect(second.stats?.penDownMm).toBeGreaterThan(0)
})

// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, expect, inject, test } from 'vitest'
import { createApiClient, type ApiClient, type Job, type WebSocketCtor } from '@xpen/api-client'
import { App } from '../src/App'
import type { ServerInfo } from '../src/lib/server'
import { upsertCalibration } from '../src/screens/plotter/calibration/wizard'
import { resetServerStore } from '../src/state/server'
import { resetPresetsStore } from '../src/state/presets'
import { resetStudioStore, useStudio } from '../src/state/studio'
import { resetTemplatesStore } from '../src/state/templates'

const PLOTTER_ID = 'spl450'
const A4_MATRIX = [0, -40, 40, 0, -400, 8880] as const
const JOB_TIMEOUT = { timeout: 60_000 }

// The flow library of the node editor needs these two browser APIs, which jsdom lacks (as in its testing guide).
const shimmed: string[] = []
beforeAll(() => {
    const g = globalThis as Record<string, unknown>
    if (!g.ResizeObserver) {
        g.ResizeObserver = class {
            constructor(private callback: ResizeObserverCallback) {}
            observe(target: Element) {
                setTimeout(
                    () => this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver),
                    0
                )
            }
            unobserve() {}
            disconnect() {}
        }
        shimmed.push('ResizeObserver')
    }
    if (!g.DOMMatrixReadOnly) {
        g.DOMMatrixReadOnly = class {
            m22: number
            constructor(transform?: string) {
                this.m22 = Number(transform?.match(/scale\(([\d.]+)/)?.[1] ?? 1)
            }
        }
        shimmed.push('DOMMatrixReadOnly')
    }
})
afterAll(() => {
    for (const name of shimmed) delete (globalThis as Record<string, unknown>)[name]
})

let restore: (() => Promise<unknown>) | null = null

afterEach(async () => {
    resetServerStore()
    resetStudioStore()
    resetPresetsStore()
    resetTemplatesStore()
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

test('studio node editor: add a Merge node, save and apply a preset, then plot Swirly', async () => {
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

    // Swirly in line art, few small swirls (see the flow above).
    await user.click(screen.getByRole('combobox', { name: 'Template' }))
    await user.click(await screen.findByRole('option', { name: 'Swirly' }))
    await user.click(screen.getByRole('radio', { name: 'Line art' }))
    fireEvent.input(screen.getByRole('slider', { name: 'Stride' }), { target: { value: '1' } })
    fireEvent.input(screen.getByRole('slider', { name: 'Radius X' }), { target: { value: '0.1' } })
    fireEvent.input(screen.getByRole('slider', { name: 'Radius Y' }), { target: { value: '0.05' } })
    const rotation = () =>
        useStudio.getState().graphs.swirly.nodes.find((n) => n.type === 'swirly-rings')?.params.rotation

    // Open the editor and add a Merge node.
    await user.click(screen.getByRole('button', { name: 'Nodes' }))
    await screen.findByRole('region', { name: 'Nodes' }, JOB_TIMEOUT)
    await user.click(await screen.findByRole('button', { name: 'Add node' }, JOB_TIMEOUT))
    await user.type(screen.getByRole('textbox', { name: 'Search nodes' }), 'mer{Enter}')
    expect(useStudio.getState().graphs.swirly.nodes.find((n) => n.id === 'n1')?.type).toBe('merge')

    // Save a preset, change a value, apply the preset: the value and the Merge node are back.
    await user.click(screen.getByRole('button', { name: 'Save as…' }))
    await user.type(screen.getByLabelText('Preset name'), 'with merge')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const saved = rotation()
    expect(saved).toBeDefined()
    expect(saved).not.toBe(300)
    useStudio.getState().setParam('swirly', 'rotation', 300)
    expect(rotation()).toBe(300)
    // Only the preset can bring the Merge node back.
    useStudio.getState().removeElements('swirly', ['n1'], [])
    expect(useStudio.getState().graphs.swirly.nodes.some((n) => n.type === 'merge')).toBe(false)
    await user.click(screen.getByRole('combobox', { name: 'Preset' }))
    await user.click(await screen.findByRole('option', { name: 'with merge' }))
    expect(rotation()).toBe(saved)
    expect(useStudio.getState().graphs.swirly.nodes.find((n) => n.id === 'n1')?.type).toBe('merge')

    // Plot as the flow above does.
    await clickPlot(user)
    await screen.findByText('Pen down', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Send to plotter' }))
    await screen.findByText('Sent — follow it on the Jobs screen.')
    const all = await newJobsDone(client, before, 1)
    expect(all[0].name).toMatch(/^Swirly/)
    expect(all[0].stats?.penDownMm).toBeGreaterThan(0)
})

// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, inject, test } from 'vitest'
import { createApiClient, type PlotterInstance, type WebSocketCtor } from '@xpen/api-client'
import { App } from '../src/App'
import type { ServerInfo } from '../src/lib/server'
import { resetServerStore } from '../src/state/server'

const PLOTTER_ID = 'spl450'
const MEASUREMENTS = ['197', '35', '197', '262', '54', '35']
const A4_MATRIX = [0, -40, 40, 0, -400, 8880]
const FIELDS = [1, 2, 3].flatMap((n) => [`Cross ${n} from left`, `Cross ${n} from bottom`])
const JOB_TIMEOUT = { timeout: 60_000 }

afterEach(resetServerStore)

/** The status bar is the row holding the connection label. */
function statusBar(): HTMLElement {
    const bar = screen.getByText('Server online').closest<HTMLElement>('.font-mono')
    if (!bar) throw new Error('status bar not found')
    return bar
}

/** Device position readout as numbers. */
function devicePosition(): { x: number; y: number } {
    const value = screen.getByText('Device position').nextElementSibling?.textContent ?? ''
    const [x, y] = value.split(',').map((s) => Number(s.trim()))
    return { x, y }
}

test('probe, jog, calibrate and verify against the simulated plotter', async () => {
    const baseUrl = inject('baseUrl')
    const client = createApiClient({
        baseUrl,
        fetch: globalThis.fetch,
        WebSocket: globalThis.WebSocket as unknown as WebSocketCtor,
    })
    const server: ServerInfo = { url: baseUrl, embedded: false, simulate: true }
    const user = userEvent.setup()
    render(<App server={server} client={client} />)

    // 1. Status bar: server online and the seeded plotter.
    await screen.findByText('Server online', {}, JOB_TIMEOUT)
    expect(await within(statusBar()).findByText('SPL-450+')).toBeVisible()

    // 2. Probe: identity and paper mode.
    await user.click(screen.getByRole('button', { name: 'Probe' }))
    expect(await screen.findByText('7475A')).toBeVisible()
    await waitFor(() => expect(statusBar()).toHaveTextContent('7475A · A4'))

    // 3. Jog right 10 mm in device axes: +400 units at 40 units/mm. A probe does not read the
    //    position, so Home first gives the readout a known starting point.
    await user.click(screen.getByRole('button', { name: 'Home' }))
    // Home goes to the A4 limits' xmin/ymin, both 0 in the simulator.
    await waitFor(() => expect(devicePosition()).toEqual({ x: 0, y: 0 }))
    const before = devicePosition()
    await user.click(screen.getByRole('radio', { name: '10' }))
    await user.click(screen.getByRole('button', { name: 'Jog right' }))
    await waitFor(() => expect(devicePosition()).toEqual({ x: before.x + 400, y: before.y }))

    // 4. Calibrate: probe, plot the crosses and wait for the job to finish.
    await user.click(screen.getByRole('button', { name: 'Calibrate' }))
    await user.click(screen.getByRole('button', { name: 'Probe plotter' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Plot crosses' }))
    await screen.findByText('Crosses: done.', {}, JOB_TIMEOUT)
    await user.click(screen.getByRole('button', { name: 'Next' }))

    // 5. Measure, solve, save; the server now holds the A4 calibration.
    for (const [i, label] of FIELDS.entries()) await user.type(screen.getByLabelText(label), MEASUREMENTS[i])
    await user.click(screen.getByRole('button', { name: 'Solve' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('button', { name: 'Plot verification' })
    const res = await globalThis.fetch(`${baseUrl}/api/plotters/${PLOTTER_ID}`)
    expect(res.ok).toBe(true)
    const saved = (await res.json()) as PlotterInstance
    expect(saved.calibrations).toHaveLength(1)
    expect(saved.calibrations[0].paperMode).toBe('a4')
    saved.calibrations[0].matrix.forEach((v, i) => expect(v).toBeCloseTo(A4_MATRIX[i], 6))

    // 6. Verification plot runs to completion and shows the checklist.
    await user.click(screen.getByRole('button', { name: 'Plot verification' }))
    await screen.findByText('Verification: done.', {}, JOB_TIMEOUT)
    expect(screen.getByText('Horizontal ruler: 100 mm')).toBeVisible()

    // 7. Nothing is left running.
    await waitFor(() => expect(within(statusBar()).queryByRole('progressbar', { name: 'Job progress' })).toBeNull())

    // 8. Saving the calibration kept the probed status: after closing the wizard the status bar
    //    still shows the identity and paper mode, and the panel knows the paper is calibrated.
    await user.click(screen.getByRole('button', { name: 'Looks right' }))
    expect(statusBar()).toHaveTextContent('7475A · A4')
    expect(screen.getByText(/^Calibrated for A4/)).toBeVisible()
})

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Job } from '@xpen/api-client'
import type { Matrix } from '@xpen/plot'
import type { ServerInfo } from '../../../lib/server'
import { FakeClient, fakeJob, fakePlotter, fakeStatus } from '../../../test/fake-client'
import { resetServerStore, useServer } from '../../../state/server'
import { useSettings } from '../../../state/settings'
import { PlotterScreen } from '../PlotterScreen'
import { CalibrationPanel } from './CalibrationPanel'
import { CalibrationWizard } from './CalibrationWizard'

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: false }
const A4_LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]
const GOOD = ['197', '35', '197', '262', '54', '35']
const IMPLAUSIBLE =
    "These numbers don't look like a real calibration (scale must be within 3 % and skew within 1°). Re-measure before saving."
const FIELDS = [
    'Cross 1 from left',
    'Cross 1 from bottom',
    'Cross 2 from left',
    'Cross 2 from bottom',
    'Cross 3 from left',
    'Cross 3 from bottom',
]

function newClient(paperMode: string | null = 'a4') {
    const client = new FakeClient()
    client.plottersData = [fakePlotter({ calibrations: [] })]
    client.statusData = { spl450: fakeStatus() }
    client.controlResponse = { type: 'probed', identity: '7475A', limits: A4_LIMITS, paperMode }
    return client
}

async function setup(client: FakeClient) {
    await act(() => useServer.getState().connect(info, client))
    return client
}

function emitJob(client: FakeClient, over: Partial<Job>) {
    act(() => client.emit({ type: 'jobUpdated', job: fakeJob({ plotterId: 'spl450', ...over }) }))
}

const next = () => userEvent.click(screen.getByRole('button', { name: 'Next' }))

async function probe() {
    await userEvent.click(screen.getByRole('button', { name: 'Probe plotter' }))
    await screen.findByText('Paper mode')
}

/** Probe, plot the crosses and finish the job; leaves the wizard on the Measure step. */
async function toMeasure(client: FakeClient) {
    await probe()
    await next()
    await userEvent.click(screen.getByRole('button', { name: 'Plot crosses' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    emitJob(client, { id: 'job-calibration-crosses', name: 'calibration-crosses', state: 'done' })
    await next()
}

async function typeMeasurements(values: string[]) {
    for (const [i, label] of FIELDS.entries()) {
        if (values[i] !== '') await userEvent.type(screen.getByLabelText(label), values[i])
    }
}

function renderWizard() {
    const onClose = vi.fn()
    const onPreview = vi.fn()
    render(<CalibrationWizard onClose={onClose} onPreview={onPreview} />)
    return { onClose, onPreview }
}

beforeEach(() => {
    resetServerStore()
    useSettings.setState({ sheet: { preset: 'a4', w: 210, h: 297 }, marginMm: 15 })
})
afterEach(resetServerStore)

test('full flow saves the calibration under the probed paper mode', async () => {
    const client = await setup(newClient())
    render(<PlotterScreen />)
    expect(screen.getByText('Not calibrated for A4')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Calibrate' }))

    // 1. Load paper.
    expect(screen.getByRole('heading', { name: 'Calibrate A4' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await probe()
    expect(client.lastControl?.req).toEqual({ type: 'probe' })
    expect(screen.getByText('A4')).toBeVisible()
    await next()

    // 2. Plot crosses: the canvas shows the targets before and while plotting.
    expect(screen.getAllByTestId('target')).toHaveLength(3)
    await userEvent.click(screen.getByRole('button', { name: 'Plot crosses' }))
    await waitFor(() => expect(client.lastJob?.job.name).toBe('calibration-crosses'))
    expect(client.lastJob?.job.language).toBe('hpgl')
    expect(client.lastJob?.job.payload.startsWith('IN;')).toBe(true)
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    emitJob(client, { id: 'job-calibration-crosses', name: 'calibration-crosses', state: 'done' })
    await next()

    // 3. Measure.
    expect(screen.getByRole('img', { name: /Measure each cross/ })).toBeVisible()
    await typeMeasurements(GOOD)
    expect(screen.getByText('Not calibrated for A4')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Solve' }))

    // 4. Review: diagnostics and a preview through the new matrix.
    expect(screen.getByText('Scale X')).toBeVisible()
    expect(screen.getAllByText('100.00 %')).toHaveLength(2)
    expect(screen.getByText('0.00°')).toBeVisible()
    expect(screen.getByText('-90.0°')).toBeVisible()
    expect(screen.getByText('no')).toBeVisible()
    expect(screen.getByText('Sheet · A4 210 × 297 mm')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(client.calls.updatePlotter).toBe(1))
    const saved = client.plottersData[0].calibrations
    expect(saved).toHaveLength(1)
    expect(saved[0].paperMode).toBe('a4')
    saved[0].matrix.forEach((v, i) => expect(v).toBeCloseTo(A4_MATRIX[i], 6))

    // 5. Verify.
    await userEvent.click(await screen.findByRole('button', { name: 'Plot verification' }))
    await waitFor(() => expect(client.lastJob?.job.name).toBe('calibration-verify'))
    expect(client.lastJob?.job.payload.startsWith('IN;')).toBe(true)
    expect(await screen.findByText("Rectangle left edge: 29.0 mm from the paper's left edge")).toBeVisible()
    expect(screen.getByText("Rectangle bottom edge: 15.0 mm from the paper's bottom edge")).toBeVisible()
    expect(screen.getByText('Horizontal ruler: 100 mm')).toBeVisible()
    expect(screen.getByText('Vertical ruler: 100 mm')).toBeVisible()
    expect(screen.getByText('Tolerance ±0.5 mm.')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }))
    expect(screen.queryByRole('heading', { name: 'Calibrate A4' })).toBeNull()
    expect(screen.getByText(/^Calibrated for A4 on /)).toBeVisible()
})

test('implausible numbers disable Save', async () => {
    const client = await setup(newClient())
    renderWizard()
    await toMeasure(client)
    await typeMeasurements(['197', '35', '197', '297', '54', '35'])
    await userEvent.click(screen.getByRole('button', { name: 'Solve' }))
    expect(screen.getByRole('alert')).toHaveTextContent(IMPLAUSIBLE)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(client.calls.updatePlotter).toBeUndefined()
})

test('bad fields show per-field errors and never reach the solver', async () => {
    const client = await setup(newClient())
    const { onPreview } = renderWizard()
    await toMeasure(client)
    await typeMeasurements(['196,5', '35 mm', '197', '', 'x', '35'])
    await userEvent.click(screen.getByRole('button', { name: 'Solve' }))
    expect(screen.getAllByText('Enter a number in mm')).toHaveLength(2)
    expect(screen.getByLabelText('Cross 2 from bottom')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Cross 1 from left')).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(onPreview).not.toHaveBeenCalledWith(expect.objectContaining({ calibration: expect.anything() }))
})

test('collinear measurements stay on the measure step with an explanation', async () => {
    const client = await setup(newClient())
    renderWizard()
    await toMeasure(client)
    await typeMeasurements(['10', '10', '20', '20', '30', '30'])
    await userEvent.click(screen.getByRole('button', { name: 'Solve' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
        'The three crosses look like they are in a line. Check the measurements.'
    )
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

test('unknown paper mode blocks the wizard', async () => {
    const client = await setup(newClient(null))
    renderWizard()
    await probe()
    expect(screen.getByRole('alert')).toHaveTextContent(
        'Unknown paper mode — check the paper size switch and probe again'
    )
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(client.calls.submitJob).toBeUndefined()
})

test('failed cross plot offers Try again', async () => {
    const client = await setup(newClient())
    renderWizard()
    await probe()
    await next()
    await userEvent.click(screen.getByRole('button', { name: 'Plot crosses' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(1))
    emitJob(client, { id: 'job-calibration-crosses', state: 'failed', error: 'Port closed: /dev/cu.x' })
    expect(screen.getByRole('alert')).toHaveTextContent('Port closed: /dev/cu.x')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(2))
    expect(screen.queryByRole('alert')).toBeNull()
})

test('repeat calibration returns to plotting crosses with cleared inputs', async () => {
    const client = await setup(newClient())
    const { onClose } = renderWizard()
    await toMeasure(client)
    await typeMeasurements(GOOD)
    await userEvent.click(screen.getByRole('button', { name: 'Solve' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Plot verification' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Repeat calibration' }))
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Plot crosses' }))
    await waitFor(() => expect(client.calls.submitJob).toBe(3))
    emitJob(client, { id: 'job-calibration-crosses-2', state: 'done' })
    await next()
    expect(screen.getByLabelText('Cross 1 from left')).toHaveValue('')
    expect(onClose).not.toHaveBeenCalled()
})

test('verify step blocks a sheet setting that does not match the probed paper', async () => {
    useSettings.setState({ sheet: { preset: 'a3', w: 297, h: 420 } })
    const client = await setup(newClient())
    renderWizard()
    await toMeasure(client)
    await typeMeasurements(GOOD)
    await userEvent.click(screen.getByRole('button', { name: 'Solve' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    const plotButton = await screen.findByRole('button', { name: 'Plot verification' })
    expect(screen.getByRole('alert')).toHaveTextContent(
        'The sheet setting (A3) is larger than the loaded paper (A4). The verification drawing would land off the paper.'
    )
    expect(plotButton).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Use A4 sheet' }))
    expect(useSettings.getState().sheet).toEqual({ preset: 'a4', w: 210, h: 297 })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(plotButton).toBeEnabled()
    await userEvent.click(plotButton)
    await waitFor(() => expect(client.lastJob?.job.name).toBe('calibration-verify'))
})

test('re-probing different paper resets the crosses and measurements', async () => {
    const client = await setup(newClient())
    renderWizard()
    await toMeasure(client)
    await typeMeasurements(GOOD)
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))

    client.controlResponse = {
        type: 'probed',
        identity: '7475A',
        limits: { ...A4_LIMITS, xmax: 15200 },
        paperMode: 'a4',
    }
    await userEvent.click(screen.getByRole('button', { name: 'Probe plotter' }))
    await waitFor(() => expect(client.calls.control).toBe(2))
    await next()
    expect(screen.getByRole('button', { name: 'Plot crosses' })).toBeEnabled()
    expect(screen.queryByText('Crosses: done.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
})

test('re-probing the same paper keeps the plotted crosses', async () => {
    const client = await setup(newClient())
    renderWizard()
    await toMeasure(client)
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.click(screen.getByRole('button', { name: 'Probe plotter' }))
    await waitFor(() => expect(client.calls.control).toBe(2))
    await next()
    expect(screen.getByText('Crosses: done.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
})

test('calibration panel states', async () => {
    const client = newClient()
    client.plottersData = [
        fakePlotter({ calibrations: [{ paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-03-04T05:06:07Z' }] }),
    ]
    client.statusData = { spl450: fakeStatus({ paperMode: 'a4' }) }
    await setup(client)
    render(<CalibrationPanel onCalibrate={() => {}} />)
    expect(screen.getByText('Calibrated for A4 on 2026-03-04')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Calibrate' })).toBeEnabled()

    act(() => useServer.setState({ connection: 'offline' }))
    expect(screen.getByRole('button', { name: 'Calibrate' })).toBeDisabled()
    act(() => useServer.setState({ connection: 'online' }))

    act(() => client.emit({ type: 'jobUpdated', job: fakeJob({ state: 'drawing' }) }))
    expect(screen.getByRole('button', { name: 'Calibrate' })).toBeDisabled()
    act(() => client.emit({ type: 'jobUpdated', job: fakeJob({ state: 'done' }) }))

    act(() => client.emit({ type: 'statusChanged', status: fakeStatus({ limits: { ...A4_LIMITS }, paperMode: null }) }))
    expect(screen.getByRole('button', { name: 'Calibrate' })).toBeDisabled()
    expect(screen.getByText(/Unknown paper mode/)).toBeVisible()
})

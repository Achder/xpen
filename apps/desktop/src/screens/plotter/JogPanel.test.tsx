import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ApiRequestError } from '@xpen/api-client'
import type { Matrix } from '@xpen/plot'
import type { ServerInfo } from '../../lib/server'
import { FakeClient, fakeJob, fakePlotter, fakeStatus } from '../../test/fake-client'
import { resetServerStore, useServer } from '../../state/server'
import { JogPanel } from './JogPanel'

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: false }
const LIMITS = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
const A4_MATRIX: Matrix = [0, -40, 40, 0, -400, 8880]

function client0() {
    const client = new FakeClient()
    client.statusData = {
        spl450: fakeStatus({ limits: LIMITS, position: { x: 1000, y: 1000, penDown: false } }),
    }
    return client
}

async function setup(client: FakeClient) {
    await act(() => useServer.getState().connect(info, client))
    return client
}

beforeEach(resetServerStore)
afterEach(resetServerStore)

test('jog right with 1 mm sends moveBy 40,0 and shows the new position', async () => {
    const client = client0()
    client.controlResponse = { type: 'moved', position: { x: 1040, y: 1000, penDown: false } }
    await setup(client)
    render(<JogPanel />)
    // The fake plotter's calibration is not a paper-axes match for this test: use device axes.
    await userEvent.click(screen.getByRole('button', { name: 'Jog right' }))
    expect(client.lastControl?.req).toEqual({ type: 'moveBy', dx: 40, dy: 0 })
    expect(await screen.findByText('1040, 1000')).toBeVisible()
    expect(screen.getByText('26.0, 25.0')).toBeVisible()
})

test('paper axes jog through the calibration, device axes ignore it', async () => {
    const client = client0()
    client.plottersData = [
        fakePlotter({ calibrations: [{ paperMode: 'a4', matrix: A4_MATRIX, createdAt: '2026-01-01T00:00:00Z' }] }),
    ]
    await setup(client)
    render(<JogPanel />)
    await userEvent.click(screen.getByRole('button', { name: 'Jog right' }))
    expect(client.lastControl?.req).toEqual({ type: 'moveBy', dx: 0, dy: -40 })
    await userEvent.click(screen.getByRole('radio', { name: 'Device' }))
    await userEvent.click(screen.getByRole('button', { name: 'Jog right' }))
    expect(client.lastControl?.req).toEqual({ type: 'moveBy', dx: 40, dy: 0 })
})

test('step and arrow keys', async () => {
    const client = client0()
    await setup(client)
    render(<JogPanel />)
    await userEvent.click(screen.getByRole('radio', { name: '10' }))
    await userEvent.click(screen.getByRole('radio', { name: 'Device' }))
    screen.getByRole('button', { name: 'Jog up' }).focus()
    await userEvent.keyboard('{ArrowUp}')
    expect(client.lastControl?.req).toEqual({ type: 'moveBy', dx: 0, dy: 400 })
})

test('key repeat from a held arrow key sends nothing', async () => {
    const client = client0()
    await setup(client)
    render(<JogPanel />)
    const pad = screen.getByRole('button', { name: 'Jog up' })
    fireEvent.keyDown(pad, { key: 'ArrowUp', repeat: true })
    fireEvent.keyDown(pad, { key: 'ArrowUp', repeat: true })
    expect(client.controlLog).toEqual([])
    fireEvent.keyDown(pad, { key: 'ArrowUp' })
    expect(client.controlLog).toHaveLength(1)
})

test('a jog while the previous one is still in flight sends nothing', async () => {
    const client = client0()
    client.holdControls = true
    await setup(client)
    render(<JogPanel />)
    await userEvent.click(screen.getByRole('button', { name: 'Jog right' }))
    await userEvent.click(screen.getByRole('button', { name: 'Jog left' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Jog up' }), { key: 'ArrowUp' })
    expect(client.controlLog).toHaveLength(1)

    await act(async () => client.releaseControls())
    await userEvent.click(screen.getByRole('button', { name: 'Jog left' }))
    expect(client.controlLog).toHaveLength(2)
    expect(client.controlLog[1]).toMatchObject({ type: 'moveBy' })
})

test('go to accepts negative coordinates', async () => {
    const client = client0()
    await setup(client)
    render(<JogPanel />)
    await userEvent.type(screen.getByLabelText('Go to X'), '-200')
    await userEvent.type(screen.getByLabelText('Go to Y'), '0')
    await userEvent.click(screen.getByRole('button', { name: 'Go to' }))
    expect(client.lastControl?.req).toEqual({ type: 'moveTo', x: -200, y: 0 })
})

test('go to rejects garbage per field', async () => {
    const client = client0()
    await setup(client)
    render(<JogPanel />)
    await userEvent.type(screen.getByLabelText('Go to X'), 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Go to' }))
    expect(screen.getAllByText('Enter a number')).toHaveLength(2)
    expect(client.lastControl).toBeNull()
})

test('pen, home and corners send control requests', async () => {
    const client = client0()
    await setup(client)
    render(<JogPanel />)
    await userEvent.click(screen.getByRole('radio', { name: 'Down' }))
    expect(client.lastControl?.req).toEqual({ type: 'pen', down: true })
    await userEvent.click(screen.getByRole('button', { name: 'Home' }))
    expect(client.lastControl?.req).toEqual({ type: 'home' })
    await userEvent.click(screen.getByRole('button', { name: 'Corner 3' }))
    expect(client.lastControl?.req).toEqual({ type: 'moveTo', x: 11080, y: 7720 })
})

test('controls are disabled during an active job', async () => {
    const client = client0()
    client.jobsData = { spl450: [fakeJob({ name: 'Poster', state: 'drawing' })] }
    await setup(client)
    render(<JogPanel />)
    expect(screen.getByText('Busy: Poster')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Jog left' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Home' })).toBeDisabled()
})

test('controls are disabled while offline', async () => {
    const client = client0()
    await setup(client)
    act(() => useServer.setState({ connection: 'offline' }))
    render(<JogPanel />)
    expect(screen.getByRole('button', { name: 'Home' })).toBeDisabled()
})

test('raw query shows the reply', async () => {
    const client = client0()
    client.controlResponse = { type: 'reply', reply: '1000,1000,0' }
    await setup(client)
    render(<JogPanel />)
    await userEvent.click(screen.getByText('Advanced'))
    await userEvent.type(screen.getByLabelText('Raw command'), 'OA;')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(client.lastControl?.req).toEqual({ type: 'query', command: 'OA;' })
    expect(await screen.findByText('1000,1000,0')).toBeVisible()
})

test('a failed move shows a readable error', async () => {
    const client = client0()
    await setup(client)
    render(<JogPanel />)
    client.failNext = [new ApiRequestError(500, 'serial', 'Port busy: /dev/cu.x')]
    await userEvent.click(screen.getByRole('button', { name: 'Home' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Port busy: /dev/cu.x'))
})

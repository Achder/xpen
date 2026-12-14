import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadServerUrl, saveServerUrl } from '../../lib/storage'
import { resetServerStore, useServer } from '../../state/server'
import { ServerPanel } from './ServerPanel'

beforeEach(async () => {
    resetServerStore()
    await saveServerUrl(null)
    useServer.setState({ info: { url: 'http://127.0.0.1:7475', embedded: true, simulate: false } })
})
afterEach(async () => {
    resetServerStore()
    await saveServerUrl(null)
})

test('shows the built-in server', () => {
    render(<ServerPanel probe={vi.fn()} reload={vi.fn()} />)
    expect(screen.getByText('http://127.0.0.1:7475')).toBeInTheDocument()
    expect(screen.getByText('Built into this app')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use this Mac' })).toBeNull()
})

test('connects to a reachable server: saves the address and reloads', async () => {
    const probe = vi.fn().mockResolvedValue(true)
    const reload = vi.fn()
    render(<ServerPanel probe={probe} reload={reload} />)
    await userEvent.type(screen.getByLabelText('Server address'), 'raspberrypi.local')
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(probe).toHaveBeenCalledWith('http://raspberrypi.local:7475')
    expect(await loadServerUrl()).toBe('http://raspberrypi.local:7475')
})

test('pressing Enter in the address field connects', async () => {
    const probe = vi.fn().mockResolvedValue(false)
    render(<ServerPanel probe={probe} reload={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Server address'), 'raspberrypi.local{Enter}')
    await waitFor(() => expect(probe).toHaveBeenCalledWith('http://raspberrypi.local:7475'))
})

test('an unreachable server is reported and nothing is saved', async () => {
    const probe = vi.fn().mockResolvedValue(false)
    const reload = vi.fn()
    render(<ServerPanel probe={probe} reload={reload} />)
    await userEvent.type(screen.getByLabelText('Server address'), 'raspberrypi.local')
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
        'No print server answered at http://raspberrypi.local:7475.'
    )
    expect(await loadServerUrl()).toBeNull()
    expect(reload).not.toHaveBeenCalled()
})

test('an invalid address is rejected without probing', async () => {
    const probe = vi.fn()
    render(<ServerPanel probe={probe} reload={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Server address'), 'ftp://x')
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter an address like raspberrypi.local:7475.')
    expect(probe).not.toHaveBeenCalled()
})

test('a separate server can be left for this Mac', async () => {
    await saveServerUrl('http://pi:7475')
    useServer.setState({ info: { url: 'http://pi:7475', embedded: false, simulate: false }, connection: 'offline' })
    const reload = vi.fn()
    render(<ServerPanel probe={vi.fn()} reload={reload} />)
    expect(screen.getByText('http://pi:7475')).toBeInTheDocument()
    expect(screen.getByText('Separate server')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Use this Mac' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(await loadServerUrl()).toBeNull()
})

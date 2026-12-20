import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import type { ApiClient } from '@xpen/api-client'
import { App } from './App'
import type { ServerInfo } from './lib/server'

const server: ServerInfo = { url: 'http://127.0.0.1:7475', embedded: false, simulate: false }

function stubClient(): ApiClient {
    const empty = () => Promise.resolve([])
    return {
        baseUrl: server.url,
        health: () => new Promise(() => {}),
        ports: empty,
        profiles: empty,
        plotters: empty,
        createPlotter: (p) => Promise.resolve(p),
        updatePlotter: (p) => Promise.resolve(p),
        deletePlotter: () => Promise.resolve(),
        status: () => new Promise(() => {}),
        jobs: empty,
        submitJob: () => new Promise(() => {}),
        cancelJob: () => new Promise(() => {}),
        control: () => new Promise(() => {}),
        events: () => ({ close: () => {} }),
    } as ApiClient
}

test('renders nav with Studio, Plotter and Jobs in order, Plotter active by default', () => {
    render(<App server={server} client={stubClient()} />)
    const nav = screen.getByRole('navigation')
    const studio = within(nav).getByRole('button', { name: 'Studio' })
    const plotter = within(nav).getByRole('button', { name: 'Plotter' })
    expect(plotter).toHaveAttribute('aria-current', 'page')
    expect(studio).not.toHaveAttribute('aria-current')
    expect(
        within(nav)
            .getAllByRole('button')
            .map((b) => b.textContent)
    ).toEqual(['Studio', 'Plotter', 'Jobs'])
})

test('navigating to Jobs shows the Jobs screen', async () => {
    const user = userEvent.setup()
    render(<App server={server} client={stubClient()} />)
    await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Jobs' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
})

test('navigating to Studio shows the Studio screen', async () => {
    const user = userEvent.setup()
    render(<App server={server} client={stubClient()} />)
    await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Studio' }))
    expect(screen.getByRole('combobox', { name: 'Template' })).toBeVisible()
    expect(within(screen.getByRole('navigation')).getByRole('button', { name: 'Studio' })).toHaveAttribute(
        'aria-current',
        'page'
    )
})

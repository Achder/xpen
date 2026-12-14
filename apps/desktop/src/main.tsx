import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApiClient } from '@xpen/api-client'
import { App } from './App'
import { isTauri, startEmbeddedServer } from './lib/platform'
import { resolveServer, startupServerUrl } from './lib/server'
import { loadServerUrl } from './lib/storage'
import './styles.css'

async function probe(baseUrl: string): Promise<boolean> {
    try {
        return (await createApiClient({ baseUrl }).health({ timeoutMs: 1000 })).ok === true
    } catch {
        return false
    }
}

async function main() {
    const server = await resolveServer({
        configuredUrl: startupServerUrl(window.location.search, await loadServerUrl()),
        isTauri: isTauri(),
        probe,
        startEmbedded: startEmbeddedServer,
    })
    createRoot(document.getElementById('root')!).render(
        <StrictMode>
            <App server={server} client={createApiClient({ baseUrl: server.url })} />
        </StrictMode>
    )
}

void main()

/** Where the frontend talks to the print server, and whether this app runs it in-process. */
export interface ServerInfo {
    url: string
    embedded: boolean
    simulate: boolean
    /** Why the embedded server could not start, when it was needed. */
    error?: string
}

export const DEFAULT_SERVER_URL = 'http://127.0.0.1:7475'

export interface ResolveDeps {
    configuredUrl: string | null
    isTauri: boolean
    probe(url: string): Promise<boolean>
    startEmbedded(): Promise<{ url: string; simulate: boolean }>
}

/** configuredUrl → attach (no probe); else probe default → attach; else Tauri → embed; else attach default (browser, offline until a server starts). */
export async function resolveServer(deps: ResolveDeps): Promise<ServerInfo> {
    if (deps.configuredUrl) return { url: deps.configuredUrl, embedded: false, simulate: false }
    if (await deps.probe(DEFAULT_SERVER_URL)) return { url: DEFAULT_SERVER_URL, embedded: false, simulate: false }
    if (deps.isTauri) {
        try {
            const embedded = await deps.startEmbedded()
            return { url: embedded.url, embedded: true, simulate: embedded.simulate }
        } catch (e) {
            const error = e instanceof Error ? e.message : String(e)
            return { url: DEFAULT_SERVER_URL, embedded: false, simulate: false, error }
        }
    }
    return { url: DEFAULT_SERVER_URL, embedded: false, simulate: false }
}

const DEFAULT_PORT = '7475'

/** Turns what a person typed into `scheme://host:port`, or null when it is not a usable address. */
export function normalizeServerUrl(input: string): string | null {
    const text = input.trim()
    if (text === '' || /\s/.test(text)) return null
    let url: URL
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`)
    } catch {
        return null
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.hostname === '') return null
    return `${url.protocol}//${url.hostname}:${url.port || DEFAULT_PORT}`
}

/** The `?server=` query parameter wins over the address stored by the app. */
export function startupServerUrl(search: string, stored: string | null): string | null {
    return new URLSearchParams(search).get('server') ?? stored
}

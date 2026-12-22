import type { StateStorage } from 'zustand/middleware'
import { isTauri } from './platform'

const FILE = 'settings.json'

type TauriStore = import('@tauri-apps/plugin-store').Store

let storePromise: Promise<TauriStore> | null = null
function tauriStore(): Promise<TauriStore> {
    storePromise ??= import('@tauri-apps/plugin-store').then((m) => m.load(FILE, { defaults: {}, autoSave: 100 }))
    return storePromise
}

/** zustand storage: tauri-plugin-store when running in Tauri, localStorage otherwise. Never throws. */
export function settingsStorage(): StateStorage {
    return {
        async getItem(name) {
            try {
                if (isTauri()) {
                    const v = await (await tauriStore()).get<string>(name)
                    return typeof v === 'string' ? v : null
                }
                return localStorage.getItem(name)
            } catch {
                return null
            }
        },
        async setItem(name, value) {
            try {
                if (isTauri()) await (await tauriStore()).set(name, value)
                else localStorage.setItem(name, value)
            } catch {
                // persistence is best effort
            }
        },
        async removeItem(name) {
            try {
                if (isTauri()) await (await tauriStore()).delete(name)
                else localStorage.removeItem(name)
            } catch {
                // persistence is best effort
            }
        },
    }
}

/** settingsStorage that reads `oldName` when `name` holds nothing. Writes go to `name` only, so an older build keeps its own data under `oldName`. */
export function settingsStorageFrom(oldName: string): StateStorage {
    const storage = settingsStorage()
    return {
        ...storage,
        async getItem(name) {
            return (await storage.getItem(name)) ?? storage.getItem(oldName)
        },
    }
}

const SERVER_URL_KEY = 'xpen-server-url'

/** The print server address chosen in the app, or null for "this Mac". Never throws. */
export async function loadServerUrl(): Promise<string | null> {
    try {
        if (isTauri()) {
            const v = await (await tauriStore()).get<unknown>(SERVER_URL_KEY)
            return typeof v === 'string' ? v : null
        }
        const raw = localStorage.getItem(SERVER_URL_KEY)
        if (raw === null) return null
        const v: unknown = JSON.parse(raw)
        return typeof v === 'string' ? v : null
    } catch {
        return null
    }
}

/** Persists (or, with null, clears) the print server address; resolves once it is on disk. Never throws. */
export async function saveServerUrl(url: string | null): Promise<void> {
    try {
        if (isTauri()) {
            const store = await tauriStore()
            if (url === null) await store.delete(SERVER_URL_KEY)
            else await store.set(SERVER_URL_KEY, url)
            await store.save()
        } else if (url === null) localStorage.removeItem(SERVER_URL_KEY)
        else localStorage.setItem(SERVER_URL_KEY, JSON.stringify(url))
    } catch {
        // persistence is best effort
    }
}

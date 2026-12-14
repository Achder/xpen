import { invoke } from '@tauri-apps/api/core'

/** True inside the Tauri webview; false in a plain browser. */
export function isTauri(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export interface EmbeddedInfo {
    url: string
    simulate: boolean
}

/** Starts (or returns) the print server embedded in the desktop app. Throws outside Tauri. */
export async function startEmbeddedServer(): Promise<EmbeddedInfo> {
    if (!isTauri()) throw new Error('The embedded print server is only available in the desktop app.')
    return invoke<EmbeddedInfo>('start_embedded_server')
}

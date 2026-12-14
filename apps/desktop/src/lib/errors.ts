import { ApiRequestError } from '@xpen/api-client'

/** User-facing text for anything an action can throw. */
export function errorMessage(e: unknown): string {
    if (e instanceof ApiRequestError) {
        if (e.code === 'busy') return 'The plotter is busy (a job is running). Try again when it finishes.'
        if (e.code === 'network') return 'The print server is not reachable.'
        return e.message
    }
    if (e instanceof Error) return e.message
    // Tauri plugin commands reject with plain strings.
    if (typeof e === 'string' && e.trim()) return e.trim()
    return 'Something went wrong.'
}

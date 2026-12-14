import { isTauri } from './platform'

export interface SaveRequest {
    suggestedName: string
    filter: { name: string; extensions: string[] }
    data: string | Blob
}
export type SaveResult = { status: 'saved'; name: string } | { status: 'cancelled' }

const pad = (n: number) => String(n).padStart(2, '0')

/** `<tool-slug>-YYYY-MM-DD-HHmm.<ext>` in local time; `xpen` when the tool name has no usable characters. */
export function exportFileName(toolName: string, ext: 'hpgl' | 'svg' | 'png', now: Date): string {
    const slug =
        toolName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'xpen'
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    return `${slug}-${date}-${pad(now.getHours())}${pad(now.getMinutes())}.${ext}`
}

/** Saves through the native dialog in Tauri, or a browser download otherwise. Rejects if writing fails. */
export async function saveFile(req: SaveRequest): Promise<SaveResult> {
    if (isTauri()) {
        const { save } = await import('@tauri-apps/plugin-dialog')
        const path = await save({ defaultPath: req.suggestedName, filters: [req.filter] })
        if (path === null) return { status: 'cancelled' }
        const fs = await import('@tauri-apps/plugin-fs')
        if (typeof req.data === 'string') await fs.writeTextFile(path, req.data)
        else await fs.writeFile(path, new Uint8Array(await req.data.arrayBuffer()))
        return { status: 'saved', name: path.split(/[\\/]/).pop() ?? path }
    }
    const blob = typeof req.data === 'string' ? new Blob([req.data], { type: 'text/plain' }) : req.data
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = req.suggestedName
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 0)
    return { status: 'saved', name: req.suggestedName }
}

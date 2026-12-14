/** Trims; strips a trailing 'mm' (with optional space); accepts '.' or ',' as the decimal separator; one optional leading '-'; returns null otherwise. */
export function parseMm(text: string): number | null {
    const m = /^(-?\d+(?:[.,]\d+)?)\s*(?:mm)?$/i.exec(text.trim())
    if (!m) return null
    const n = Number(m[1].replace(',', '.'))
    return Number.isFinite(n) ? n : null
}

export function formatDuration(seconds: number): string {
    return seconds < 60 ? `~${Math.ceil(seconds)} s` : `~${Math.ceil(seconds / 60)} min`
}

/** Bytes as kilobytes (1024 bytes), one decimal. */
export function formatKb(bytes: number): string {
    return (bytes / 1024).toFixed(1)
}

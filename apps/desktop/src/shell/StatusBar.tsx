import { useState } from 'react'
import { Square, TriangleAlert } from 'lucide-react'
import { IconButton, StatusDot } from '@xpen/ui'
import { errorMessage } from '../lib/errors'
import type { ServerInfo } from '../lib/server'
import { activeJob, profileFor, selectedPlotter, useServer, type ConnectionState } from '../state/server'
import { PlotterSelect } from './PlotterSelect'

const dot: Record<ConnectionState, { tone: 'ok' | 'danger' | 'warn'; label: string }> = {
    online: { tone: 'ok', label: 'Server online' },
    offline: { tone: 'danger', label: 'Server offline' },
    connecting: { tone: 'warn', label: 'Connecting' },
}

function mode(server: ServerInfo): string {
    if (server.embedded) return server.simulate ? 'embedded · simulated' : 'embedded'
    try {
        return new URL(server.url).host
    } catch {
        return server.url
    }
}

/** Bottom status line: server state, active plotter, and the running job. */
export function StatusBar({ server }: { server: ServerInfo }) {
    const connection = useServer((s) => s.connection)
    const plotter = useServer(selectedPlotter)
    const profile = useServer((s) => profileFor(s, plotter))
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const job = useServer((s) => (plotter ? activeJob(s, plotter.id) : null))
    const progress = useServer((s) => (job ? s.progress[job.id] : undefined))
    const cancelJob = useServer((s) => s.cancelJob)
    // Keyed by job so a stale message never shows next to a later job.
    const [cancelError, setCancelError] = useState<{ jobId: string; message: string } | null>(null)

    const { tone, label } = dot[connection]
    const paperName = status?.paperMode
        ? (profile?.paperModes.find((m) => m.id === status.paperMode)?.name ?? status.paperMode)
        : null
    const identity = [status?.identity, paperName, status ? (status.portOpen ? 'port open' : 'port closed') : null]
        .filter(Boolean)
        .join(' · ')

    let fraction = 0
    if (job) {
        const sent = progress?.bytesSent ?? job.bytesSent
        const total = progress?.bytesTotal ?? job.bytes
        fraction = total > 0 ? Math.min(1, sent / total) : 0
    }
    const pct = Math.round(fraction * 100)
    const minutes = job?.stats ? Math.ceil((job.stats.estimatedSeconds * (1 - fraction)) / 60) : null

    function cancel(plotterId: string, jobId: string) {
        setCancelError(null)
        cancelJob(plotterId, jobId).catch((e: unknown) => setCancelError({ jobId, message: errorMessage(e) }))
    }

    return (
        <div className="flex min-h-7 items-center gap-4 px-3 py-1 font-mono text-[11px] text-muted">
            <span className="flex items-center gap-2">
                <StatusDot tone={tone} label={label} />
                <span className="text-text">
                    {connection === 'offline' && server.error ? `${label} — ${server.error}` : label}
                </span>
                <span>{mode(server)}</span>
            </span>
            <PlotterSelect />
            {identity && <span>{identity}</span>}
            {job && (
                <span className="flex items-center gap-2">
                    <span className="text-text">{job.name}</span>
                    <span
                        role="progressbar"
                        aria-label="Job progress"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                        className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-2"
                    >
                        <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
                    </span>
                    <span>{pct}%</span>
                    {minutes !== null && <span>⏱ {minutes}m</span>}
                    {plotter && (
                        <IconButton
                            label="Cancel job"
                            icon={<Square size={12} />}
                            className="size-6"
                            onClick={() => cancel(plotter.id, job.id)}
                        />
                    )}
                    {cancelError?.jobId === job.id && <span className="text-warn">{cancelError.message}</span>}
                </span>
            )}
            {status?.lastError && (
                <TriangleAlert
                    role="img"
                    aria-label={status.lastError}
                    className="size-4 text-warn"
                    strokeWidth={1.75}
                />
            )}
        </div>
    )
}

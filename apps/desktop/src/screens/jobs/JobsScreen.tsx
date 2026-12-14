import { useEffect, useState } from 'react'
import type { Job } from '@xpen/api-client'
import { Button, ConfirmDialog, ErrorNote, Panel, StatusDot } from '@xpen/ui'
import { errorMessage } from '../../lib/errors'
import { formatDuration, formatKb } from '../../lib/numbers'
import { selectedPlotter, useServer } from '../../state/server'
import { groupJobs, jobFraction, jobSeconds } from './jobs-model'

const stateLabel = { sending: 'Sending', drawing: 'Drawing' } as const
const result = {
    done: { tone: 'ok', label: 'Done' },
    failed: { tone: 'danger', label: 'Failed' },
    cancelled: { tone: 'idle', label: 'Cancelled' },
} as const

function clock(seconds: number): string {
    const s = Math.floor(seconds)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function finishedAt(iso: string | null, now: Date): string {
    if (!iso) return '—'
    const d = new Date(iso)
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString()} ${time}`
}

/** The queue, the running job with live progress, and what already finished, for the selected plotter. */
export function JobsScreen() {
    const plotter = useServer(selectedPlotter)
    const connection = useServer((s) => s.connection)
    const jobs = useServer((s) => (plotter ? s.jobs[plotter.id] : undefined))
    const progress = useServer((s) => s.progress)
    const cancelJob = useServer((s) => s.cancelJob)
    const [confirming, setConfirming] = useState<Job | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [now, setNow] = useState(() => new Date())

    const { active, queued, history } = groupJobs(jobs ?? [])
    const running = active !== null
    useEffect(() => {
        if (!running) return
        const timer = setInterval(() => setNow(new Date()), 1000)
        return () => clearInterval(timer)
    }, [running])

    function cancel(job: Job) {
        if (!plotter) return
        setError(null)
        cancelJob(plotter.id, job.id).catch((e: unknown) => setError(errorMessage(e)))
    }

    let body
    if (!plotter) body = <p className="text-sm text-muted">Add a plotter on the Plotter screen.</p>
    else if (connection === 'offline') body = <p className="text-sm text-muted">The print server is offline.</p>
    else {
        const elapsed = active ? (jobSeconds(active, now) ?? 0) : 0
        const pct = active ? Math.round(jobFraction(active, progress[active.id]) * 100) : 0
        const p = active ? progress[active.id] : undefined
        body = (
            <>
                {error && <ErrorNote>{error}</ErrorNote>}
                {!active && queued.length === 0 && history.length === 0 && (
                    <p className="text-sm text-muted">No jobs yet. Plot something from the Studio.</p>
                )}
                {active && (
                    <Panel title="Now plotting">
                        <div className="flex flex-col gap-3">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-baseline gap-3">
                                    <span className="font-medium text-text">{active.name}</span>
                                    <span className="text-sm text-muted">
                                        {stateLabel[active.state as 'sending' | 'drawing']}
                                    </span>
                                </div>
                                <Button variant="danger" onClick={() => setConfirming(active)}>
                                    Cancel
                                </Button>
                            </div>
                            <div
                                role="progressbar"
                                aria-label="Job progress"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={pct}
                                className="h-2 overflow-hidden rounded-full bg-surface-2"
                            >
                                <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-muted">
                                <span>
                                    {formatKb(p?.bytesSent ?? active.bytesSent)} of{' '}
                                    {formatKb(p?.bytesTotal ?? active.bytes)} KB
                                </span>
                                <span>{clock(elapsed)} elapsed</span>
                                {active.stats && (
                                    <span>
                                        about{' '}
                                        {formatDuration(Math.max(0, active.stats.estimatedSeconds - elapsed)).replace(
                                            '~',
                                            ''
                                        )}{' '}
                                        left
                                    </span>
                                )}
                            </div>
                        </div>
                    </Panel>
                )}
                {queued.length > 0 && (
                    <Panel title="Queued">
                        <ol className="flex flex-col divide-y divide-line">
                            {queued.map((j) => (
                                <li
                                    key={j.id}
                                    className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                                >
                                    <span className="font-medium text-text">{j.name}</span>
                                    <span className="ml-auto font-mono text-xs tabular-nums text-muted">
                                        {formatKb(j.bytes)} KB
                                        {j.stats ? ` · ${formatDuration(j.stats.estimatedSeconds)}` : ''}
                                    </span>
                                    <Button variant="ghost" onClick={() => cancel(j)}>
                                        Cancel
                                    </Button>
                                </li>
                            ))}
                        </ol>
                    </Panel>
                )}
                {history.length > 0 && (
                    <Panel title="History">
                        <table className="w-full text-left text-sm">
                            <thead className="text-xs text-muted">
                                <tr>
                                    <th className="pb-2 font-medium">Name</th>
                                    <th className="pb-2 font-medium">Result</th>
                                    <th className="pb-2 font-medium">Finished</th>
                                    <th className="pb-2 font-medium">Duration</th>
                                    <th className="pb-2 font-medium">Pen down</th>
                                </tr>
                            </thead>
                            <tbody>
                                {history.map((j) => {
                                    const r = result[j.state as keyof typeof result]
                                    const secs = jobSeconds(j, now)
                                    return (
                                        <tr key={j.id} className="border-t border-line align-top">
                                            <td className="py-2 pr-3 text-text">{j.name}</td>
                                            <td className="py-2 pr-3">
                                                <span className="flex items-center gap-2">
                                                    <StatusDot tone={r.tone} label={r.label} />
                                                    <span>{r.label}</span>
                                                </span>
                                                {j.state === 'failed' && j.error && (
                                                    <p className="mt-1 text-xs text-danger">{j.error}</p>
                                                )}
                                            </td>
                                            <td className="py-2 pr-3 font-mono tabular-nums">
                                                {finishedAt(j.finishedAt, now)}
                                            </td>
                                            <td className="py-2 pr-3 font-mono tabular-nums">
                                                {secs === null ? '—' : clock(secs)}
                                            </td>
                                            <td className="py-2 font-mono tabular-nums">
                                                {j.stats ? `${(j.stats.penDownMm / 1000).toFixed(2)} m` : '—'}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </Panel>
                )}
            </>
        )
    }

    return (
        <div className="h-full overflow-y-auto p-6">
            <div className="mx-auto flex max-w-[48rem] flex-col gap-4">
                <header>
                    <h1 className="text-lg font-semibold text-text">Jobs</h1>
                    {plotter && <p className="text-sm text-muted">{plotter.name}</p>}
                </header>
                {body}
            </div>
            <ConfirmDialog
                open={confirming !== null}
                title={`Cancel “${confirming?.name ?? ''}”?`}
                description="This stops the plot on the paper."
                confirmLabel="Cancel job"
                tone="danger"
                onConfirm={() => confirming && cancel(confirming)}
                onOpenChange={(o) => !o && setConfirming(null)}
            />
        </div>
    )
}

import { useMemo, useState } from 'react'
import { NothingToPlotError, preparePlot, type Matrix, type PlotResult } from '@xpen/plot'
import { Button, ErrorNote, Panel, Readout } from '@xpen/ui'
import type { Mode } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { unpackGeometry, type PackedGeometry } from '@xpen/vector/packed'
import { errorMessage } from '../../lib/errors'
import { formatDuration, formatKb } from '../../lib/numbers'
import { exportFileName, saveFile } from '../../lib/save-file'
import { calibrationFor, profileFor, selectedPlotter, useServer } from '../../state/server'
import { usePens } from '../../state/pens'
import { designCalibration, useSettings } from '../../state/settings'
import { plotReadiness } from './plot-readiness'

const pad = (n: number) => String(n).padStart(2, '0')

/** No offset copies; one shared array, so it never looks like a change. */
const NO_COPIES: PackedGeometry[] = []

/**
 * The distinct pens of `parts`, in plot order: the pens of the last part first, then each earlier part's new pens,
 * each part in rising slot order. With [original, copy 1, copy 2, copy 3] the last copy plots first and the original
 * last, whatever pens they use.
 */
function pensUsed(parts: PackedGeometry[]): number[] {
    const used = new Set<number>()
    for (const g of [...parts].reverse()) for (const p of [...new Set(g.pens)].sort((a, b) => a - b)) used.add(p)
    return [...used]
}

/**
 * Plots the Studio's artwork: prepares it, shows what will happen, and sends it on confirmation. The offset copies
 * (already on their own pens) go in the same job before the original, the last copy first.
 */
export function PlotPanel({
    toolName,
    mode = 'lineArt',
    geometry,
    frame,
    copies = NO_COPIES,
    computing,
    error,
}: {
    toolName: string
    /** The Studio's preview mode; the plot is always the line art. */
    mode?: Mode
    /** Frame-local mm (`ToolOutput.geometry`). */
    geometry: PackedGeometry
    /** Sheet mm: its origin places the geometry on the sheet. */
    frame: Rect
    /** The offset copies' line art (frame-local mm, on their mapped pens), plotted before the original, the last copy first. */
    copies?: PackedGeometry[]
    /** True while the artwork or an offset copy is recomputing. */
    computing: boolean
    error: string | null
}) {
    const connection = useServer((s) => s.connection)
    const plotter = useServer(selectedPlotter)
    const profile = useServer((s) => profileFor(s, plotter))
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const submitJob = useServer((s) => s.submitJob)
    const sheet = useSettings((s) => s.sheet)
    const marginMm = useSettings((s) => s.marginMm)
    const calibration = calibrationFor(plotter, status?.paperMode ?? null)
    const penStyles = usePens()
    const used = useMemo(() => pensUsed([geometry, ...copies]), [geometry, copies])

    const [plan, setPlan] = useState<PlotResult | null>(null)
    const [failure, setFailure] = useState<string | null>(null)
    const [sent, setSent] = useState(false)
    const [sending, setSending] = useState(false)
    const [savedName, setSavedName] = useState<string | null>(null)
    const plotterId = plotter?.id ?? null

    // A summary belongs to the artwork (and where it sits on the sheet) and plotter it was prepared for: reset when
    // they change.
    const { x: fx, y: fy } = frame
    const [seen, setSeen] = useState({ geometry, copies, fx, fy, plotterId, computing })
    if (
        seen.geometry !== geometry ||
        seen.copies !== copies ||
        seen.fx !== fx ||
        seen.fy !== fy ||
        seen.plotterId !== plotterId ||
        seen.computing !== computing
    ) {
        setSeen({ geometry, copies, fx, fy, plotterId, computing })
        setPlan(null)
        setFailure(null)
        setSent(false)
        setSavedName(null)
    }

    const readiness = plotReadiness({
        connection,
        plotter,
        profile,
        status,
        calibration,
        sheet,
        computing,
        error,
        geometryCount: geometry.ends.length,
        penCount: used.length,
    })

    function prepare() {
        if (!readiness.ok || !plotter || !profile || !status?.limits || !calibration) return
        setSent(false)
        setSavedName(null)
        setFailure(null)
        const limits = status.limits
        try {
            setPlan(
                preparePlot({
                    // Sheet mm: the frame origin is added only now, when the user starts a plot.
                    geometry: [geometry, ...copies].flatMap((g) => unpackGeometry(g, fx, fy)),
                    sheet,
                    marginMm,
                    profile,
                    calibration: designCalibration(calibration.matrix as Matrix, sheet),
                    limits,
                    speed: plotter.defaultSpeed ?? undefined,
                    optimize: { penOrder: used },
                })
            )
        } catch (e) {
            setPlan(null)
            setFailure(e instanceof NothingToPlotError ? 'Nothing to plot inside the plottable area.' : errorMessage(e))
        }
    }

    async function send() {
        if (!plan || !plotter) return
        const now = new Date()
        setFailure(null)
        setSending(true)
        try {
            await submitJob(plotter.id, {
                name: `${toolName} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
                language: plan.language,
                payload: plan.payload,
                stats: plan.stats,
            })
            setSavedName(null)
            setSent(true)
            setPlan(null)
        } catch (e) {
            setFailure(errorMessage(e))
        } finally {
            setSending(false)
        }
    }

    async function saveHpgl() {
        if (!plan) return
        setFailure(null)
        try {
            const result = await saveFile({
                suggestedName: exportFileName(toolName, 'hpgl', new Date()),
                filter: { name: 'HPGL', extensions: ['hpgl', 'plt'] },
                data: plan.payload,
            })
            if (result.status === 'saved') setSavedName(result.name)
        } catch (e) {
            setFailure(errorMessage(e))
        }
    }

    const cut = plan ? plan.clipped.sheetMm + plan.clipped.deviceMm : 0

    return (
        <Panel title="Output">
            <div className="flex flex-col gap-3">
                {plan ? (
                    <>
                        <ul className="flex flex-col gap-1 text-sm">
                            {used.map((n) => {
                                const pen = penStyles[n - 1]
                                return (
                                    <li key={n} className="flex items-center gap-2">
                                        <span
                                            aria-hidden="true"
                                            className="size-3 rounded-full border border-line"
                                            style={{ background: pen?.color }}
                                        />
                                        <span>Pen {n}</span>
                                        <span className="text-muted">
                                            {pen?.color} · {pen?.widthMm} mm
                                        </span>
                                    </li>
                                )
                            })}
                        </ul>
                        <div className="grid grid-cols-2 gap-3">
                            <Readout label="Pen down" value={(plan.stats.penDownMm / 1000).toFixed(2)} unit="m" />
                            <Readout label="Travel" value={(plan.stats.penUpMm / 1000).toFixed(2)} unit="m" />
                            <Readout label="Time" value={formatDuration(plan.stats.estimatedSeconds)} />
                            <Readout label="Size" value={formatKb(plan.payload.length)} unit="KB" />
                        </div>
                        {mode === 'color' && <p className="text-sm text-muted">Plots the line-art version.</p>}
                        {cut > 0.05 && (
                            <p className="text-sm text-warn">
                                {cut.toFixed(1)} mm of line lies outside the plottable area and will not be drawn.
                            </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                            <Button variant="primary" loading={sending} onClick={() => void send()}>
                                Send to plotter
                            </Button>
                            <Button disabled={sending} onClick={() => void saveHpgl()}>
                                Save HPGL…
                            </Button>
                            <Button
                                variant="ghost"
                                disabled={sending}
                                onClick={() => {
                                    setPlan(null)
                                    setSavedName(null)
                                    setSent(false)
                                }}
                            >
                                Cancel
                            </Button>
                        </div>
                    </>
                ) : (
                    <>
                        <Button variant="primary" disabled={!readiness.ok} onClick={prepare}>
                            {copies.length === 0
                                ? 'Plot'
                                : copies.length === 1
                                  ? 'Plot original + offset copy'
                                  : `Plot original + ${copies.length} offset copies`}
                        </Button>
                        {!readiness.ok && <p className="text-sm text-muted">{readiness.reason}</p>}
                    </>
                )}
                {savedName && <p className="text-sm text-muted">Saved {savedName}</p>}
                {sent && !plan && <p className="text-sm text-muted">Sent — follow it on the Jobs screen.</p>}
                {failure && <ErrorNote>{failure}</ErrorNote>}
            </div>
        </Panel>
    )
}

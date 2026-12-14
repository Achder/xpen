import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Job, Limits } from '@xpen/api-client'
import { calibrationPlot, preparePlot, verificationGeometry, type AffineDiagnostics, type Matrix } from '@xpen/plot'
import { Button, ErrorNote, IconButton, NumberField, Panel, Readout } from '@xpen/ui'
import { errorMessage } from '../../../lib/errors'
import { parseMm } from '../../../lib/numbers'
import { profileFor, selectedPlotter, useServer } from '../../../state/server'
import { SHEET_NAMES, plotterSheet, sheetLabel, sheetMismatch, useSettings } from '../../../state/settings'
import { MeasureDiagram } from './MeasureDiagram'
import { parseMeasurements, planVerification, solveCalibration, upsertCalibration, type VerifyPlan } from './wizard'

type Step = 'load' | 'crosses' | 'measure' | 'review' | 'verify'
const STEPS: { id: Step; title: string }[] = [
    { id: 'load', title: 'Load paper' },
    { id: 'crosses', title: 'Plot crosses' },
    { id: 'measure', title: 'Measure' },
    { id: 'review', title: 'Review' },
    { id: 'verify', title: 'Verify' },
]
const FIELDS = [1, 2, 3].flatMap((n) => [`Cross ${n} from left`, `Cross ${n} from bottom`])
const EMPTY_INPUTS = FIELDS.map(() => '')
const NO_ERRORS: (string | null)[] = FIELDS.map(() => null)
const IMPLAUSIBLE =
    "These numbers don't look like a real calibration (scale must be within 3 % and skew within 1°). Re-measure before saving."

/** What the wizard wants the preview canvas to show; `targets` are device units. */
export interface WizardPreview {
    targets?: [number, number][]
    calibration?: Matrix
}

/** Fixed decimals without a stray "-0.00". */
function fixed(v: number, digits: number): string {
    const s = v.toFixed(digits)
    return Number(s) === 0 ? (0).toFixed(digits) : s
}

type Probe = { paperMode: string | null; limits: Limits }

function sameProbe(a: Probe, b: Probe): boolean {
    return (
        a.paperMode === b.paperMode &&
        a.limits.xmin === b.limits.xmin &&
        a.limits.ymin === b.limits.ymin &&
        a.limits.xmax === b.limits.xmax &&
        a.limits.ymax === b.limits.ymax
    )
}

/** A readable reason when the job ended without drawing, else null. */
function jobFailure(job: Job | null): string | null {
    if (job?.state === 'failed') return job.error ?? 'The job failed.'
    if (job?.state === 'cancelled') return job.error ?? 'The job was cancelled.'
    return null
}

/** Progress line for a wizard job; failures are shown by the caller as an ErrorNote. */
function JobLine({ job, label }: { job: Job | null; label: string }) {
    if (!job || jobFailure(job)) return null
    if (job.state === 'done') return <p className="text-xs text-ok">{label}: done.</p>
    return <p className="text-xs text-muted">{`${label}: ${job.state}…`}</p>
}

export function CalibrationWizard({
    onClose,
    onPreview,
}: {
    onClose(): void
    onPreview(preview: WizardPreview): void
}) {
    const plotter = useServer(selectedPlotter)
    const profile = useServer((s) => profileFor(s, plotter))
    const online = useServer((s) => s.connection === 'online')
    const statusMode = useServer((s) => (plotter ? (s.status[plotter.id]?.paperMode ?? null) : null))
    const control = useServer((s) => s.control)
    const submitJob = useServer((s) => s.submitJob)
    const savePlotter = useServer((s) => s.savePlotter)
    const sheet = useSettings((s) => s.sheet)
    const marginMm = useSettings((s) => s.marginMm)
    const setMargin = useSettings((s) => s.setMargin)
    const setSheetPreset = useSettings((s) => s.setSheetPreset)

    const [step, setStep] = useState<Step>('load')
    const [probe, setProbe] = useState<Probe | null>(null)
    const [crossJobId, setCrossJobId] = useState<string | null>(null)
    const [inputs, setInputs] = useState(EMPTY_INPUTS)
    const [fieldErrors, setFieldErrors] = useState(NO_ERRORS)
    const [solution, setSolution] = useState<{ matrix: Matrix; diagnostics: AffineDiagnostics } | null>(null)
    const [marginText, setMarginText] = useState(String(marginMm))
    const [verify, setVerify] = useState<{ plan: VerifyPlan; jobId: string } | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [pending, setPending] = useState(false)

    const plotterId = plotter?.id ?? ''
    const findJob = (jobs: Job[] | undefined, jobId: string | null) =>
        jobId === null ? null : (jobs?.find((j) => j.id === jobId) ?? null)
    const crossJob = useServer((s) => findJob(s.jobs[plotterId], crossJobId))
    const verifyJob = useServer((s) => findJob(s.jobs[plotterId], verify?.jobId ?? null))

    const crosses = useMemo(() => {
        if (!profile || !probe) return null
        try {
            return { plot: calibrationPlot(profile, probe.limits) }
        } catch (e) {
            return { error: errorMessage(e) }
        }
    }, [profile, probe])
    const plot = crosses && 'plot' in crosses ? crosses.plot : null

    const showTargets = step === 'crosses' || step === 'measure' || step === 'review'
    const targets = showTargets ? plot?.targets : undefined
    const previewMatrix = step === 'review' || step === 'verify' ? solution?.matrix : undefined
    useEffect(() => {
        onPreview({ targets, calibration: previewMatrix })
    }, [onPreview, targets, previewMatrix])

    if (!plotter || !profile) {
        return <Panel title="Calibrate">Select a plotter with a known profile first.</Panel>
    }
    const id = plotter.id
    const u = profile.unitsPerMm
    const modeId = probe ? probe.paperMode : statusMode
    const modeName = (mode: string | null) =>
        mode === null ? null : (profile.paperModes.find((m) => m.id === mode)?.name ?? mode)
    const index = STEPS.findIndex((s) => s.id === step)

    function go(next: Step) {
        setError(null)
        setStep(next)
    }

    async function run(fn: () => Promise<void>) {
        setError(null)
        setPending(true)
        try {
            await fn()
        } catch (e) {
            setError(errorMessage(e))
        } finally {
            setPending(false)
        }
    }

    const doProbe = () =>
        run(async () => {
            const res = await control(id, { type: 'probe' })
            if (res.type !== 'probed') return
            const next = { paperMode: res.paperMode, limits: res.limits }
            if (probe && !sameProbe(probe, next)) {
                // Different paper: the crosses and measurements belong to the old drawing area.
                setCrossJobId(null)
                setInputs(EMPTY_INPUTS)
                setFieldErrors(NO_ERRORS)
                setSolution(null)
            }
            setProbe(next)
        })

    const plotCrosses = () =>
        run(async () => {
            if (!plot) return
            const { language, payload, stats } = plot
            const job = await submitJob(id, { name: 'calibration-crosses', language, payload, stats })
            setCrossJobId(job.id)
        })

    function solve() {
        if (!plot) return
        setError(null)
        const parsed = parseMeasurements(inputs)
        if ('errors' in parsed) {
            setFieldErrors(parsed.errors)
            return
        }
        const result = solveCalibration(plot.targets, parsed.values, u)
        if ('error' in result) {
            setError(result.error)
            return
        }
        setSolution(result)
        go('review')
    }

    const save = () =>
        run(async () => {
            if (!solution || !solution.diagnostics.plausible || !probe?.paperMode) return
            await savePlotter(upsertCalibration(plotter, probe.paperMode, solution.matrix, new Date()))
            go('verify')
        })

    const plotVerification = () =>
        run(async () => {
            if (!solution || !probe) return
            // The calibration is in the sheet as it lies on the plotter (A3 landscape).
            const onPlotter = plotterSheet(sheet)
            const plan = planVerification(probe.limits, solution.matrix, onPlotter, marginMm)
            const { geometry } = verificationGeometry(plan.area)
            const res = preparePlot({
                geometry,
                sheet: onPlotter,
                marginMm,
                profile,
                calibration: solution.matrix,
                limits: probe.limits,
                speed: plotter.defaultSpeed ?? undefined,
            })
            const job = await submitJob(id, {
                name: 'calibration-verify',
                language: res.language,
                payload: res.payload,
                stats: res.stats,
            })
            setVerify({ plan, jobId: job.id })
        })

    function repeat() {
        setInputs(EMPTY_INPUTS)
        setFieldErrors(NO_ERRORS)
        setSolution(null)
        setVerify(null)
        setCrossJobId(null)
        go('crosses')
    }

    function setInput(i: number, value: string) {
        setInputs((prev) => prev.map((v, j) => (j === i ? value : v)))
        setFieldErrors((prev) => prev.map((v, j) => (j === i ? null : v)))
    }

    const back = (to: Step) => (
        <Button variant="ghost" onClick={() => go(to)}>
            Back
        </Button>
    )
    const nextButton = (enabled: boolean, to: Step) => (
        <Button variant="primary" disabled={!enabled} onClick={() => go(to)}>
            Next
        </Button>
    )

    let body: ReactNode
    switch (step) {
        case 'load':
            body = (
                <>
                    <p className="text-sm text-text">
                        Load a sheet with its left edge under the holder bar and its bottom edge on the marking.
                    </p>
                    <Button disabled={!online} loading={pending} onClick={() => void doProbe()}>
                        Probe plotter
                    </Button>
                    {probe && <Readout label="Paper mode" value={modeName(probe.paperMode) ?? 'Unknown'} />}
                    {probe && probe.paperMode === null && (
                        <ErrorNote>Unknown paper mode — check the paper size switch and probe again</ErrorNote>
                    )}
                    {error && <ErrorNote>{error}</ErrorNote>}
                    <div className="flex justify-end">{nextButton(!!probe?.paperMode, 'crosses')}</div>
                </>
            )
            break

        case 'crosses': {
            const failure = jobFailure(crossJob)
            const running = crossJob !== null && !failure && crossJob.state !== 'done'
            body = (
                <>
                    <p className="text-sm text-text">
                        The plotter draws three crosses near the corners of its drawing area.
                    </p>
                    {crosses && 'error' in crosses && <ErrorNote>{crosses.error}</ErrorNote>}
                    {failure ? (
                        <>
                            <ErrorNote>{failure}</ErrorNote>
                            <Button disabled={!online} loading={pending} onClick={() => void plotCrosses()}>
                                Try again
                            </Button>
                        </>
                    ) : (
                        <Button
                            disabled={!online || !plot || running || crossJob?.state === 'done'}
                            loading={pending}
                            onClick={() => void plotCrosses()}
                        >
                            Plot crosses
                        </Button>
                    )}
                    <JobLine job={crossJob} label="Crosses" />
                    {error && <ErrorNote>{error}</ErrorNote>}
                    <div className="flex justify-between">
                        {back('load')}
                        {nextButton(crossJob?.state === 'done', 'measure')}
                    </div>
                </>
            )
            break
        }

        case 'measure':
            body = (
                <>
                    <MeasureDiagram />
                    <p className="text-sm text-text">
                        Cross 1 has one square next to it, cross 2 two, cross 3 three. Measure each cross centre from
                        the paper&apos;s left edge and bottom edge.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                        {FIELDS.map((label, i) => (
                            <NumberField
                                key={label}
                                label={label}
                                value={inputs[i]}
                                unit="mm"
                                onChange={(v) => setInput(i, v)}
                                error={fieldErrors[i] ?? undefined}
                            />
                        ))}
                    </div>
                    {error && <ErrorNote>{error}</ErrorNote>}
                    <div className="flex justify-between">
                        {back('crosses')}
                        <Button variant="primary" onClick={solve}>
                            Solve
                        </Button>
                    </div>
                </>
            )
            break

        case 'review': {
            const d = solution?.diagnostics
            body = d && (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <Readout label="Scale X" value={`${fixed((d.scaleX / u) * 100, 2)} %`} />
                        <Readout label="Scale Y" value={`${fixed((d.scaleY / u) * 100, 2)} %`} />
                        <Readout label="Skew" value={`${fixed(d.skewDeg, 2)}°`} />
                        <Readout label="Rotation" value={`${fixed(d.rotationDeg, 1)}°`} />
                        <Readout label="Mirrored" value={d.mirrored ? 'yes' : 'no'} />
                    </div>
                    {!d.plausible && <ErrorNote>{IMPLAUSIBLE}</ErrorNote>}
                    {error && <ErrorNote>{error}</ErrorNote>}
                    <div className="flex justify-between">
                        {back('measure')}
                        <Button
                            variant="primary"
                            disabled={!online || !d.plausible}
                            loading={pending}
                            onClick={() => void save()}
                        >
                            Save
                        </Button>
                    </div>
                </>
            )
            break
        }

        case 'verify': {
            const marginValue = parseMm(marginText)
            const marginError = marginValue === null || marginValue < 0 ? 'Enter a number in mm' : undefined
            const fmt = (mm: number) => fixed(mm, 1)
            const mismatch = sheetMismatch(probe?.paperMode ?? null, sheet)
            body = (
                <>
                    <p className="text-sm text-text">
                        Calibration saved. Plot a rectangle with rulers to check it on paper.
                    </p>
                    <NumberField
                        label="Margin"
                        value={marginText}
                        unit="mm"
                        onChange={(v) => {
                            setMarginText(v)
                            const n = parseMm(v)
                            if (n !== null && n >= 0) setMargin(n)
                        }}
                        error={marginError}
                    />
                    {mismatch && (
                        <>
                            <ErrorNote>
                                {`The sheet setting (${sheetLabel(sheet)}) is larger than the loaded paper (${SHEET_NAMES[mismatch.expected]}). The verification drawing would land off the paper.`}
                            </ErrorNote>
                            <Button onClick={() => setSheetPreset(mismatch.expected)}>
                                {`Use ${SHEET_NAMES[mismatch.expected]} sheet`}
                            </Button>
                        </>
                    )}
                    <Button
                        disabled={!online || !!marginError || !!mismatch}
                        loading={pending}
                        onClick={() => void plotVerification()}
                    >
                        Plot verification
                    </Button>
                    <JobLine job={verifyJob} label="Verification" />
                    {jobFailure(verifyJob) && <ErrorNote>{jobFailure(verifyJob)}</ErrorNote>}
                    {error && <ErrorNote>{error}</ErrorNote>}
                    {verify && (
                        <>
                            <ul className="flex list-disc flex-col gap-1 pl-4 font-mono text-xs text-text">
                                <li>{`Rectangle left edge: ${fmt(verify.plan.expected.leftMm)} mm from the paper's left edge`}</li>
                                <li>{`Rectangle bottom edge: ${fmt(verify.plan.expected.bottomMm)} mm from the paper's bottom edge`}</li>
                                <li>{`Horizontal ruler: ${verify.plan.rulerMm.h} mm`}</li>
                                <li>{`Vertical ruler: ${verify.plan.rulerMm.v} mm`}</li>
                            </ul>
                            <p className="text-xs text-muted">Tolerance ±0.5 mm.</p>
                            <div className="flex justify-between">
                                <Button onClick={repeat}>Repeat calibration</Button>
                                <Button variant="primary" onClick={onClose}>
                                    Looks right
                                </Button>
                            </div>
                        </>
                    )}
                </>
            )
            break
        }
    }

    return (
        <Panel
            title={`Calibrate ${modeName(modeId) ?? 'paper'}`}
            actions={<IconButton label="Close calibration" icon={<X size={14} />} onClick={onClose} />}
        >
            <div className="flex flex-col gap-3">
                <p className="font-mono text-xs text-muted">
                    Step {index + 1} of {STEPS.length} · {STEPS[index].title}
                </p>
                {body}
            </div>
        </Panel>
    )
}

import { useRef, useState, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import type { ControlRequest } from '@xpen/api-client'
import type { Matrix } from '@xpen/plot'
import { Button, ErrorNote, IconButton, NumberField, Panel, Readout, Segmented, TextField } from '@xpen/ui'
import { errorMessage } from '../../lib/errors'
import { parseMm } from '../../lib/numbers'
import { plotterSheet, useSettings } from '../../state/settings'
import { activeJob, calibrationFor, profileFor, selectedPlotter, useServer } from '../../state/server'
import { jogDelta, type JogDir } from './jog'

const STEPS = [
    { value: '0.1', label: '0.1' },
    { value: '1', label: '1' },
    { value: '10', label: '10' },
]
const KEYS: Record<string, JogDir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }
const ICONS = { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown }
const JOG_BUTTONS: { dir: JogDir; className: string }[] = [
    { dir: 'up', className: 'col-start-2 row-start-1' },
    { dir: 'left', className: 'col-start-1 row-start-2' },
    { dir: 'right', className: 'col-start-3 row-start-2' },
    { dir: 'down', className: 'col-start-2 row-start-3' },
]
const CORNERS = [
    { name: 'min X, min Y', pick: (l: Limits) => [l.xmin, l.ymin] },
    { name: 'max X, min Y', pick: (l: Limits) => [l.xmax, l.ymin] },
    { name: 'max X, max Y', pick: (l: Limits) => [l.xmax, l.ymax] },
    { name: 'min X, max Y', pick: (l: Limits) => [l.xmin, l.ymax] },
]
type Limits = { xmin: number; ymin: number; xmax: number; ymax: number }

/** Whole device units from a typed value; negatives allowed. */
function parseUnits(text: string): number | null {
    const n = parseMm(text)
    return n === null ? null : Math.round(n) + 0
}

export function JogPanel() {
    const plotter = useServer(selectedPlotter)
    const profile = useServer((s) => profileFor(s, plotter))
    const online = useServer((s) => s.connection === 'online')
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const job = useServer((s) => (plotter ? activeJob(s, plotter.id) : null))
    const control = useServer((s) => s.control)
    const sheetH = plotterSheet(useSettings((s) => s.sheet)).h

    const [step, setStep] = useState('1')
    const [axes, setAxes] = useState<'paper' | 'device'>('paper')
    const [goX, setGoX] = useState('')
    const [goY, setGoY] = useState('')
    const [goErrors, setGoErrors] = useState<{ x?: string; y?: string }>({})
    const [command, setCommand] = useState('')
    const [reply, setReply] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    // Each jog is a slow serial round trip; while one is in flight further jogs are dropped, not queued,
    // so the carriage stops when the user stops pressing.
    const jogging = useRef(false)

    if (!plotter) return <Panel title="Jog">Add a plotter to get started.</Panel>

    const id = plotter.id
    const u = profile?.unitsPerMm ?? 1
    const calibration = calibrationFor(plotter, status?.paperMode ?? null)
    const matrix = calibration ? (calibration.matrix as Matrix) : null
    const frame = matrix && axes === 'paper' ? { calibration: matrix, sheetH } : null
    const disabled = !online || job !== null
    const limits = status?.limits ?? null
    const pos = status?.position ?? null

    async function run(req: ControlRequest) {
        setError(null)
        try {
            return await control(id, req)
        } catch (e) {
            setError(errorMessage(e))
            return null
        }
    }

    function jog(dir: JogDir) {
        if (jogging.current) return
        jogging.current = true
        const { dx, dy } = jogDelta(dir, Number(step), u, frame)
        void run({ type: 'moveBy', dx, dy }).finally(() => {
            jogging.current = false
        })
    }

    function onKeyDown(e: KeyboardEvent) {
        const dir = KEYS[e.key]
        if (!dir || disabled) return
        // Arrow keys belong to text entry and to the segmented controls' own navigation.
        if ((e.target as HTMLElement).closest('input, textarea, [role="radio"], [data-radix-collection-item]')) return
        e.preventDefault()
        // Auto-repeat from a held key would queue moves faster than the plotter can make them.
        if (e.repeat) return
        jog(dir)
    }

    function goTo() {
        const x = parseUnits(goX)
        const y = parseUnits(goY)
        setGoErrors({ x: x === null ? 'Enter a number' : undefined, y: y === null ? 'Enter a number' : undefined })
        if (x === null || y === null) return
        void run({ type: 'moveTo', x, y })
    }

    async function sendQuery() {
        const res = await run({ type: 'query', command })
        if (res?.type === 'reply') setReply(res.reply)
    }

    return (
        <Panel title="Jog">
            <fieldset disabled={disabled} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
                {/* Key handling is a convenience on top of the buttons, which stay the accessible path. */}
                <div role="group" aria-label="Jog pad" onKeyDown={onKeyDown} className="flex flex-col gap-3">
                    {job && <p className="text-xs text-warn">Busy: {job.name}</p>}
                    <div className="grid w-fit grid-cols-3 grid-rows-3 gap-1 self-center">
                        {JOG_BUTTONS.map(({ dir, className }) => {
                            const Icon = ICONS[dir]
                            return (
                                <IconButton
                                    key={dir}
                                    label={`Jog ${dir}`}
                                    icon={<Icon size={16} />}
                                    className={`border border-line ${className}`}
                                    onClick={() => jog(dir)}
                                />
                            )
                        })}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted">Step (mm)</span>
                        <Segmented label="Step" value={step} options={STEPS} onChange={setStep} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted">Axes</span>
                        {matrix ? (
                            <Segmented<'paper' | 'device'>
                                label="Axes"
                                value={axes}
                                options={[
                                    { value: 'paper', label: 'Paper axes' },
                                    { value: 'device', label: 'Device' },
                                ]}
                                onChange={setAxes}
                            />
                        ) : (
                            <span className="font-mono text-xs text-muted">Device axes</span>
                        )}
                    </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">Pen</span>
                    <Segmented
                        label="Pen"
                        value={pos?.penDown ? 'down' : 'up'}
                        options={[
                            { value: 'up', label: 'Up' },
                            { value: 'down', label: 'Down' },
                        ]}
                        onChange={(v) => void run({ type: 'pen', down: v === 'down' })}
                    />
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <Button onClick={() => void run({ type: 'home' })}>Home</Button>
                    {CORNERS.map((c, i) => (
                        <Button
                            key={c.name}
                            disabled={!limits}
                            title={`Corner ${i + 1}: ${c.name}`}
                            onClick={() => {
                                if (!limits) return
                                const [x, y] = c.pick(limits)
                                void run({ type: 'moveTo', x, y })
                            }}
                        >
                            Corner {i + 1}
                        </Button>
                    ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <NumberField label="Go to X" value={goX} onChange={setGoX} error={goErrors.x} unit="units" />
                    <NumberField label="Go to Y" value={goY} onChange={setGoY} error={goErrors.y} unit="units" />
                </div>
                <Button onClick={goTo}>Go to</Button>

                <div className="grid grid-cols-2 gap-2">
                    <Readout label="Device position" value={pos ? `${pos.x}, ${pos.y}` : '—'} />
                    <Readout
                        label="Position"
                        value={pos ? `${(pos.x / u).toFixed(1)}, ${(pos.y / u).toFixed(1)}` : '—'}
                        unit="mm"
                    />
                </div>

                <details className="text-sm">
                    <summary className="cursor-pointer text-xs text-muted">Advanced</summary>
                    <div className="mt-2 flex flex-col gap-2">
                        <TextField label="Raw command" value={command} onChange={setCommand} placeholder="OA;" />
                        <Button disabled={command.trim() === ''} onClick={() => void sendQuery()}>
                            Send
                        </Button>
                        {reply !== null && (
                            <code aria-label="Reply" className="break-all font-mono text-xs text-text">
                                {reply}
                            </code>
                        )}
                    </div>
                </details>

                {error && <ErrorNote>{error}</ErrorNote>}
            </fieldset>
        </Panel>
    )
}

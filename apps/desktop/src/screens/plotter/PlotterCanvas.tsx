import type { Matrix } from '@xpen/plot'
import { calibrationFor, profileFor, selectedPlotter, useServer } from '../../state/server'
import { SHEET_NAMES, plotterSheet, sheetMismatch, useSettings } from '../../state/settings'
import { canvasModel } from './canvas-model'

/**
 * The paper and the plotter's drawing area. `calibration` overrides the stored one when not undefined
 * (Task 9 previews a new matrix); `targets` are device units.
 */
export function PlotterCanvas({ targets, calibration }: { targets?: [number, number][]; calibration?: Matrix | null }) {
    const plotter = useServer(selectedPlotter)
    const profile = useServer((s) => profileFor(s, plotter))
    const status = useServer((s) => (plotter ? s.status[plotter.id] : undefined))
    const sheet = useSettings((s) => s.sheet)
    // The plotter's view: the sheet as it lies on the plotter.
    const onPlotter = plotterSheet(sheet)
    const marginMm = useSettings((s) => s.marginMm)

    const paperMode = status?.paperMode ?? null
    const stored = calibrationFor(plotter, paperMode)
    const matrix = calibration !== undefined ? calibration : stored ? (stored.matrix as Matrix) : null

    const model = canvasModel({
        sheet: onPlotter,
        marginMm,
        limits: status?.limits ?? null,
        unitsPerMm: profile?.unitsPerMm ?? 1,
        calibration: matrix,
        position: status?.position ?? null,
        targets,
    })

    let caption: string
    let warning: string | null = null
    if (model.frame === 'sheet') {
        caption = `Sheet · ${SHEET_NAMES[sheet.preset]} ${onPlotter.w} × ${onPlotter.h} mm`
        const mismatch = sheetMismatch(paperMode, sheet)
        if (mismatch) warning = `Sheet setting is larger than the loaded ${SHEET_NAMES[mismatch.expected]} paper`
    } else if (model.frame === 'device') {
        const modeName = paperMode ? (profile?.paperModes.find((m) => m.id === paperMode)?.name ?? paperMode) : null
        caption = modeName ? `Not calibrated for ${modeName}` : 'Device frame (not calibrated)'
    } else {
        caption = 'Probe the plotter to see its drawing area'
    }

    const [vx, vy, vw, vh] = model.viewBox
    const pairs = (flat: number[]) => flat.flatMap((v, i) => (i % 2 ? [] : [`${v},${flat[i + 1]}`]))
    // The viewBox rectangle with the hard-clip polygon cut out (even-odd), filled with hatching.
    const outside = model.hardClip
        ? `M${vx},${vy}H${vx + vw}V${vy + vh}H${vx}Z M${pairs(model.hardClip).join(' L')}Z`
        : null

    return (
        <div className="relative h-full w-full">
            <div className="absolute left-2 top-2 z-10 flex flex-col gap-0.5 font-mono text-xs">
                <p className="text-muted">{caption}</p>
                {warning && <p className="text-warn">{warning}</p>}
            </div>
            <svg
                role="img"
                aria-label="Plotter preview"
                viewBox={`${vx} ${vy} ${vw} ${vh}`}
                preserveAspectRatio="xMidYMid meet"
                width="100%"
                height="100%"
            >
                <defs>
                    <pattern id="xpen-grid" width="10" height="10" patternUnits="userSpaceOnUse">
                        <path d="M10,0H0V10" fill="none" stroke="#000" strokeOpacity="0.08" strokeWidth="0.2" />
                    </pattern>
                    <pattern
                        id="xpen-hatch"
                        width="3"
                        height="3"
                        patternUnits="userSpaceOnUse"
                        patternTransform="rotate(45)"
                    >
                        <path d="M0,0V3" stroke="#8b8b92" strokeOpacity="0.35" strokeWidth="0.4" />
                    </pattern>
                </defs>
                {model.paper && (
                    <g data-testid="paper">
                        <rect {...model.paper} fill="var(--color-paper)" />
                        <rect {...model.paper} fill="url(#xpen-grid)" />
                    </g>
                )}
                {outside && <path d={outside} fill="url(#xpen-hatch)" fillRule="evenodd" />}
                {model.hardClip && (
                    <polygon
                        points={pairs(model.hardClip).join(' ')}
                        fill="none"
                        stroke="var(--color-muted)"
                        strokeWidth="0.5"
                    />
                )}
                {model.safe && (
                    <rect
                        {...model.safe}
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth="0.5"
                        strokeDasharray="3 2"
                    />
                )}
                {model.targets.map(([x, y], i) => (
                    <g key={i} data-testid="target">
                        <circle cx={x} cy={y} r="3" fill="var(--color-accent)" />
                        <text
                            x={x}
                            y={y}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize="4"
                            fill="var(--color-bg)"
                        >
                            {i + 1}
                        </text>
                    </g>
                ))}
                {model.pen && (
                    <circle
                        data-testid="pen"
                        cx={model.pen[0]}
                        cy={model.pen[1]}
                        r="2.5"
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth="0.8"
                    />
                )}
            </svg>
        </div>
    )
}

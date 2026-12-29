import type { Glyph, Visual } from '@xpen/tools'
import { useId, type ReactNode } from 'react'

// Drawings that show what a control does: a strip above a number control (`ValueVisual`) and a small picture for a
// select option (`OptionGlyph`). Accent strokes are the value; faint strokes are the frame of reference.

const W = 160
const H = 24
const MID = H / 2

const f = (n: number) => Math.round(n * 100) / 100

/** A polyline through `n + 1` samples of y(u), u in 0..1, across x0..x1. */
function curve(y: (u: number) => number, n = 120, x0 = 2, x1 = W - 2): string {
    let d = ''
    for (let i = 0; i <= n; i++) {
        const u = i / n
        d += `${i ? 'L' : 'M'}${f(x0 + u * (x1 - x0))} ${f(y(u))}`
    }
    return d
}

const sine =
    (cycles: number, amp: number, phase = 0) =>
    (u: number) =>
        MID - amp * Math.sin(u * cycles * 2 * Math.PI + phase)

/**
 * The drawing fills the row at the same height, also in a control that takes the full row: it stretches, its strokes do
 * not (`A`, `F`). `shape`: a circle or a page would become another shape, so it stays as it is, in the middle.
 */
function Strip({ shape = false, children }: { shape?: boolean; children: ReactNode }) {
    return (
        <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio={shape ? 'xMidYMid meet' : 'none'}
            aria-hidden="true"
            className="h-6 w-full overflow-visible"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {children}
        </svg>
    )
}

const A = { className: 'stroke-accent', strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' } as const // the value
const F = { className: 'stroke-line', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' } as const // the frame of reference

/**
 * A dot that stays round in a stretched strip: the round caps of a very short line. Not of length 0: that is a special
 * case, which not every engine draws the same.
 */
const Dot = ({ x, y, r }: { x: number; y: number; r: number }) => (
    <path d={`M${x} ${y}h0.01`} {...A} strokeWidth={2 * r} />
)

export interface ValueVisualProps {
    kind: Visual
    value: number
    min: number
    max: number
}

/** A live drawing of the value: it redraws as the control moves. */
export function ValueVisual({ kind, value, min, max }: ValueVisualProps) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    const t = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
    // Signed amount: -1..1 around zero when the range spans zero, else the same as t.
    const s = min < 0 && max > 0 ? (value >= 0 ? value / max : -value / min) : t
    switch (kind) {
        case 'frequency':
            return (
                <Strip>
                    {/* A range that spans zero: the size of the value sets the cycles, its sign flips the wave. */}
                    <path
                        d={curve(min < 0 ? sine(0.25 + Math.abs(s) * 9.75, s < 0 ? -8 : 8) : sine(0.5 + t * 9.5, 8))}
                        {...A}
                    />
                </Strip>
            )
        case 'amplitude':
            return (
                <Strip>
                    <line x1={2} x2={W - 2} y1={MID} y2={MID} {...F} strokeDasharray="2 3" />
                    <path d={curve(sine(3, s * 10))} {...A} />
                </Strip>
            )
        case 'phase': {
            const p = t * 2 * Math.PI
            return (
                <Strip>
                    <path d={curve(sine(2, 8))} {...F} />
                    <path d={curve(sine(2, 8, p))} {...A} />
                    <Dot x={2} y={sine(2, 8, p)(0)} r={2.5} />
                </Strip>
            )
        }
        case 'count': {
            const n = Math.round(1 + Math.pow(t, 0.7) * 39)
            return (
                <Strip>
                    {Array.from({ length: n }, (_, i) => {
                        const x = n === 1 ? W / 2 : 4 + (i * (W - 8)) / (n - 1)
                        return <line key={i} x1={x} x2={x} y1={5} y2={H - 5} {...A} strokeWidth={1.2} />
                    })}
                </Strip>
            )
        }
        case 'spacing': {
            const gap = 4 + t * 16
            const lines = []
            for (let x = -H; x < W + H; x += gap) lines.push(x)
            return (
                <Strip>
                    <clipPath id={id}>
                        <rect x={0} y={2} width={W} height={H - 4} rx={3} />
                    </clipPath>
                    <g clipPath={`url(#${id})`}>
                        {lines.map((x) => (
                            <line key={x} x1={x} x2={x + H} y1={H} y2={0} {...A} strokeWidth={1} />
                        ))}
                    </g>
                </Strip>
            )
        }
        case 'stroke':
            return (
                <Strip>
                    <path d={curve(sine(1, 4), 60, 10, W - 10)} {...A} strokeWidth={0.4 + t * 9} />
                </Strip>
            )
        case 'size':
            return (
                <Strip shape>
                    <circle cx={W / 2} cy={MID} r={11} {...F} strokeDasharray="2 2" />
                    <circle cx={W / 2} cy={MID} r={0.8 + t * 10.2} {...A} />
                </Strip>
            )
        case 'noise': {
            const k = 1 + t * 7
            const y = (u: number) =>
                MID -
                4.5 * Math.sin(u * k * 5.1 + 1.3) -
                2.6 * Math.sin(u * k * 11.7 + 0.4) -
                1.4 * Math.sin(u * k * 23.3 + 2.1) -
                0.8 * Math.sin(u * k * 47.9 + 0.9)
            return (
                <Strip>
                    <path d={curve(y, 240)} {...A} strokeWidth={1.2} />
                </Strip>
            )
        }
        case 'detail': {
            const n = Math.round(3 + t * 45)
            return (
                <Strip>
                    <path d={curve(sine(2, 8), 240)} {...F} />
                    <path d={curve(sine(2, 8), n)} {...A} />
                </Strip>
            )
        }
        case 'taper': {
            const narrow = 9 * (1 - Math.abs(s) * 0.95)
            const [l, r] = s >= 0 ? [9, narrow] : [narrow, 9]
            return (
                <Strip>
                    <path d={`M10 ${MID - l} L${W - 10} ${MID - r} L${W - 10} ${MID + r} L10 ${MID + l} Z`} {...A} />
                </Strip>
            )
        }
        case 'bend':
            return (
                <Strip>
                    <line x1={10} x2={W - 10} y1={MID} y2={MID} {...F} strokeDasharray="2 3" />
                    <path d={`M10 ${MID} Q${W / 2} ${MID - s * 22} ${W - 10} ${MID}`} {...A} />
                </Strip>
            )
        case 'twist': {
            const turns = Math.abs(s) * 4
            const edge = (sign: number) => (u: number) => MID + sign * 8 * Math.cos(u * turns * Math.PI)
            return (
                <Strip>
                    <path d={curve(edge(1), 120, 10, W - 10)} {...A} />
                    <path d={curve(edge(-1), 120, 10, W - 10)} {...A} strokeOpacity={0.5} />
                </Strip>
            )
        }
        case 'skew': {
            const d = s * 14
            return (
                <Strip shape>
                    <rect x={W / 2 - 22} y={3} width={44} height={H - 6} {...F} strokeDasharray="2 2" />
                    <path
                        d={`M${W / 2 - 22 + d} 3 L${W / 2 + 22 + d} 3 L${W / 2 + 22 - d} ${H - 3} L${W / 2 - 22 - d} ${H - 3} Z`}
                        {...A}
                    />
                </Strip>
            )
        }
        case 'offset': {
            const x = W / 2 + s * (W / 2 - 8)
            return (
                <Strip>
                    <line x1={6} x2={W - 6} y1={MID} y2={MID} {...F} />
                    <line x1={W / 2} x2={W / 2} y1={MID - 5} y2={MID + 5} {...F} />
                    <line x1={W / 2} x2={x} y1={MID} y2={MID} {...A} />
                    <Dot x={x} y={MID} r={3.5} />
                </Strip>
            )
        }
        case 'margin': {
            const bw = 34
            const bh = H - 2
            const m = t * 9
            return (
                <Strip shape>
                    <rect x={W / 2 - bw / 2} y={1} width={bw} height={bh} rx={1} {...F} />
                    <rect
                        x={W / 2 - bw / 2 + m}
                        y={1 + m}
                        width={Math.max(1, bw - 2 * m)}
                        height={Math.max(1, bh - 2 * m)}
                        {...A}
                    />
                </Strip>
            )
        }
        case 'sharpness': {
            const p = 0.4 + t * 5
            const y = (u: number) => H - 3 - (H - 6) * Math.pow(1 - Math.abs(u * 2 - 1), p)
            return (
                <Strip>
                    <path d={curve(y, 160, W / 2 - 40, W / 2 + 40)} {...A} />
                </Strip>
            )
        }
        case 'perspective': {
            const k = 1 - t * 0.85
            return (
                <Strip>
                    {[-3, -2, -1, 0, 1, 2, 3].map((i) => (
                        <line
                            key={i}
                            x1={W / 2 + i * 20}
                            y1={H - 2}
                            x2={W / 2 + i * 20 * k}
                            y2={2}
                            {...A}
                            strokeWidth={1}
                        />
                    ))}
                    {[2, 8, 14, H - 2].map((y) => {
                        const half = 60 * (k + (1 - k) * ((y - 2) / (H - 4)))
                        return <line key={y} x1={W / 2 - half} x2={W / 2 + half} y1={y} y2={y} {...F} />
                    })}
                </Strip>
            )
        }
        case 'warp':
            return (
                <Strip>
                    {[4, 9, 14, 19].map((y, i) => (
                        <path
                            key={y}
                            d={curve((u) => y + t * 4 * Math.sin(u * 7 + i * 1.7) * Math.sin(u * 3 + i), 80)}
                            {...A}
                            strokeWidth={1}
                        />
                    ))}
                </Strip>
            )
        case 'softness': {
            const half = 1 + t * 45
            return (
                <Strip>
                    <linearGradient
                        id={id}
                        x1={W / 2 - half}
                        x2={W / 2 + half}
                        y1={0}
                        y2={0}
                        gradientUnits="userSpaceOnUse"
                    >
                        <stop offset="0" stopColor="var(--color-accent)" />
                        <stop offset="1" stopColor="var(--color-accent)" stopOpacity="0" />
                    </linearGradient>
                    <rect x={10} y={4} width={W - 20} height={H - 8} rx={2} fill={`url(#${id})`} />
                </Strip>
            )
        }
        case 'polygon': {
            const n = Math.max(3, Math.round(value))
            const pts = Array.from({ length: n }, (_, i) => {
                const a = Math.PI / 2 + Math.PI / n + (i * 2 * Math.PI) / n // a flat side at the bottom
                return `${f(W / 2 + 10.5 * Math.cos(a))},${f(MID + 10.5 * Math.sin(a))}`
            })
            return (
                <Strip shape>
                    <polygon points={pts.join(' ')} {...A} />
                </Strip>
            )
        }
        case 'stretch':
            return (
                <Strip shape>
                    <circle cx={W / 2} cy={MID} r={10} {...F} strokeDasharray="2 2" />
                    <ellipse cx={W / 2} cy={MID} rx={10 * Math.pow(2, s * 1.6)} ry={10} {...A} />
                </Strip>
            )
        case 'hatch':
            // Drawn on the dial face (`HatchFace`), not as a strip.
            return null
    }
}

/** Parallel lines across a dial face at `deg` (0 points right, clockwise). */
export function HatchFace({ deg }: { deg: number }) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    return (
        <svg viewBox="0 0 40 40" aria-hidden="true" className="size-full">
            <clipPath id={id}>
                <circle cx={20} cy={20} r={20} />
            </clipPath>
            <g clipPath={`url(#${id})`} transform={`rotate(${deg} 20 20)`}>
                {[-16, -11, -6, -1, 4, 9, 14, 19].map((y) => (
                    <line
                        key={y}
                        x1={-10}
                        x2={50}
                        y1={20 + y - 1.5}
                        y2={20 + y - 1.5}
                        className="stroke-muted"
                        strokeWidth={1.2}
                    />
                ))}
            </g>
        </svg>
    )
}

const G = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
} as const

function gcurve(y: (u: number) => number, x0 = 2, x1 = 26, n = 48): string {
    let d = ''
    for (let i = 0; i <= n; i++) {
        const u = i / n
        d += `${i ? 'L' : 'M'}${f(x0 + u * (x1 - x0))} ${f(y(u))}`
    }
    return d
}

const tri = (u: number) => 1 - 4 * Math.abs(((u + 0.25) % 1) - 0.5)

/** A 28 × 14 drawing of a select option; it takes the text color, so it follows the option's state. */
export function OptionGlyph({ glyph }: { glyph: Glyph }) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    return (
        <svg viewBox="0 0 28 14" aria-hidden="true" className="h-3.5 w-7 shrink-0">
            {glyphBody(glyph, id)}
        </svg>
    )
}

function glyphBody(glyph: Glyph, id: string): ReactNode {
    switch (glyph) {
        case 'sine':
            return <path d={gcurve((u) => 7 - 5 * Math.sin(u * 4 * Math.PI))} {...G} />
        case 'triangle':
            return <path d="M2 7 L5 2 L11 12 L17 2 L23 12 L26 7" {...G} />
        case 'square':
            return <path d="M2 12 V2 H8 V12 H14 V2 H20 V12 H26" {...G} />
        case 'saw':
            return <path d="M2 12 L8 2 V12 L14 2 V12 L20 2 V12 L26 2" {...G} />
        case 'hills':
            return <path d={gcurve((u) => 12 - 10 * Math.abs(Math.sin(u * 2 * Math.PI)))} {...G} />
        case 'zigzag':
            return <path d={gcurve((u) => 7 - 5 * tri(u * 5), 2, 26, 80)} {...G} />
        case 'scallop':
            return <path d="M2 4 A3 4 0 0 0 8 4 A3 4 0 0 0 14 4 A3 4 0 0 0 20 4 A3 4 0 0 0 26 4" {...G} />
        case 'ellipse':
            return <ellipse cx={14} cy={7} rx={9} ry={5} {...G} />
        case 'polygon':
            return <path d="M14 1.5 L20 5.5 L18 12.5 L10 12.5 L8 5.5 Z" {...G} />
        case 'star':
            return (
                <path
                    d="M14 1 L15.6 5.4 L20.2 5.5 L16.6 8.3 L17.9 12.8 L14 10.1 L10.1 12.8 L11.4 8.3 L7.8 5.5 L12.4 5.4 Z"
                    {...G}
                />
            )
        case 'squircle':
            return (
                <path
                    d="M14 1.5 C19.5 1.5 20.5 2.5 20.5 7 C20.5 11.5 19.5 12.5 14 12.5 C8.5 12.5 7.5 11.5 7.5 7 C7.5 2.5 8.5 1.5 14 1.5 Z"
                    {...G}
                />
            )
        case 'heart':
            return (
                <path
                    d="M14 12.5 C9 9 7.5 7 7.5 4.8 C7.5 3 9 1.5 10.8 1.5 C12.2 1.5 13.3 2.4 14 3.6 C14.7 2.4 15.8 1.5 17.2 1.5 C19 1.5 20.5 3 20.5 4.8 C20.5 7 19 9 14 12.5 Z"
                    {...G}
                />
            )
        case 'none':
            return (
                <>
                    <circle cx={14} cy={7} r={4.5} {...G} />
                    <line x1={10.8} y1={10.2} x2={17.2} y2={3.8} {...G} />
                </>
            )
        case 'line':
            return <line x1={3} x2={25} y1={7} y2={7} {...G} />
        case 'double':
            return <path d="M3 5 H25 M3 9 H25" {...G} />
        case 'wave':
            return <path d={gcurve((u) => 7 - 3 * Math.sin(u * 6 * Math.PI), 3, 25)} {...G} />
        case 'dots':
            return (
                <g fill="currentColor">
                    {[5, 10, 14, 18, 23].map((x) => (
                        <circle key={x} cx={x} cy={7} r={1.2} />
                    ))}
                </g>
            )
        case 'diamond':
            return <path d="M3 7 H10 M18 7 H25 M14 3.5 L17.5 7 L14 10.5 L10.5 7 Z" {...G} />
        case 'box':
            return <rect x={6} y={2} width={16} height={10} rx={0.5} {...G} />
        case 'doubleBox':
            return <path d="M5 1.5 H23 V12.5 H5 Z M7.5 4 H20.5 V10 H7.5 Z" {...G} />
        case 'brackets':
            return <path d="M9 2 H6 V12 H9 M19 2 H22 V12 H19" {...G} />
        case 'rows':
            return <path d="M4 3 H24 M4 7 H24 M4 11 H24" {...G} />
        case 'columns':
            return <path d="M8 2 V12 M14 2 V12 M20 2 V12" {...G} />
        case 'grid':
            return <path d="M4 3 H24 M4 7 H24 M4 11 H24 M8 2 V12 M14 2 V12 M20 2 V12" {...G} strokeWidth={1.1} />
        case 'rings':
            return (
                <>
                    {[7, 12, 17, 22].map((x) => (
                        <ellipse key={x} cx={x} cy={7} rx={1.8} ry={5} {...G} strokeWidth={1.1} />
                    ))}
                </>
            )
        case 'lengthwise':
            return <path d="M4 2.5 H24 M4 5.5 H24 M4 8.5 H24 M4 11.5 H24" {...G} strokeWidth={1.1} />
        case 'both':
            return (
                <>
                    <path d="M4 2.5 H24 M4 7 H24 M4 11.5 H24" {...G} strokeWidth={1} />
                    {[8, 14, 20].map((x) => (
                        <ellipse key={x} cx={x} cy={7} rx={1.6} ry={4.5} {...G} strokeWidth={1} />
                    ))}
                </>
            )
        case 'smooth':
            return <path d={gcurve((u) => 7 - 3.5 * Math.sin(u * 7 + 0.5) - 1.5 * Math.sin(u * 13))} {...G} />
        case 'ridged':
            return <path d={gcurve((u) => 2 + 10 * Math.abs(Math.sin(u * 2.5 * Math.PI + 0.3)), 2, 26, 80)} {...G} />
        case 'billow':
            return <path d={gcurve((u) => 12 - 10 * Math.abs(Math.sin(u * 2.5 * Math.PI + 0.3)), 2, 26, 80)} {...G} />
        case 'stepped':
            return <path d="M2 11 H7 V8 H12 V5 H16 V9 H21 V3 H26" {...G} />
        case 'outline':
            return <circle cx={14} cy={7} r={5.5} {...G} />
        case 'hatch':
        case 'cross':
        case 'hatchOnly':
            return (
                <>
                    <clipPath id={id}>
                        <circle cx={14} cy={7} r={5.5} />
                    </clipPath>
                    <g clipPath={`url(#${id})`}>
                        <path d="M6 9 L12 1 M8 13 L18 1 M12 15 L22 3 M16 15 L22 7" {...G} strokeWidth={0.9} />
                        {glyph === 'cross' && (
                            <path d="M6 5 L12 13 M8 1 L18 15 M12 -1 L22 11 M16 -1 L22 7" {...G} strokeWidth={0.9} />
                        )}
                    </g>
                    {glyph !== 'hatchOnly' && <circle cx={14} cy={7} r={5.5} {...G} />}
                </>
            )
        case 'torus':
            return (
                <path
                    d="M14 2 C20 2 21 9 17 11.5 C13 14 8 9 10.5 5.5 C13 2 18.5 5 17.5 9 C16.5 13 9 12 7.5 8.5 C6 5 9 2 14 2 Z"
                    {...G}
                    strokeWidth={1.1}
                />
            )
        case 'lissajous':
            return <path d={lissajous()} {...G} strokeWidth={1.1} />
        case 'fit':
            return <path d="M5 1.5 H23 V12.5 H5 Z M8.5 3.5 H19.5 V10.5 H8.5 Z" {...G} strokeWidth={1.1} />
        case 'actual':
            return <path d="M5 1.5 H23 V12.5 H5 Z M11 5 H17 V9 H11 Z" {...G} strokeWidth={1.1} />
        case 'scale':
            return <path d="M5 1.5 H23 V12.5 H5 Z M9 9.5 L19 4.5 M15.5 4.3 H19.2 V7.6" {...G} strokeWidth={1.1} />
        case 'alignLeft':
            return <path d="M5 3 H23 M5 7 H17 M5 11 H20" {...G} />
        case 'alignCenter':
            return <path d="M5 3 H23 M8 7 H20 M6.5 11 H21.5" {...G} />
        case 'alignRight':
            return <path d="M5 3 H23 M11 7 H23 M8 11 H23" {...G} />
    }
}

function lissajous(): string {
    let d = ''
    for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * 2 * Math.PI
        d += `${i ? 'L' : 'M'}${f(14 + 9 * Math.sin(3 * a + Math.PI / 4))} ${f(7 + 5.5 * Math.sin(2 * a))}`
    }
    return d
}

import { useId, useRef, type PointerEvent } from 'react'
import { snap, trackPointer } from './math'
import type { NumberControlProps } from './dial'
import { ValueField } from './value-field'

/** One axis of a 2D control: a number param with its own label and value. */
export type Axis = Omit<NumberControlProps, 'onEditStart' | 'onEditEnd'>

export interface XYPadProps {
    /** The shared name, e.g. "Offset". */
    label: string
    x: Axis
    y: Axis
    onEditStart?(): void
    onEditEnd?(): void
}

/** The axis's native slider: keyboard and screen-reader access, hidden behind the pad. */
function AxisInput({ axis }: { axis: Axis }) {
    return (
        <input
            type="range"
            aria-label={axis.label}
            min={axis.min}
            max={axis.max}
            step={axis.step}
            value={axis.value}
            onChange={(e) => axis.onChange(Number(e.target.value))}
            className="sr-only"
        />
    )
}

/**
 * A direction (yaw x, pitch y, in degrees) as a lit ball: drag to turn it. A yaw range of one full turn wraps.
 * Double-click resets both.
 */
export function XYPad({ label, x, y, onEditStart, onEditEnd }: XYPadProps) {
    const start = useRef({ x: 0, y: 0, vx: 0, vy: 0 })

    function onPointerDown(e: PointerEvent<HTMLDivElement>) {
        if (e.button !== 0) return
        e.preventDefault()
        const el = e.currentTarget
        onEditStart?.()
        const box = el.getBoundingClientRect()
        start.current = { x: e.clientX, y: e.clientY, vx: x.value, vy: y.value }
        trackPointer(
            e,
            (ev) => {
                // Half a turn of yaw across the ball's width; pitch over its height.
                const s = start.current
                let yaw = s.vx + ((ev.clientX - s.x) / box.width) * 180
                const wraps = x.max - x.min >= 360
                if (wraps) yaw = x.min + ((((yaw - x.min) % 360) + 360) % 360)
                x.onChange(snap(x, yaw))
                y.onChange(snap(y, s.vy - ((ev.clientY - s.y) / box.height) * (y.max - y.min)))
            },
            onEditEnd
        )
    }

    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span className="truncate text-xs text-muted">{label}</span>
            <div
                role="group"
                aria-label={label}
                onPointerDown={onPointerDown}
                onDoubleClick={() => {
                    x.onChange(x.reset)
                    y.onChange(y.reset)
                }}
                className="relative aspect-square w-full cursor-grab active:cursor-grabbing touch-none outline-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
            >
                <SphereFace yaw={x.value} pitch={y.value} />
                <AxisInput axis={x} />
                <AxisInput axis={y} />
            </div>
            <div className="flex items-center justify-between">
                <AxisValue axis={x} name="x" />
                <AxisValue axis={y} name="y" />
            </div>
        </div>
    )
}

function AxisValue({ axis, name }: { axis: Axis; name: string }) {
    return (
        <span className="flex items-center gap-0.5" title={axis.label}>
            <span className="font-mono text-[10px] text-muted">{name}</span>
            <ValueField
                label={axis.label}
                value={axis.value}
                min={axis.min}
                max={axis.max}
                step={axis.step}
                unit={axis.unit}
                onChange={axis.onChange}
            />
        </span>
    )
}

/** A ball lit from (yaw, pitch): a highlight and a wireframe equator and meridian through the light. */
function SphereFace({ yaw, pitch }: { yaw: number; pitch: number }) {
    const r = 44
    const a = (yaw * Math.PI) / 180
    const p = (pitch * Math.PI) / 180
    // Direction to the light seen from the front: x right, y up, z toward the viewer.
    const lx = Math.sin(a) * Math.cos(p)
    const ly = Math.sin(p)
    const lz = Math.cos(a) * Math.cos(p)
    const front = lz >= 0
    const hx = 50 + lx * r
    const hy = 50 - ly * r
    // Two spheres can share a page (light and view): each needs its own gradient id.
    const gradient = 'xp-sphere-' + useId().replace(/[^a-zA-Z0-9]/g, '')
    return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden="true">
            <defs>
                <radialGradient id={gradient} cx={`${50 + lx * 40}%`} cy={`${50 - ly * 40}%`} r="75%">
                    <stop offset="0" stopColor={front ? '#ffd9b8' : '#4a2a20'} />
                    <stop offset="0.35" stopColor={front ? 'var(--color-accent)' : '#2a1712'} />
                    <stop offset="1" stopColor="var(--color-bg)" />
                </radialGradient>
            </defs>
            <circle cx={50} cy={50} r={r} fill={`url(#${gradient})`} className="stroke-line" />
            {/* Equator: tilts with the pitch. Meridian: turns with the yaw. */}
            <ellipse
                cx={50}
                cy={50}
                rx={r}
                ry={Math.max(0.5, Math.abs(Math.sin(p)) * r)}
                fill="none"
                stroke="white"
                strokeOpacity={0.25}
                strokeWidth={0.6}
            />
            <ellipse
                cx={50}
                cy={50}
                rx={Math.max(0.5, Math.abs(Math.sin(a)) * r)}
                ry={r}
                fill="none"
                stroke="white"
                strokeOpacity={0.25}
                strokeWidth={0.6}
            />
            <circle
                cx={hx}
                cy={hy}
                r={4}
                className={front ? 'fill-text stroke-surface' : 'fill-none stroke-text'}
                strokeWidth={front ? 1.5 : 1}
                strokeDasharray={front ? undefined : '1.5 1.5'}
            />
        </svg>
    )
}

import { useId, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { cn } from '../cn'
import { fraction, snap, trackPointer, type Range } from './math'
import { ValueField } from './value-field'

export interface NumberControlProps extends Range {
    label: string
    value: number
    /** Value restored on double-click. */
    reset: number
    unit?: string
    onChange(v: number): void
    /** A drag begins (one undo step until onEditEnd). */
    onEditStart?(): void
    onEditEnd?(): void
}

export interface DialProps extends NumberControlProps {
    /** Two or more CSS colors: the face shows their linear gradient at the dial's angle (a gradient direction). */
    tint?: readonly string[]
    /** Drawn on the dial face; it gets the angle in degrees (0 points right, clockwise). */
    face?: (deg: number) => ReactNode
}

const SIZE = 56
const C = SIZE / 2
const R = 23

/** Point on the dial at `deg` (0 points right, clockwise, like SVG rotate). */
function polar(deg: number, r: number) {
    const a = (deg * Math.PI) / 180
    return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) }
}

function arc(from: number, to: number, r: number) {
    const a = polar(from, r)
    const b = polar(to, r)
    return `M ${a.x} ${a.y} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x} ${b.y}`
}

function pointerDeg(ev: { clientX: number; clientY: number }, el: Element) {
    const box = el.getBoundingClientRect()
    const deg =
        (Math.atan2(ev.clientY - (box.top + box.height / 2), ev.clientX - (box.left + box.width / 2)) * 180) / Math.PI
    return (deg + 360) % 360
}

/**
 * An angle knob. One turn is 360 units when the unit is '°', else the whole range (a phase in radians).
 * A range of one turn or less follows the pointer; a longer range (several turns) turns by the pointer's motion.
 * Shift snaps to 15°.
 */
export function Dial({
    label,
    value,
    min,
    max,
    step,
    reset,
    unit,
    tint,
    face: drawFace,
    onChange,
    onEditStart,
    onEditEnd,
}: DialProps) {
    const id = useId()
    const span = max - min
    const turn = unit === '°' ? 360 : span
    const multiTurn = span > turn + 1e-9
    const toDeg = (v: number) => (v / turn) * 360
    const drag = useRef({ raw: value, last: 0 })

    function emit(raw: number, shift: boolean) {
        const coarse = shift ? (15 / 360) * turn : 0
        const v = snap({ min, max, step }, coarse ? Math.round(raw / coarse) * coarse : raw)
        onChange(v)
        return v
    }

    /** The value at the pointer's angle (single-turn dials): the one nearest the last value, or the nearer end. */
    function valueAt(deg: number) {
        const v = (deg / 360) * turn
        let best: number | null = null
        for (let k = -2; k <= 2; k++) {
            const c = v + k * turn
            if (c < min - 1e-9 || c > max + 1e-9) continue
            if (best === null || Math.abs(c - drag.current.raw) < Math.abs(best - drag.current.raw)) best = c
        }
        if (best !== null) return best
        const gap = (end: number) => Math.abs(((((toDeg(end) - deg) % 360) + 540) % 360) - 180)
        return gap(min) <= gap(max) ? min : max
    }

    function onPointerDown(e: PointerEvent<HTMLDivElement>) {
        if (e.button !== 0) return
        e.preventDefault()
        onEditStart?.()
        const el = e.currentTarget
        drag.current = { raw: value, last: pointerDeg(e, el) }
        if (!multiTurn) drag.current.raw = emit(valueAt(drag.current.last), e.shiftKey)
        trackPointer(
            e,
            (ev) => {
                const deg = pointerDeg(ev, el)
                if (multiTurn) {
                    let d = deg - drag.current.last
                    if (d > 180) d -= 360
                    if (d < -180) d += 360
                    drag.current.raw = Math.min(max, Math.max(min, drag.current.raw + (d / 360) * turn))
                    emit(drag.current.raw, ev.shiftKey)
                } else {
                    drag.current.raw = emit(valueAt(deg), ev.shiftKey)
                }
                drag.current.last = deg
            },
            onEditEnd
        )
    }

    const deg = toDeg(value)
    const tip = polar(deg, R - 6)
    const full = multiTurn || span >= turn - 1e-9
    const faceAngle = deg + 90 // CSS gradients count from the top.
    const face: CSSProperties | undefined = drawFace
        ? {}
        : tint && tint.length >= 2
          ? { background: `linear-gradient(${faceAngle}deg, ${tint.join(', ')})` }
          : undefined

    return (
        <div className="flex min-w-0 items-center gap-2.5">
            <div
                onPointerDown={onPointerDown}
                onDoubleClick={() => onChange(reset)}
                className="relative shrink-0 cursor-grab touch-none rounded-full outline-accent active:cursor-grabbing has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
                style={{ width: SIZE, height: SIZE }}
            >
                {face && (
                    <div className="absolute inset-[7px] overflow-hidden rounded-full opacity-90" style={face}>
                        {drawFace?.(deg)}
                    </div>
                )}
                <svg width={SIZE} height={SIZE} className="absolute inset-0" aria-hidden="true">
                    {/* The track: the angles the range allows. */}
                    {full ? (
                        <circle cx={C} cy={C} r={R} fill="none" className="stroke-line" strokeWidth={3} />
                    ) : (
                        <path
                            d={arc(toDeg(min), toDeg(max), R)}
                            fill="none"
                            className="stroke-line"
                            strokeWidth={3}
                            strokeLinecap="round"
                        />
                    )}
                    {/* Several turns: the outer arc shows how far along the range the value is. */}
                    {multiTurn
                        ? fraction({ min, max }, value) > 0.002 && (
                              <path
                                  d={arc(-90, -90 + Math.min(359.9, fraction({ min, max }, value) * 360), R)}
                                  fill="none"
                                  className="stroke-accent"
                                  strokeWidth={3}
                                  strokeLinecap="round"
                              />
                          )
                        : !full &&
                          Math.abs(deg - toDeg(Math.max(min, Math.min(max, 0)))) > 0.5 && (
                              <path
                                  d={arc(
                                      Math.min(deg, toDeg(Math.max(min, Math.min(max, 0)))),
                                      Math.max(deg, toDeg(Math.max(min, Math.min(max, 0)))),
                                      R
                                  )}
                                  fill="none"
                                  className="stroke-accent"
                                  strokeWidth={3}
                                  strokeLinecap="round"
                              />
                          )}
                    {!face && <circle cx={C} cy={C} r={R - 7} className="fill-surface-2" />}
                    <line
                        x1={C}
                        y1={C}
                        x2={tip.x}
                        y2={tip.y}
                        strokeWidth={2}
                        strokeLinecap="round"
                        className={face ? 'stroke-white' : 'stroke-text'}
                        style={face ? { filter: 'drop-shadow(0 0 1px rgb(0 0 0 / 0.9))' } : undefined}
                    />
                    <circle cx={C} cy={C} r={2.5} className={face ? 'fill-white' : 'fill-text'} />
                    <circle
                        cx={polar(deg, R).x}
                        cy={polar(deg, R).y}
                        r={4}
                        className="fill-text stroke-surface"
                        strokeWidth={2}
                    />
                </svg>
                <input
                    id={id}
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    onChange={(e) => onChange(Number(e.target.value))}
                    className="sr-only"
                />
            </div>
            <div className="flex min-w-0 flex-col items-start gap-0.5">
                <label htmlFor={id} className="truncate text-xs text-muted">
                    {label}
                </label>
                <ValueField
                    label={label}
                    value={value}
                    min={min}
                    max={max}
                    step={step}
                    unit={unit}
                    onChange={onChange}
                    className={cn('-ml-1')}
                />
                {multiTurn && (
                    <span className="font-mono text-[10px] text-muted tabular-nums">
                        {(value / turn).toFixed(1).replace('-', '−')} turns
                    </span>
                )}
            </div>
        </div>
    )
}

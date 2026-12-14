import { cn } from '../cn'

/** The look of one plotter pen; `pens[0]` is slot 1. */
export interface PenLook {
    color: string
    widthMm: number
}

const MAX_PENS = 8

/** A dot with the slot number and a stroke in the pen's color as thick as the pen (0.1 to 2 mm maps to 1 to 6 px). */
function PenDot({ pen, slot }: { pen: PenLook; slot: number }) {
    const thickness = Math.min(6, Math.max(1, Math.round(pen.widthMm * 3)))
    return (
        <span className="flex size-7 flex-col items-center justify-center gap-0.5 rounded-full border border-line bg-surface text-[10px] leading-none text-muted">
            <span>{slot}</span>
            <span
                aria-hidden="true"
                className="block w-3.5 rounded-full"
                style={{ background: pen.color, height: thickness }}
            />
        </span>
    )
}

/** One button per pen slot; the picked one is marked. `labelPrefix` names the buttons: "Pen 3". */
function PenButtons({
    pens,
    selected,
    labelPrefix,
    onPick,
}: {
    pens: PenLook[]
    selected?: number
    labelPrefix: string
    onPick(slot: number): void
}) {
    return (
        <div className="flex flex-wrap gap-1.5">
            {pens.map((pen, i) => (
                <button
                    key={i}
                    type="button"
                    aria-label={`${labelPrefix} ${i + 1}`}
                    aria-pressed={selected === undefined ? undefined : selected === i + 1}
                    onClick={() => onPick(i + 1)}
                    className={cn(
                        'rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent',
                        selected === i + 1 && 'ring-2 ring-accent ring-offset-1 ring-offset-bg'
                    )}
                >
                    <PenDot pen={pen} slot={i + 1} />
                </button>
            ))}
        </div>
    )
}

/** Pick one plotter pen slot (1-based) from the plotter's pens. */
export function PenPicker({ value, pens, onChange }: { value: number; pens: PenLook[]; onChange(slot: number): void }) {
    return <PenButtons pens={pens} selected={value} labelPrefix="Pen" onPick={onChange} />
}

/** An ordered list of 1 to 8 pen slots: reorder or remove entries, add a pen at the end. */
export function PenListEditor({
    value,
    pens,
    onChange,
}: {
    value: number[]
    pens: PenLook[]
    onChange(list: number[]): void
}) {
    function move(i: number, by: number) {
        const next = [...value]
        ;[next[i], next[i + by]] = [next[i + by], next[i]]
        onChange(next)
    }
    const btn =
        'flex size-5 items-center justify-center rounded-sm text-muted hover:text-text disabled:opacity-30 disabled:hover:text-muted'
    return (
        <div className="flex flex-col gap-2">
            <ol className="flex flex-wrap gap-2">
                {value.map((slot, i) => (
                    <li key={i} className="flex flex-col items-center gap-0.5">
                        <PenDot pen={pens[slot - 1] ?? pens[0]} slot={slot} />
                        <div className="flex">
                            <button
                                type="button"
                                className={btn}
                                aria-label={`Move position ${i + 1} left`}
                                disabled={i === 0}
                                onClick={() => move(i, -1)}
                            >
                                <span aria-hidden="true">‹</span>
                            </button>
                            <button
                                type="button"
                                className={btn}
                                aria-label={`Remove position ${i + 1}`}
                                disabled={value.length <= 1}
                                onClick={() => onChange(value.filter((_, j) => j !== i))}
                            >
                                <span aria-hidden="true">×</span>
                            </button>
                            <button
                                type="button"
                                className={btn}
                                aria-label={`Move position ${i + 1} right`}
                                disabled={i === value.length - 1}
                                onClick={() => move(i, 1)}
                            >
                                <span aria-hidden="true">›</span>
                            </button>
                        </div>
                    </li>
                ))}
            </ol>
            {value.length < MAX_PENS && (
                <PenButtons pens={pens} labelPrefix="Add pen" onPick={(slot) => onChange([...value, slot])} />
            )}
        </div>
    )
}

import { Button, Panel, PenPicker, Slider } from '@xpen/ui'
import type { PenStyle } from '@xpen/vector/line-art-svg'
import { DEFAULT_STRENGTH, MAX_COPIES } from './offset-copy'

/**
 * Makes, remakes and removes the offset copies: the artwork again with some params nudged, plotted in the same job.
 */
export function OffsetCopyPanel({
    available,
    strength,
    onStrength,
    pens,
    copies,
    onNew,
    onRemove,
    onPen,
}: {
    /** False when the tool has no params a copy can change. */
    available: boolean
    /** How far the copies move their params, %. */
    strength: number
    onStrength(v: number): void
    /** The plotter's pens (index 0 = slot 1). */
    pens: PenStyle[]
    /** One entry per copy: the copy pen for each original pen the artwork uses (see `copyPenMap`). */
    copies: Record<number, number>[]
    /** A new seed for copy `index`; `index` = the count adds a copy. */
    onNew(index: number): void
    onRemove(index: number): void
    onPen(index: number, from: number, to: number): void
}) {
    return (
        <Panel title="Offset copy">
            <div className="flex flex-col gap-3">
                <p className="text-sm text-muted">
                    {available
                        ? 'The same artwork with some settings changed at random, plotted before the original (the last copy first), each pen mapped to a pen of your choice.'
                        : 'This tool has no settings that an offset copy can change.'}
                </p>
                {available && (
                    <Slider
                        label="Strength"
                        value={strength}
                        min={0}
                        max={100}
                        step={1}
                        reset={DEFAULT_STRENGTH}
                        unit="%"
                        onChange={onStrength}
                    />
                )}
                {copies.map((map, index) => (
                    <CopySection
                        key={index}
                        title={copies.length > 1 ? `Copy ${index + 1}` : null}
                        available={available}
                        pens={pens}
                        map={map}
                        onNew={() => onNew(index)}
                        onRemove={() => onRemove(index)}
                        onPen={(from, to) => onPen(index, from, to)}
                    />
                ))}
                {copies.length < MAX_COPIES && (
                    <div>
                        <Button disabled={!available} onClick={() => onNew(copies.length)}>
                            {copies.length === 0
                                ? 'Make offset copy'
                                : copies.length === 1
                                  ? 'Add second offset copy'
                                  : 'Add third offset copy'}
                        </Button>
                    </div>
                )}
            </div>
        </Panel>
    )
}

/** One copy: its pen rows, a note for pens it shares with the original, and its buttons. */
function CopySection({
    title,
    available,
    pens,
    map,
    onNew,
    onRemove,
    onPen,
}: {
    title: string | null
    available: boolean
    pens: PenStyle[]
    map: Record<number, number>
    onNew(): void
    onRemove(): void
    onPen(from: number, to: number): void
}) {
    const shared = [...new Set(Object.values(map))].filter((to) => to in map).sort((a, b) => a - b)
    return (
        <section aria-label={title ?? 'Copy'} className="flex flex-col gap-2">
            {title && <h3 className="text-sm font-medium">{title}</h3>}
            {Object.entries(map).map(([from, to]) => (
                <div key={from} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-12 text-muted">Pen {from}</span>
                    <span aria-hidden="true">→</span>
                    <PenPicker value={to} pens={pens} onChange={(slot) => onPen(Number(from), slot)} />
                </div>
            ))}
            {shared.map((n) => (
                <p key={n} className="text-xs text-muted">
                    Pen {n} is also used by the original: both plot with the same ink.
                </p>
            ))}
            <div className="flex flex-wrap items-center gap-2">
                <Button disabled={!available} onClick={onNew}>
                    Try another
                </Button>
                <Button variant="ghost" onClick={onRemove}>
                    Remove
                </Button>
            </div>
        </section>
    )
}

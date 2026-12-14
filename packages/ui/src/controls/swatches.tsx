import { useId } from 'react'

export interface Swatch {
    /** The accessible name, e.g. "Fill Start". */
    label: string
    /** Shown under the tile in place of the label, e.g. "Start" in a section named Fill. */
    short?: string
    /** `#rrggbb` */
    value: string
    onChange(hex: string): void
}

/**
 * A row of color tiles; click a tile to pick its color. With `gradient`, a strip above the tiles shows the blend
 * from the first to the last color.
 */
export function Swatches({ swatches, gradient }: { swatches: Swatch[]; gradient?: boolean }) {
    return (
        <div className="flex flex-col gap-1.5">
            {gradient && swatches.length >= 2 && (
                <div
                    aria-hidden="true"
                    className="h-2 rounded-full border border-line"
                    style={{ background: `linear-gradient(to right, ${swatches.map((s) => s.value).join(', ')})` }}
                />
            )}
            <div className="grid grid-cols-4 gap-2">
                {swatches.map((s) => (
                    <SwatchTile key={s.label} swatch={s} />
                ))}
            </div>
        </div>
    )
}

function SwatchTile({ swatch }: { swatch: Swatch }) {
    const id = useId()
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <div
                className="relative h-9 rounded-sm border border-line shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] transition-transform has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent hover:scale-[1.03]"
                style={{ background: swatch.value }}
            >
                <input
                    id={id}
                    type="color"
                    aria-label={swatch.label}
                    value={swatch.value}
                    onChange={(e) => swatch.onChange(e.target.value.toLowerCase())}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
            </div>
            <label htmlFor={id} className="truncate text-[11px] leading-tight text-muted" title={swatch.label}>
                {swatch.short ?? swatch.label}
            </label>
            <span className="-mt-0.5 font-mono text-[10px] text-muted/70">{swatch.value}</span>
        </div>
    )
}

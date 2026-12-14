import { Dices } from 'lucide-react'
import { cn, ValueField } from '@xpen/ui'

/** mulberry32: the same seed always gives the same bars. */
function bars(seed: number, count: number): number[] {
    let a = Math.floor(seed * 2 ** 32) >>> 0
    return Array.from({ length: count }, () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    })
}

/**
 * A seed as a small fingerprint of bars, so two seeds look different at a glance, and a button that rolls a new one.
 */
export function SeedField({ label, value, onChange }: { label: string; value: number; onChange(v: number): void }) {
    const heights = bars(value, 18)
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-xs text-muted">{label}</span>
                <ValueField
                    label={label}
                    value={value}
                    min={0}
                    max={0.999999}
                    step={0.000001}
                    onChange={onChange}
                    className="text-[10px]"
                />
            </div>
            <div className="flex items-center gap-2">
                <div aria-hidden="true" className="flex h-7 min-w-0 flex-1 items-center gap-[2px]">
                    {heights.map((h, i) => (
                        <div
                            key={i}
                            className={cn('min-w-0 flex-1 rounded-full', i % 5 === 0 ? 'bg-accent' : 'bg-muted/60')}
                            style={{ height: `${20 + h * 80}%` }}
                        />
                    ))}
                </div>
                <button
                    type="button"
                    aria-label="New seed"
                    onClick={() => onChange(Math.random())}
                    className="group grid size-7 shrink-0 place-items-center rounded-sm border border-line bg-surface-2 text-muted transition-colors hover:border-accent hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
                >
                    <Dices
                        aria-hidden="true"
                        className="size-4 transition-transform duration-300 group-active:rotate-180"
                    />
                </button>
            </div>
        </div>
    )
}

export function Readout({ label, value, unit }: { label: string; value: string; unit?: string }) {
    return (
        <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted">{label}</span>
            <span className="font-mono text-lg tabular-nums text-text">
                {value}
                {unit && <span className="ml-1 text-xs text-muted">{unit}</span>}
            </span>
        </div>
    )
}

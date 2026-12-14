import { useId } from 'react'

/** A sheet with its left and bottom edges highlighted, and arrows from each edge to a cross centre. */
export function MeasureDiagram() {
    const arrow = useId()
    // Sheet 0..80 × 0..110 inside a padded viewBox; the cross sits at (50, 45).
    const cx = 50
    const cy = 45
    const bottom = 110
    return (
        <svg
            role="img"
            aria-label="Measure each cross centre from the paper's left edge and bottom edge"
            viewBox="-8 -6 96 124"
            className="mx-auto h-40 w-auto"
        >
            <defs>
                <marker id={arrow} viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
                    <path d="M0,0L6,3L0,6Z" fill="var(--color-text)" />
                </marker>
            </defs>
            <rect x="0" y="0" width="80" height={bottom} fill="var(--color-paper)" />
            <line x1="0" y1="0" x2="0" y2={bottom} stroke="var(--color-accent)" strokeWidth="2" />
            <line x1="0" y1={bottom} x2="80" y2={bottom} stroke="var(--color-accent)" strokeWidth="2" />
            <g stroke="#111" strokeWidth="0.8">
                <line x1={cx - 6} y1={cy} x2={cx + 6} y2={cy} />
                <line x1={cx} y1={cy - 6} x2={cx} y2={cy + 6} />
            </g>
            <rect x={cx + 3.5} y={cy - 5} width="1.5" height="1.5" fill="none" stroke="#111" strokeWidth="0.5" />
            <g stroke="var(--color-bg)" strokeWidth="0.6" strokeDasharray="2 1.2" markerEnd={`url(#${arrow})`}>
                <line x1="1" y1={cy} x2={cx - 1} y2={cy} />
                <line x1={cx} y1={bottom - 1} x2={cx} y2={cy + 1} />
            </g>
            <text x="12" y={cy - 3} fontSize="6" fill="var(--color-bg)">
                left
            </text>
            <text x={cx + 3} y="85" fontSize="6" fill="var(--color-bg)">
                bottom
            </text>
        </svg>
    )
}

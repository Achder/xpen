/**
 * A graph as the plan-2 build stored it for a built-in tool whose core was one node: `core` of the old type with all
 * the tool's params, then `place`, `border` and `plot` with their default values. Written by hand, not built with the
 * engine's own split.
 */
export function oldCoreGraph(coreType: string, core: Record<string, unknown>, pinned: readonly string[]) {
    return {
        version: 1,
        nodes: [
            { id: 'core', type: coreType, x: 0, y: 0, params: core },
            {
                id: 'place',
                type: 'position',
                x: 220,
                y: 0,
                params: { placeRotation: 0, placeScale: 100, placeX: 0, placeY: 0 },
            },
            { id: 'plot', type: 'plot', x: 660, y: 0, params: { penMode: 'single', pen: 1 } },
            {
                id: 'border',
                type: 'border',
                x: 440,
                y: 0,
                params: { borderPen: 1, border: false, borderInset: 5, borderColor: '#1d1d1f' },
            },
        ],
        wires: [
            { from: 'core', to: 'place', input: 'art' },
            { from: 'place', to: 'border', input: 'art' },
            { from: 'border', to: 'plot', input: 'art' },
        ],
        exposed: [
            ...pinned.map((key) => `core.${key}`),
            'place.placeRotation',
            'place.placeScale',
            'place.placeX',
            'place.placeY',
            'plot.penMode',
            'plot.pen',
            'border.borderPen',
            'border.border',
            'border.borderInset',
            'border.borderColor',
        ],
    }
}

/** The keys the old Swirly node had, except `rotation`, which the stored graph does not pin. */
export const OLD_SWIRLY_PINNED = [
    'stride',
    'fill',
    'radiusX',
    'radiusY',
    'radiusMin',
    'freq',
    'offsetX',
    'offsetY',
    'pens',
    'fillStart',
    'fillMid',
    'fillEnd',
    'fillAlpha',
    'strokeStart',
    'strokeMid',
    'strokeEnd',
    'strokeAlpha',
    'strokeWidth',
    'colorSpace',
    'bgAngle',
    'bgStart',
    'bgEnd',
] as const

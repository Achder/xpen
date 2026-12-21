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

/** Every param of the old Waves node as the plan-3 build stored it: the defaults of its sheet, written by hand. */
export const OLD_WAVES_CORE = {
    rows: 60,
    detail: 400,
    marginX: 0.08,
    marginY: 0.1,
    fill: true,
    connect: false,
    shape: 'sine',
    amplitude: 3,
    frequency: 3,
    phase: 0,
    harmonicAmp: 0.25,
    harmonicRatio: 2.5,
    harmonicPhaseStep: -6,
    phaseStep: 6,
    freqMorph: 0.3,
    ampMorph: 0,
    swell: 0.5,
    tilt: 0,
    fan: 0,
    noiseAmp: 1.5,
    noiseScale: 3,
    noiseMorph: 0.08,
    seed: 0.4242,
    taper: 0.3,
    focus: 0.5,
    focusCenter: 0.5,
    strokeStart: '#f5f0e6',
    strokeMid: '#ffb000',
    strokeEnd: '#ff2e63',
    strokeAlpha: 1,
    strokeWidth: 0.25,
    fillStart: '#0d0221',
    fillEnd: '#241734',
    fillAlpha: 1,
    bgAngle: 90,
    bgStart: '#0d0221',
    bgEnd: '#0d0221',
    colorSpace: 'oklch',
    pens: [1, 2, 3, 4],
}

/** Every param of the old Displace node, the same way. */
export const OLD_DISPLACE_CORE = {
    rows: 90,
    detail: 500,
    marginX: 0.06,
    marginY: 0.08,
    amplitude: 10,
    fill: true,
    flat: true,
    style: 'ridged',
    scale: 4,
    octaves: 5,
    warp: 0.6,
    seed: 7,
    coverage: 0.55,
    areaScale: 1.6,
    softness: 0.25,
    background: '#0d0b14',
    fillColor: '#0d0b14',
    strokeStart: '#f2ede4',
    strokeEnd: '#ff7a45',
    strokeAlpha: 1,
    strokeWidth: 0.2,
    colorSpace: 'oklch',
    pens: [1, 2, 3, 4],
}

/** The old Waves template pinned every key of the node; the stored graph here leaves `taper` out. */
export const OLD_WAVES_PINNED = Object.keys(OLD_WAVES_CORE).filter((key) => key !== 'taper')
/** The same for Displace; `softness` is not pinned. */
export const OLD_DISPLACE_PINNED = Object.keys(OLD_DISPLACE_CORE).filter((key) => key !== 'softness')

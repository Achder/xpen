import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import { penListParam } from '../border'
import type { NumberSpec, ParamValue, ParamValues } from '../define'
import { coarser } from '../draft'
import { defineNode, type ShapeLines } from '../graph/types'
import { simplex3 } from '../noise'
import { shapeGeometry } from '../nodes/ramp-colours'
import { packLines, unpackLines, type PackedLines } from '../occlude'

const sphere = 'Sphere'
const texture = 'Texture'
const deform = 'Deform'
const surface = 'Surface'
const stroke = 'Stroke'
const background = 'Background'

const num = <const M extends Partial<NumberSpec> = {}>(
    label: string,
    section: string,
    min: number,
    max: number,
    def: number,
    step: number,
    more: M = {} as M
) => ({ kind: 'number', label, section, min, max, default: def, step, reset: def, ...more }) as const

const textured = (p: Record<string, ParamValue>) => (p.dents as number) > 0
const lobed = (p: Record<string, ParamValue>) => (p.lobeDepth as number) > 0

/** The params of the Orb tool, in panel order: the template takes their order, defaults, resets and hints. */
export const orbSheet = {
    slices: num('Slices', sphere, 3, 160, 22, 1, { hint: 'How many ring slices cut the sphere.', visual: 'count' }),
    tilt: num('Tilt', sphere, 1, 89, 18, 0.1, {
        hint: 'How far the sphere turns toward you: low is thin rings, high is round rings.',
        control: 'dial',
        unit: '°',
    }),
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: sphere,
        only: 'lineArt',
        default: false,
        hint: 'Front rings hide the lines of the rings behind them.',
    },
    rotation: num('Rotation', sphere, -180, 180, 0, 1, {
        hint: 'Turns the whole orb on the sheet.',
        control: 'dial',
        unit: '°',
    }),
    scale: num('Scale', sphere, 0.1, 1, 0.85, 0.01, { hint: 'How much of the frame the orb fills.', visual: 'size' }),

    dents: num('Dents', texture, 0, 0.06, 0.015, 0.0005, {
        reset: 0,
        hint: 'How deep the bumps and dents in the surface are.',
        visual: 'amplitude',
    }),
    grain: num('Grain', texture, 0.5, 12, 3, 0.01, {
        visibleWhen: textured,
        hint: 'How small and close together the dents are.',
        visual: 'noise',
    }),
    seed: {
        kind: 'seed',
        label: 'Seed',
        section: texture,
        default: 0.37,
        visibleWhen: textured,
        hint: 'Picks a different random pattern of dents.',
    },

    stretch: num('Stretch', deform, -0.7, 2, 0, 0.001, {
        hint: 'Makes the orb longer or shorter along its axis.',
        visual: 'stretch',
    }),
    flatten: num('Flatten', deform, 0, 0.9, 0, 0.001, { hint: 'Squashes the orb across its axis.' }),
    taper: num('Taper', deform, -0.9, 0.9, 0, 0.001, {
        hint: 'Makes one end bigger and the other end smaller.',
        visual: 'taper',
    }),
    bend: num('Bend', deform, -180, 180, 0, 0.1, {
        hint: 'Curves the orb axis into an arc.',
        control: 'dial',
        unit: '°',
    }),
    twist: num('Twist', deform, -360, 360, 0, 0.1, {
        hint: 'Turns the slices more and more from one end to the other.',
        control: 'dial',
        unit: '°',
    }),
    lobeDepth: num('Lobe Depth', deform, 0, 0.5, 0, 0.001, {
        hint: 'How deep the ribs around the orb are, like a pumpkin.',
        visual: 'amplitude',
    }),
    lobes: num('Lobes', deform, 2, 16, 6, 1, {
        visibleWhen: lobed,
        hint: 'How many ribs go around the orb.',
        visual: 'frequency',
    }),

    back: {
        kind: 'color',
        label: 'Back',
        section: surface,
        only: 'color',
        default: '#1d3557',
        hint: 'Fill color of the rear slices.',
    },
    front: {
        kind: 'color',
        label: 'Front',
        section: surface,
        only: 'color',
        default: '#e76f51',
        hint: 'Fill color of the front slices.',
    },
    fillAlpha: {
        kind: 'number',
        label: 'Fill Alpha',
        section: surface,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.85,
        step: 0.01,
        hint: 'How solid the slice fills are.',
        tint: ['front'],
    },
    strokeColor: {
        kind: 'color',
        label: 'Stroke',
        section: stroke,
        only: 'color',
        default: '#f1faee',
        hint: 'Color of the slice outlines.',
    },
    strokeAlpha: {
        kind: 'number',
        label: 'Stroke Alpha',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.9,
        step: 0.01,
        hint: 'How solid the slice outlines are.',
        tint: ['strokeColor'],
    },
    strokeWidth: {
        kind: 'number',
        label: 'Stroke Width',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.15,
        step: 0.001,
        hint: 'How thick the slice outlines are.',
        visual: 'stroke',
    },
    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 90,
        step: 1,
        hint: 'Direction of the background gradient.',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
    },
    bgStart: {
        kind: 'color',
        label: 'Bg Start',
        section: background,
        only: 'color',
        default: '#0b1320',
        hint: 'Color where the background gradient starts.',
    },
    bgEnd: {
        kind: 'color',
        label: 'Bg End',
        section: background,
        only: 'color',
        default: '#1b2a3a',
        hint: 'Color where the background gradient ends.',
    },

    ...colorParams('oklch'),
    pens: penListParam('The pens, spread evenly across the slices.'),
} as const

/** The params of the slices: the sphere, texture and deform keys of the sheet, with the same specs. */
const sliceParams = {
    slices: orbSheet.slices,
    tilt: orbSheet.tilt,
    fill: orbSheet.fill,
    rotation: orbSheet.rotation,
    scale: orbSheet.scale,
    dents: orbSheet.dents,
    grain: orbSheet.grain,
    seed: orbSheet.seed,
    stretch: orbSheet.stretch,
    flatten: orbSheet.flatten,
    taper: orbSheet.taper,
    bend: orbSheet.bend,
    twist: orbSheet.twist,
    lobeDepth: orbSheet.lobeDepth,
    lobes: orbSheet.lobes,
}

type P = ParamValues<typeof sliceParams>

/** The slice outlines in frame mm, front to back, with the index of each slice across the orb. */
interface Data {
    outlines: PackedLines
    index: Uint16Array
}

/** Params that change the outlines. */
const GEOMETRY = [
    'slices',
    'tilt',
    'rotation',
    'scale',
    'dents',
    'grain',
    'seed',
    'stretch',
    'flatten',
    'taper',
    'bend',
    'twist',
    'lobeDepth',
    'lobes',
] as const satisfies readonly (keyof P)[]

/** Points per slice ring. */
const POINTS = 240

const RAD = Math.PI / 180

/**
 * Moves the point (x, y, z) of the unit sphere (axis x) by the texture and the deforms, in this order, each one
 * control: Dents (radial noise, two octaves at `grain`), Lobes (ribs around the axis), Twist (degrees turned from
 * pole to pole), Taper (the +x end grows, the −x end shrinks), Flatten (squash across the axis, in the picture plane), Stretch (along the axis) and
 * Bend (the axis curved into an arc of `bend` degrees, toward +y).
 */
export function deformPoint(p: P, x: number, y: number, z: number, out: number[]): void {
    if (p.dents > 0) {
        const f = p.grain
        const s = (Math.abs(p.seed) % 1) * 173.1
        const n =
            simplex3(x * f + s, y * f - s, z * f) + 0.5 * simplex3(x * f * 2.3 - s, y * f * 2.3 + s, z * f * 2.3 + 5.1)
        const k = 1 + p.dents * (n / 1.5)
        x *= k
        y *= k
        z *= k
    }
    if (p.lobeDepth > 0) {
        const k = 1 + p.lobeDepth * Math.cos(Math.round(p.lobes) * Math.atan2(z, y))
        y *= k
        z *= k
    }
    if (p.twist !== 0) {
        const a = ((p.twist * RAD) / 2) * x
        const c = Math.cos(a)
        const s = Math.sin(a)
        ;[y, z] = [y * c - z * s, y * s + z * c]
    }
    if (p.taper !== 0) {
        const k = Math.max(0, 1 + p.taper * x)
        y *= k
        z *= k
    }
    y *= 1 - p.flatten
    x *= 1 + p.stretch
    if (p.bend !== 0) {
        // the axis, 2·(1 + stretch) long, laid on an arc of `bend` degrees
        const k = (p.bend * RAD) / (2 * (1 + p.stretch))
        const r = 1 / k
        const a = k * x
        ;[x, y] = [(r - y) * Math.sin(a), r - (r - y) * Math.cos(a)]
    }
    out[0] = x
    out[1] = y
    out[2] = z
}

/**
 * The slice rings as closed polylines in view units (y up), front to back. Ring i cuts the unit sphere at x across
 * its axis; every ring point is moved by `deformPoint`, then the sphere is turned by `tilt` about y and seen along z:
 * at small tilts the rings are thin ellipses side by side, at 90° they would be circles seen face on.
 */
export function orbSlices(p: P): number[][] {
    return orbRings(p).map((r) => r.line)
}

/** `orbSlices` with the index of each slice across the orb (before the depth sort). */
function orbRings(p: P): { line: number[]; index: number }[] {
    const n = Math.max(1, Math.round(p.slices))
    const count = coarser(POINTS, 0.25, 48)
    const t = p.tilt * RAD
    const tc = Math.cos(t)
    const ts = Math.sin(t)
    const q = [0, 0, 0]
    const rings: { line: number[]; depth: number; index: number }[] = []
    for (let i = 0; i < n; i++) {
        const x = n > 1 ? -1 + (2 * (i + 0.5)) / n : 0
        const r = Math.sqrt(Math.max(0, 1 - x * x))
        const line: number[] = []
        let depth = 0
        for (let k = 0; k <= count; k++) {
            const a = ((k % count) / count) * Math.PI * 2
            deformPoint(p, x, r * Math.cos(a), r * Math.sin(a), q)
            // turned about y: +x goes away from the viewer
            line.push(q[0] * tc + q[2] * ts, q[1])
            if (k < count) depth += -q[0] * ts + q[2] * tc
        }
        rings.push({ line, depth: depth / count, index: i })
    }
    // nearest first
    return rings.sort((a, b) => b.depth - a.depth)
}

/** The slices turned by `rotation` and fitted into the frame, centered, `scale` of the frame. */
function place(slices: number[][], p: P, frame: Size): number[][] {
    const a = (p.rotation * Math.PI) / 180
    const c = Math.cos(a)
    const s = Math.sin(a)
    // y up in sphere units, y down in the frame
    const turned = slices.map((l) => {
        const o = new Array<number>(l.length)
        for (let k = 0; k < l.length; k += 2) {
            o[k] = l[k] * c - l[k + 1] * s
            o[k + 1] = -(l[k] * s + l[k + 1] * c)
        }
        return o
    })
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const l of turned) {
        for (let k = 0; k < l.length; k += 2) {
            x0 = Math.min(x0, l[k])
            x1 = Math.max(x1, l[k])
            y0 = Math.min(y0, l[k + 1])
            y1 = Math.max(y1, l[k + 1])
        }
    }
    const k = p.scale * Math.min(frame.w / Math.max(1e-9, x1 - x0), frame.h / Math.max(1e-9, y1 - y0))
    const ox = frame.w / 2 - ((x0 + x1) / 2) * k
    const oy = frame.h / 2 - ((y0 + y1) / 2) * k
    return turned.map((l) => l.map((v, i) => (i % 2 === 0 ? ox + v * k : oy + v * k)))
}

/** The slices of the orb, nearest first; with Fill on, each hides what is behind it. */
export const orbSlicesNode = defineNode({
    type: 'orb-slices',
    name: 'Orb Slices',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: sliceParams,
    canvas: (_p, frame) => [
        { kind: 'drag', label: 'Tilt the orb', y: { key: 'tilt', per: 180 / frame.h } },
        { kind: 'rotate', label: 'Orb rotation', key: 'rotation', sign: -1 },
        { kind: 'scale', label: 'Orb scale', key: 'scale' },
    ],
    // Hidden Lines over many large slices takes a moment, and the tool runs off the main thread only when every heavy
    // node does.
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare(p, { frame }): Data {
        const rings = orbRings(p)
        const outlines = place(
            rings.map((r) => r.line),
            p,
            frame
        )
        return { outlines: packLines(outlines), index: Uint16Array.from(rings, (r) => r.index) }
    },

    // The outlines hide back to front, the reverse of the list, so the shape of outline k is n − 1 − k; the pens go by
    // the slice index across the orb. Unpacked at the first read: with Fill off Hidden Lines' prepare reads none.
    lineArt(p, _ctx, _inputs, data) {
        const n = data.index.length
        let lines: ShapeLines['lines'] | undefined
        return {
            count: n,
            shapeCount: n,
            get lines() {
                return (lines ??= unpackLines(data.outlines).map(({ points }, k) => ({
                    part: data.index[k],
                    shape: n - 1 - k,
                    points,
                })))
            },
            hides: p.fill,
            prepared: true,
        }
    },

    // one path for each outline, back to front: its fill and its stroke
    paints(_p, ctx, _inputs, data) {
        const outlines = unpackLines(data.outlines).reverse()
        const n = outlines.length
        return {
            strokeUnit: ctx.frame.w / 100,
            shapes: outlines.map(({ points }, i) => ({
                t: n > 1 ? i / (n - 1) : 0,
                paint: (target, fill, stroke) => target.path([points], true, { ...fill, ...stroke }),
            })),
        }
    },
})

/** Paints the slices in a fill ramp of two colours from back to front, with one stroke colour. */
export const orbColoursNode = defineNode({
    type: 'orb-colours',
    name: 'Orb Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        back: orbSheet.back,
        front: orbSheet.front,
        fillAlpha: orbSheet.fillAlpha,
        strokeColor: orbSheet.strokeColor,
        strokeAlpha: orbSheet.strokeAlpha,
        strokeWidth: orbSheet.strokeWidth,
        colorSpace: orbSheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const shade = colorRamp([p.back, p.front], p.colorSpace)
        const strokeColor = colorRamp([p.strokeColor], p.colorSpace)(0)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        for (const s of v.shapes) {
            s.paint(
                target,
                { fill: shade(s.t), fillOpacity: p.fillAlpha },
                { stroke: strokeColor, strokeOpacity: strokeWidth > 0 ? p.strokeAlpha : 0, strokeWidth },
                shade
            )
        }
    },
})

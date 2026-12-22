import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp, linearGradient } from '../color/mix'
import type { ParamValue, ParamValues } from '../define'
import { defineNode, type ShapeLines, type ShapePaints } from '../graph/types'
import {
    add,
    cross,
    lambert,
    mul,
    normalize,
    projectFaces,
    sub,
    transportFrames,
    type Camera,
    type Quad,
    type Vec3,
} from '../mesh3d'
import { isMulti } from '../border'
import { kindPensNode } from '../nodes/kind-pens'
import { shapeGeometry } from '../nodes/ramp-colours'

const shape = 'Shape'
const tube = 'Tube'
const view = 'View'
const surface = 'Surface'
const stroke = 'Stroke'
const background = 'Background'
const pens = 'Pens'

const CURVES = [
    { value: 'torus', label: 'Torus Knot', glyph: 'torus' },
    { value: 'lissajous', label: 'Lissajous', glyph: 'lissajous' },
] as const

const LINES = [
    { value: 'rings', label: 'Rings', glyph: 'rings' },
    { value: 'lengthwise', label: 'Lengthwise', glyph: 'lengthwise' },
    { value: 'both', label: 'Both', glyph: 'both' },
    { value: 'grid', label: 'Grid', glyph: 'grid' },
] as const

const isTorus = (p: Record<string, ParamValue>) => p.curve === 'torus'
const isLissajous = (p: Record<string, ParamValue>) => p.curve === 'lissajous'

/** The params of the Knot tool, in panel order: the template takes their order, defaults, resets and hints. */
export const knotSheet = {
    curve: {
        kind: 'select',
        label: 'Curve',
        hint: 'The kind of path the tube follows.',
        section: shape,
        options: CURVES,
        default: 'torus',
    },
    p: {
        kind: 'number',
        visual: 'count',
        label: 'Turns (p)',
        hint: 'How many times the knot winds around its center.',
        section: shape,
        min: 1,
        max: 12,
        default: 2,
        step: 1,
        visibleWhen: isTorus,
    },
    q: {
        kind: 'number',
        visual: 'count',
        label: 'Loops (q)',
        hint: 'How many times the knot loops through its middle.',
        section: shape,
        min: 0,
        max: 12,
        default: 5,
        step: 1,
        visibleWhen: isTorus,
    },
    minor: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Minor / Major',
        hint: 'How far the knot swings in and out, compared to its size.',
        section: shape,
        min: 0.05,
        max: 1,
        default: 0.45,
        step: 0.001,
        reset: 0.45,
        visibleWhen: isTorus,
    },
    freqA: {
        kind: 'number',
        visual: 'frequency',
        label: 'Freq x',
        hint: 'How often the path swings from side to side.',
        section: shape,
        min: 1,
        max: 12,
        default: 3,
        step: 1,
        visibleWhen: isLissajous,
    },
    freqB: {
        kind: 'number',
        visual: 'frequency',
        label: 'Freq y',
        hint: 'How often the path swings up and down.',
        section: shape,
        min: 1,
        max: 12,
        default: 2,
        step: 1,
        visibleWhen: isLissajous,
    },
    freqC: {
        kind: 'number',
        visual: 'frequency',
        label: 'Freq z',
        hint: 'How often the path swings toward and away from you.',
        section: shape,
        min: 1,
        max: 12,
        default: 5,
        step: 1,
        visibleWhen: isLissajous,
    },
    phase: {
        kind: 'number',
        label: 'Phase',
        hint: 'Shifts the swings against each other to change the shape.',
        unit: '°',
        control: 'dial',
        section: shape,
        min: 0,
        max: 360,
        default: 40,
        step: 1,
        reset: 0,
        visibleWhen: isLissajous,
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        hint: 'Hides the lines on parts of the tube that are behind other parts.',
        section: shape,
        only: 'lineArt',
        default: true,
    },

    tubeRadius: {
        kind: 'number',
        visual: 'stroke',
        label: 'Radius',
        hint: 'How thick the tube is.',
        section: tube,
        min: 0.01,
        max: 0.4,
        default: 0.12,
        step: 0.001,
    },
    rings: {
        kind: 'number',
        visual: 'count',
        label: 'Rings',
        hint: 'How many rings make up the tube along its length.',
        section: tube,
        min: 12,
        max: 800,
        default: 240,
        step: 1,
        reset: 240,
    },
    sides: {
        kind: 'number',
        visual: 'polygon',
        label: 'Sides',
        hint: 'How many sides each ring of the tube has.',
        section: tube,
        min: 3,
        max: 48,
        default: 16,
        step: 1,
        reset: 16,
    },
    lines: {
        kind: 'select',
        label: 'Lines',
        hint: 'Which lines draw the tube: rings, lengthwise lines or both.',
        section: tube,
        options: LINES,
        default: 'rings',
    },
    gridStep: {
        kind: 'number',
        visual: 'spacing',
        label: 'Grid Step',
        hint: 'Draws only every so many rings and sides.',
        section: tube,
        min: 1,
        max: 16,
        default: 4,
        step: 1,
        visibleWhen: (p: Record<string, ParamValue>) => p.lines === 'grid',
    },
    twist: {
        kind: 'number',
        visual: 'twist',
        label: 'Twist',
        hint: 'How many full turns the tube surface twists along the path.',
        section: tube,
        min: -12,
        max: 12,
        default: 0,
        step: 1,
        reset: 0,
    },
    bulge: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Bulge',
        hint: 'How much the tube swells and thins along its length.',
        section: tube,
        min: 0,
        max: 0.9,
        default: 0,
        step: 0.001,
        reset: 0,
    },
    bulgeWaves: {
        kind: 'number',
        visual: 'frequency',
        label: 'Bulge Waves',
        hint: 'How many swellings run along the tube.',
        section: tube,
        min: 1,
        max: 40,
        default: 10,
        step: 1,
        visibleWhen: (p: Record<string, ParamValue>) => (p.bulge as number) > 0,
    },

    yaw: {
        kind: 'number',
        label: 'Yaw',
        hint: 'Turns the knot to look at it from a different side.',
        unit: '°',
        pair: { y: 'pitch', label: 'View', control: 'sphere' },
        section: view,
        min: 0,
        max: 360,
        default: 0,
        step: 1,
        reset: 0,
    },
    pitch: {
        kind: 'number',
        label: 'Pitch',
        hint: 'Tilts the knot to look at it from above or below.',
        unit: '°',
        section: view,
        min: -90,
        max: 90,
        default: 25,
        step: 1,
        reset: 0,
    },
    roll: {
        kind: 'number',
        label: 'Roll',
        hint: 'Turns the knot around the line of view.',
        unit: '°',
        control: 'dial',
        section: view,
        min: 0,
        max: 360,
        default: 0,
        step: 1,
        reset: 0,
    },
    perspective: {
        kind: 'number',
        visual: 'perspective',
        label: 'Perspective',
        hint: 'How much nearer parts look bigger than far parts.',
        section: view,
        min: 0,
        max: 1,
        default: 0.4,
        step: 0.01,
    },
    scale: {
        kind: 'number',
        visual: 'size',
        label: 'Scale',
        hint: 'How big the knot is on the sheet.',
        section: view,
        min: 0.1,
        max: 2,
        default: 0.8,
        step: 0.01,
        reset: 0.8,
    },

    lightYaw: {
        kind: 'number',
        label: 'Light Yaw',
        hint: 'Where the light comes from, left or right.',
        unit: '°',
        pair: { y: 'lightPitch', label: 'Light', control: 'sphere' },
        section: surface,
        only: 'color',
        min: -180,
        max: 180,
        default: -35,
        step: 1,
    },
    lightPitch: {
        kind: 'number',
        label: 'Light Pitch',
        hint: 'Where the light comes from, above or below.',
        unit: '°',
        section: surface,
        only: 'color',
        min: -90,
        max: 90,
        default: 40,
        step: 1,
    },
    shadow: {
        kind: 'color',
        label: 'Shadow',
        hint: 'The color of the tube where the light does not reach.',
        section: surface,
        only: 'color',
        default: '#1c0f3a',
    },
    mid: {
        kind: 'color',
        label: 'Mid',
        hint: 'The color of the tube in half light.',
        section: surface,
        only: 'color',
        default: '#d6336c',
    },
    highlight: {
        kind: 'color',
        label: 'Highlight',
        hint: 'The color of the tube where the light is strongest.',
        section: surface,
        only: 'color',
        default: '#ffe0a3',
    },
    fog: {
        kind: 'number',
        label: 'Fog',
        hint: 'Fades far parts of the tube into the background color.',
        section: surface,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.35,
        step: 0.01,
        reset: 0,
    },

    strokeColor: {
        kind: 'color',
        label: 'Stroke',
        hint: 'The color of the lines on the tube.',
        section: stroke,
        only: 'color',
        default: '#12081f',
    },
    strokeAlpha: {
        kind: 'number',
        label: 'Stroke Alpha',
        hint: 'How see-through the lines on the tube are.',
        tint: ['strokeColor'],
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.45,
        step: 0.01,
    },
    strokeWidth: {
        kind: 'number',
        visual: 'stroke',
        label: 'Stroke Width',
        hint: 'How thick the lines look in the preview.',
        section: stroke,
        only: 'color',
        min: 0,
        max: 1,
        default: 0.08,
        step: 0.001,
    },

    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        hint: 'The direction of the background color gradient.',
        unit: '°',
        control: 'dial',
        tint: ['bgStart', 'bgEnd'],
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 90,
        step: 1,
    },
    bgStart: {
        kind: 'color',
        label: 'Bg Start',
        hint: 'The first color of the background gradient. Fog fades to it.',
        section: background,
        only: 'color',
        default: '#0b0a1a',
    },
    bgEnd: {
        kind: 'color',
        label: 'Bg End',
        hint: 'The last color of the background gradient.',
        section: background,
        only: 'color',
        default: '#231338',
    },

    ringPen: {
        kind: 'pen',
        label: 'Ring Pen',
        hint: 'The pen that draws the lines around the tube.',
        section: pens,
        default: 1,
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.lines !== 'lengthwise',
    },
    lengthPen: {
        kind: 'pen',
        label: 'Length Pen',
        hint: 'The pen that draws the lines along the tube.',
        section: pens,
        default: 1,
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.lines !== 'rings',
    },

    ...colorParams('oklch'),
} as const

/** The params of the tube: the shape, tube and view keys of the sheet and the light, with the same specs. */
const tubeParams = {
    curve: knotSheet.curve,
    p: knotSheet.p,
    q: knotSheet.q,
    minor: knotSheet.minor,
    freqA: knotSheet.freqA,
    freqB: knotSheet.freqB,
    freqC: knotSheet.freqC,
    phase: knotSheet.phase,
    fill: knotSheet.fill,
    tubeRadius: knotSheet.tubeRadius,
    rings: knotSheet.rings,
    sides: knotSheet.sides,
    lines: knotSheet.lines,
    gridStep: knotSheet.gridStep,
    twist: knotSheet.twist,
    bulge: knotSheet.bulge,
    bulgeWaves: knotSheet.bulgeWaves,
    yaw: knotSheet.yaw,
    pitch: knotSheet.pitch,
    roll: knotSheet.roll,
    perspective: knotSheet.perspective,
    scale: knotSheet.scale,
    lightYaw: knotSheet.lightYaw,
    lightPitch: knotSheet.lightPitch,
}

type P = ParamValues<typeof tubeParams>

/** The faces that face the viewer, far → near, with the edges each one draws and the face that owns each edge. */
interface Data {
    /** Per face 10 numbers: the closed outline in frame mm. */
    pts: Float64Array
    /** Per face 3 numbers: view-space normal. */
    normals: Float64Array
    depth: Float64Array
    /** Per face: bit 1 draws the ring edge p0 → p1, bit 2 the lengthwise edge p1 → p2. */
    edges: Uint8Array
    /** Per face: the face that its ring edge belongs to for hiding, the nearer of the two faces that share it. */
    ringOwner: Int32Array
    /** Per face: the face that its lengthwise edge belongs to for hiding. */
    lengthOwner: Int32Array
}

/** Params that change the faces. */
const GEOMETRY = [
    'curve',
    'p',
    'q',
    'minor',
    'freqA',
    'freqB',
    'freqC',
    'phase',
    'tubeRadius',
    'rings',
    'sides',
    'lines',
    'gridStep',
    'twist',
    'bulge',
    'bulgeWaves',
    'yaw',
    'pitch',
    'roll',
    'perspective',
    'scale',
] as const satisfies readonly (keyof P)[]

const TAU = Math.PI * 2
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

/**
 * The closed center curves, scaled to a radius of 1. A torus knot whose p and q share a factor is a link of several
 * loops, one curve each.
 */
export function knotCurves(p: P): Vec3[][] {
    const curves: Vec3[][] = []
    if (p.curve === 'lissajous') {
        const ph = (p.phase * Math.PI) / 180
        const n = Math.max(12, Math.round(p.rings))
        curves.push(
            Array.from({ length: n }, (_, i): Vec3 => {
                const t = (i / n) * TAU
                return [Math.cos(p.freqA * t + ph), Math.cos(p.freqB * t), Math.cos(p.freqC * t + 2 * ph)]
            })
        )
    } else {
        const turns = Math.max(1, Math.round(p.p))
        const loops = Math.max(0, Math.round(p.q))
        const g = gcd(turns, loops)
        const p1 = turns / g
        const q1 = loops / g
        const r = p.minor
        const n = Math.max(12, Math.round(p.rings / g))
        for (let k = 0; k < g; k++) {
            // the loops of a link are the same knot, shifted around the tube
            const shift = q1 > 0 ? 0 : (TAU * k) / g
            const turn = q1 > 0 ? (TAU * k) / (g * q1) : 0
            curves.push(
                Array.from({ length: n }, (_, i): Vec3 => {
                    const t = (i / n) * TAU
                    const phi = p1 * t + turn
                    const theta = q1 * t + shift
                    const ring = 1 + r * Math.cos(theta)
                    return [ring * Math.cos(phi), ring * Math.sin(phi), r * Math.sin(theta)]
                })
            )
        }
    }
    let max = 0
    for (const c of curves) for (const v of c) max = Math.max(max, Math.hypot(v[0], v[1], v[2]))
    const k = max > 1e-9 ? 1 / max : 1
    return curves.map((c) => c.map((v) => mul(v, k)))
}

/** A closed tube around `path` whose rings turn `twist` full turns along it; quads like `tubeMesh`. */
function twistedTube(path: readonly Vec3[], radius: (i: number) => number, sides: number, twist: number): Quad[] {
    const n = path.length
    const { tangents, normals } = transportFrames(path, true)
    const rings = path.map((c, i) => {
        const r = radius(i)
        const bin = cross(tangents[i], normals[i])
        const offset = (TAU * twist * i) / n
        return Array.from({ length: sides }, (_, j) => {
            const a = (j / sides) * TAU + offset
            return add(c, add(mul(normals[i], r * Math.cos(a)), mul(bin, r * Math.sin(a))))
        })
    })
    const out: Quad[] = []
    for (let i = 0; i < n; i++) {
        const a = rings[i]
        const b = rings[(i + 1) % n]
        for (let j = 0; j < sides; j++) {
            const k = (j + 1) % sides
            const normal = normalize(cross(sub(a[k], a[j]), sub(b[j], a[j])))
            out.push({ p: [a[j], a[k], b[k], b[j]], normal, u: i / n, v: j / sides })
        }
    }
    return out
}

/** The faces that face the viewer, far → near, with the edges each one draws and their owners. */
function knotFaces(p: P, frame: Size): Data {
    const sides = Math.max(3, Math.round(p.sides))
    const twist = Math.round(p.twist)
    const waves = Math.max(1, Math.round(p.bulgeWaves))
    const quads: Quad[] = []
    const ringOf: number[] = []
    // the quads that share a face's ring edge (the ring before) and its lengthwise edge (the next side)
    const ringNeighbour: number[] = []
    const sideNeighbour: number[] = []
    for (const path of knotCurves(p)) {
        const n = path.length
        const base = quads.length
        const radius = (i: number) => p.tubeRadius * (1 + p.bulge * Math.sin((TAU * waves * i) / n))
        const tubeQuads = twistedTube(path, radius, sides, twist)
        tubeQuads.forEach((_, k) => {
            const ring = Math.floor(k / sides)
            const side = k % sides
            ringOf.push(ring)
            ringNeighbour.push(base + ((ring - 1 + n) % n) * sides + side)
            sideNeighbour.push(base + ring * sides + ((side + 1) % sides))
        })
        quads.push(...tubeQuads)
    }

    const cam: Camera = { yaw: p.yaw, pitch: p.pitch, roll: p.roll, perspective: p.perspective, scale: p.scale }
    const faces = projectFaces(quads, cam, frame, true)
    const step = p.lines === 'grid' ? Math.max(1, Math.round(p.gridStep)) : 1
    const rings = p.lines !== 'lengthwise'
    const lengthwise = p.lines !== 'rings'

    const n = faces.length
    const pts = new Float64Array(n * 10)
    const normals = new Float64Array(n * 3)
    const depth = new Float64Array(n)
    const edges = new Uint8Array(n)
    const ringOwner = new Int32Array(n)
    const lengthOwner = new Int32Array(n)
    // where each quad is in `faces` (far → near); -1 for culled quads
    const faceOf = new Int32Array(quads.length).fill(-1)
    faces.forEach((f, i) => (faceOf[f.index] = i))
    faces.forEach((f, i) => {
        pts.set(f.pts, i * 10)
        normals.set(f.normal, i * 3)
        depth[i] = f.depth
        const side = f.index % sides
        let e = 0
        if (rings && ringOf[f.index] % step === 0) e |= 1
        if (lengthwise && (side + 1) % step === 0) e |= 2
        edges[i] = e
        // A shared edge goes to the nearer of its two faces: occlude fills a face only after testing its own lines,
        // so the farther face can not hide the edge, and the fills tile without cracks for hidden lines to leak.
        if (e & 1) ringOwner[i] = Math.max(i, faceOf[ringNeighbour[f.index]])
        if (e & 2) lengthOwner[i] = Math.max(i, faceOf[sideNeighbour[f.index]])
    })
    return { pts, normals, depth, edges, ringOwner, lengthOwner }
}

/**
 * The edges of the faces as lines, grouped by the face that owns them, far → near; inside a face by the face they come
 * from, far → near, the ring edge (part 0) before the lengthwise edge (part 1).
 */
function edgeLines({ pts, edges, ringOwner, lengthOwner }: Data): ShapeLines['lines'] {
    const n = edges.length
    // where the lines of each owner start: a counting sort keeps the order of the faces inside an owner
    const start = new Int32Array(n + 1)
    for (let i = 0; i < n; i++) {
        if (edges[i] & 1) start[ringOwner[i] + 1]++
        if (edges[i] & 2) start[lengthOwner[i] + 1]++
    }
    for (let s = 0; s < n; s++) start[s + 1] += start[s]
    const lines: ShapeLines['lines'][number][] = new Array(start[n])
    for (let i = 0; i < n; i++) {
        const o = i * 10
        if (edges[i] & 1) {
            const shape = ringOwner[i]
            lines[start[shape]++] = { part: 0, shape, points: [pts[o], pts[o + 1], pts[o + 2], pts[o + 3]] }
        }
        if (edges[i] & 2) {
            const shape = lengthOwner[i]
            lines[start[shape]++] = { part: 1, shape, points: [pts[o + 2], pts[o + 3], pts[o + 4], pts[o + 5]] }
        }
    }
    return lines
}

/** The outline of each face, the shape that hides with it. */
function faceFills(pts: Float64Array): number[][][] {
    const n = pts.length / 10
    const fills: number[][][] = new Array(n)
    for (let i = 0; i < n; i++) {
        const outline: number[] = new Array(10)
        for (let k = 0; k < 10; k++) outline[k] = pts[i * 10 + k]
        fills[i] = [outline]
    }
    return fills
}

/** `a` mixed toward `b` by `t` in sRGB; both `#rrggbb`. */
function mixHex(a: string, b: string, t: number): string {
    if (t <= 0) return a
    const ca = parseInt(a.slice(1, 7), 16)
    const cb = parseInt(b.slice(1, 7), 16)
    let out = '#'
    for (const shift of [16, 8, 0]) {
        const x = (ca >> shift) & 255
        const y = (cb >> shift) & 255
        out += Math.round(x + (y - x) * t)
            .toString(16)
            .padStart(2, '0')
    }
    return out
}

/** The tube around the knot as faces that hide each other; its edges are ring (part 0) and lengthwise (part 1) lines. */
export const knotTubeNode = defineNode({
    type: 'knot-tube',
    name: 'Knot Tube',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: tubeParams,
    // Drag turns the view: a full frame width is one turn.
    canvas: (_p, frame) => [
        {
            kind: 'drag',
            label: 'Turn the view',
            x: { key: 'yaw', per: 360 / frame.w, wrap: true },
            y: { key: 'pitch', per: 360 / frame.w },
        },
        { kind: 'rotate', label: 'Roll', key: 'roll', sign: -1, wrap: true },
        { kind: 'scale', label: 'Knot scale', key: 'scale' },
    ],
    // Hidden Lines over a few thousand faces takes a moment, and the tool runs off the main thread only when every
    // heavy node does.
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare: (p, { frame }): Data => knotFaces(p, frame),

    // Each face is a shape; an edge belongs to the nearer of its two faces, and its pen goes by its kind. Built at the
    // first read: with Fill off Hidden Lines' prepare reads none.
    lineArt(p, _ctx, _inputs, data) {
        let lines: ShapeLines['lines'] | undefined
        return {
            count: 2,
            shapeCount: data.depth.length,
            get lines() {
                return (lines ??= edgeLines(data))
            },
            hides: p.fill,
            fills: p.fill ? faceFills(data.pts) : undefined,
            prepared: true,
        }
    },

    // each face, far → near, lit by the light: its fill with a hairline that hides the seams, then its own edges
    paints(p, ctx, _inputs, data) {
        const { pts, normals, depth, edges } = data
        const shapes: ShapePaints['shapes'] = new Array(depth.length)
        for (let i = 0; i < depth.length; i++) {
            const normal: Vec3 = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]]
            shapes[i] = {
                t: lambert(normal, p.lightYaw, p.lightPitch),
                depth: depth[i],
                paint(target, fill, stroke) {
                    const o = i * 10
                    // a hairline in the fill color hides the seams between neighbouring faces
                    target.path([pts.subarray(o, o + 10)], true, {
                        fill: fill.fill,
                        fillOpacity: fill.fillOpacity,
                        stroke: fill.fill,
                        strokeWidth: 0.12,
                        strokeOpacity: 1,
                    })
                    if (!(stroke.strokeOpacity > 0 && stroke.strokeWidth > 0) || edges[i] === 0) return
                    const lines: ArrayLike<number>[] = []
                    if (edges[i] & 1) lines.push(pts.subarray(o, o + 4))
                    if (edges[i] & 2) lines.push(pts.subarray(o + 2, o + 6))
                    target.path(lines, false, stroke)
                },
            }
        }
        return { strokeUnit: ctx.frame.w / 100, shapes }
    },
})

// The pens of the sheet without their rule: it reads `lines` of Knot Tube, so the sheet keeps it.
const { visibleWhen: _ringRule, ...ringPen } = knotSheet.ringPen
const { visibleWhen: _lengthRule, ...lengthPen } = knotSheet.lengthPen

/** Gives the ring edges and the lengthwise edges a pen each. */
export const knotPensNode = kindPensNode('knot-pens', 'Knot Pens', 'ringPen', 'lengthPen', {
    first: ringPen,
    second: lengthPen,
})

/** Draws the background, then paints the faces in a ramp of three colours over their light, far faces fading into it. */
export const knotColoursNode = defineNode({
    type: 'knot-colours',
    name: 'Knot Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        shadow: knotSheet.shadow,
        mid: knotSheet.mid,
        highlight: knotSheet.highlight,
        fog: knotSheet.fog,
        strokeColor: knotSheet.strokeColor,
        strokeAlpha: knotSheet.strokeAlpha,
        strokeWidth: knotSheet.strokeWidth,
        bgAngle: knotSheet.bgAngle,
        bgStart: knotSheet.bgStart,
        bgEnd: knotSheet.bgEnd,
        colorSpace: knotSheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, { frame }, inputs) {
        const v = inputs.shapes
        const shade = colorRamp([p.shadow, p.mid, p.highlight], p.colorSpace)
        const fogColor = colorRamp([p.bgStart], p.colorSpace)(0)
        const strokeColor = colorRamp([p.strokeColor], p.colorSpace)(0)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        // the stroke colour is faded only when a stroke is drawn: with none, a paint draws no stroke (Knot Tube) or its
        // shape has no depth and so no fog
        const drawStroke = p.strokeAlpha > 0 && strokeWidth > 0

        target.rect(0, 0, frame.w, frame.h, {
            fill: linearGradient(frame, p.bgAngle, [p.bgStart, p.bgEnd], 10),
        })

        // the fog goes over the shapes that have a depth; one with none is not faded
        let near = -Infinity
        let far = Infinity
        for (const s of v.shapes) {
            if (s.depth === undefined) continue
            near = Math.max(near, s.depth)
            far = Math.min(far, s.depth)
        }
        const range = near - far > 1e-9 ? near - far : 1

        for (const s of v.shapes) {
            const fog = s.depth === undefined ? 0 : p.fog * ((near - s.depth) / range)
            const fill = mixHex(shade(s.t), fogColor, fog)
            s.paint(
                target,
                { fill, fillOpacity: 1 },
                {
                    stroke: drawStroke ? mixHex(strokeColor, fogColor, fog) : strokeColor,
                    strokeOpacity: p.strokeAlpha,
                    strokeWidth,
                },
                shade
            )
        }
    },
})

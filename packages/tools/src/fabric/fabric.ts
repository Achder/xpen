import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import type { NumberSpec, ParamValue, ParamValues } from '../define'
import { isDraft } from '../draft'
import { defineNode, type ShapeLines, type ShapePaints } from '../graph/types'
import { dot, lambert, normalize, type Vec3 } from '../mesh3d'
import { simplex3 } from '../noise'
import { isMulti } from '../border'
import { kindPensNode } from '../nodes/kind-pens'
import { shapeGeometry } from '../nodes/ramp-colours'

const shape = 'Shape'
const flow = 'Flow'
const grid = 'Lines'
const light = 'Light'
const silk = 'Silk'
const stroke = 'Stroke'
const background = 'Background'
const pens = 'Pens'

const LINES = [
    { value: 'rows', label: 'Rows', glyph: 'rows' },
    { value: 'columns', label: 'Columns', glyph: 'columns' },
    { value: 'both', label: 'Both', glyph: 'both' },
] as const

const num = <const M extends Partial<NumberSpec> = {}>(
    label: string,
    section: string,
    min: number,
    max: number,
    def: number,
    step: number,
    more: M = {} as M
) => ({ kind: 'number', label, section, min, max, default: def, step, ...more }) as const
const color = (label: string, section: string, def: string) =>
    ({ kind: 'color', label, section, only: 'color', default: def }) as const

/** The params of the Fabric tool, in panel order: the template takes their order, defaults, resets and hints. */
export const fabricSheet = {
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: shape,
        only: 'lineArt',
        default: true,
        hint: 'The cloth hides the lines behind its folds, like a solid sheet.',
    },
    folds: num('Folds', shape, 1, 6, 3, 1, {
        visual: 'count',
        reset: 3,
        hint: 'How many fold patterns lie on top of each other.',
    }),
    foldScale: num('Fold Size', shape, 0.1, 1.5, 0.5, 0.001, {
        visual: 'spacing',
        reset: 0.5,
        hint: 'How wide the folds are.',
    }),
    foldDepth: num('Fold Depth', shape, 0, 0.6, 0.32, 0.001, {
        visual: 'amplitude',
        reset: 0.32,
        hint: 'How high the folds rise from the sheet.',
    }),
    sharpness: num('Sharpness', shape, 1, 6, 2.5, 0.01, {
        visual: 'sharpness',
        reset: 1,
        hint: 'Makes the crests narrow and sharp, and the troughs wide.',
    }),
    flowAngle: num('Fold Angle', shape, 0, 180, 35, 1, {
        reset: 35,
        control: 'dial',
        unit: '°',
        hint: 'The direction in which the main folds run.',
    }),
    slide: num('Gather', shape, 0, 1, 0.5, 0.001, {
        reset: 0,
        hint: 'How much the cloth bunches up toward the crests.',
    }),

    warp: num('Warp', flow, 0, 1, 0.25, 0.001, {
        visual: 'warp',
        reset: 0,
        hint: 'How much the folds bend and wander.',
    }),
    warpScale: num('Warp Scale', flow, 0.1, 2, 0.6, 0.001, {
        visual: 'size',
        reset: 0.6,
        visibleWhen: (p: Record<string, ParamValue>) => (p.warp as number) > 0,
        hint: 'How large the bends in the folds are.',
    }),
    noise: num('Ripples', flow, 0, 1, 0.15, 0.001, {
        visual: 'noise',
        reset: 0,
        hint: 'Adds small random ripples on top of the folds.',
    }),
    seed: {
        kind: 'seed',
        label: 'Seed',
        section: flow,
        default: 0.4242,
        hint: 'Picks a different random set of folds.',
    },

    rows: num('Rows', grid, 10, 400, 180, 1, {
        visual: 'count',
        reset: 180,
        hint: 'How many lines run across the cloth.',
    }),
    detail: num('Detail', grid, 20, 600, 220, 1, {
        visual: 'detail',
        reset: 220,
        hint: 'How many points make each line. More points give smoother curves.',
    }),
    lines: {
        kind: 'select',
        label: 'Lines',
        section: grid,
        options: LINES,
        default: 'rows',
        hint: 'Draws lines across the cloth, down the cloth, or both as a grid.',
    },
    tilt: num('Tilt', grid, -80, 80, 60, 1, {
        reset: 0,
        control: 'dial',
        unit: '°',
        hint: 'Tips the cloth toward you or away from you.',
    }),

    lightYaw: num('Light Yaw', light, -180, 180, -50, 1, {
        only: 'color',
        unit: '°',
        hint: 'Turns the light around the cloth, left to right.',
        pair: { y: 'lightPitch', label: 'Light', control: 'sphere' },
    }),
    lightPitch: num('Light Pitch', light, -90, 90, 40, 1, {
        only: 'color',
        unit: '°',
        hint: 'Moves the light up or down.',
    }),
    sheen: num('Sheen', light, 0, 1, 0.6, 0.01, {
        only: 'color',
        reset: 0,
        hint: 'How bright the shiny highlights are.',
    }),
    gloss: num('Gloss', light, 1, 64, 16, 0.1, {
        visual: 'sharpness',
        only: 'color',
        reset: 16,
        hint: 'How small and sharp the highlights are. Higher looks more like satin.',
    }),

    shadow: { ...color('Shadow', silk, '#14040c'), hint: 'The cloth color in the darkest areas.' },
    mid: { ...color('Mid', silk, '#7c1632'), hint: 'The cloth color in half light.' },
    sheenColor: { ...color('Sheen', silk, '#ffd9c2'), hint: 'The cloth color in the brightest highlights.' },

    strokeColor: { ...color('Stroke', stroke, '#1c0610'), hint: 'The color of the lines on the cloth.' },
    strokeAlpha: num('Stroke Alpha', stroke, 0, 1, 0.4, 0.01, {
        only: 'color',
        tint: ['strokeColor'],
        hint: 'How solid the lines are. Zero hides them.',
    }),
    strokeWidth: num('Stroke Width', stroke, 0, 1, 0.05, 0.001, {
        visual: 'stroke',
        only: 'color',
        hint: 'How thick the lines are.',
    }),

    bgAngle: num('Bg Angle', background, 0, 360, 90, 1, {
        only: 'color',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
        hint: 'The direction of the background color gradient.',
    }),
    bgStart: { ...color('Bg Start', background, '#14040c'), hint: 'The first color of the background gradient.' },
    bgEnd: { ...color('Bg End', background, '#2a0a18'), hint: 'The last color of the background gradient.' },

    rowPen: {
        kind: 'pen',
        label: 'Row Pen',
        section: pens,
        default: 1,
        hint: 'The pen that draws the rows.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.lines !== 'columns',
    },
    columnPen: {
        kind: 'pen',
        label: 'Column Pen',
        section: pens,
        default: 1,
        hint: 'The pen that draws the columns.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.lines !== 'rows',
    },

    ...colorParams('oklch'),
} as const

/**
 * The params of Fabric Sheet (the cloth): the shape, flow and line keys and the light of the param sheet `fabricSheet`,
 * with the same specs.
 */
const clothParams = {
    fill: fabricSheet.fill,
    folds: fabricSheet.folds,
    foldScale: fabricSheet.foldScale,
    foldDepth: fabricSheet.foldDepth,
    sharpness: fabricSheet.sharpness,
    flowAngle: fabricSheet.flowAngle,
    slide: fabricSheet.slide,
    warp: fabricSheet.warp,
    warpScale: fabricSheet.warpScale,
    noise: fabricSheet.noise,
    seed: fabricSheet.seed,
    rows: fabricSheet.rows,
    detail: fabricSheet.detail,
    lines: fabricSheet.lines,
    tilt: fabricSheet.tilt,
    lightYaw: fabricSheet.lightYaw,
    lightPitch: fabricSheet.lightPitch,
    sheen: fabricSheet.sheen,
    gloss: fabricSheet.gloss,
}

type P = ParamValues<typeof clothParams>

/** The sheet as a grid of screen points, with the strips to paint far → near. */
interface Data {
    /** Grid points (rows + 1) × (cols + 1), 2 numbers each, row by row from the top of the sheet. */
    pts: Float64Array
    /** Per quad (rows × cols) 3 numbers: the view-space normal, toward the viewer. */
    normals: Float64Array
    rows: number
    cols: number
    /** The strips (grid rows) to paint, far → near; strips completely outside the frame are left out. */
    order: Uint32Array
    /** Column lines are drawn at every `colStep`-th grid column. */
    colStep: number
    /** The grid keeps every `f`-th of the `fullCols` columns of the full grid: f > 1 in a draft only. */
    f: number
    fullCols: number
}

/** Params that change the grid. */
const GEOMETRY = [
    'folds',
    'foldScale',
    'foldDepth',
    'sharpness',
    'flowAngle',
    'slide',
    'warp',
    'warpScale',
    'noise',
    'seed',
    'rows',
    'detail',
    'lines',
    'tilt',
] as const satisfies readonly (keyof P)[]

const TAU = Math.PI * 2
const RAD = Math.PI / 180
/** A draft keeps fewer grid columns, at most this far apart (mm), unless Detail already puts them further apart. */
const DRAFT_STEP_MM = 2

/** A small seeded random generator (mulberry32), 0..1. */
export function random(seed: number): () => number {
    let a = Math.round(seed * 1e6) >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

export interface Fold {
    /** Unit vector across the fold (the crests run perpendicular to it). */
    dx: number
    dy: number
    /** Radians per mm across the fold. */
    k: number
    phase: number
    /** Share of the depth, all folds together sum to 1. */
    weight: number
    /** The sideways gather, in mm. */
    gather: number
}

/** Radians per mm across fold `i`; `rand`: the random numbers of the seed, of which it takes the next one. */
export const foldRate = (foldSize: number, size: number, i: number, rand: () => number) =>
    TAU / Math.max(1, foldSize * size * Math.pow(0.62, i) * (0.85 + 0.3 * rand()))

/** The big folds: the first runs along Fold Angle, the others are smaller and turned a little. */
export function makeFolds(p: Pick<P, 'folds' | 'foldScale' | 'flowAngle' | 'slide' | 'seed'>, size: number): Fold[] {
    const rand = random(p.seed)
    const count = Math.max(1, Math.min(6, Math.round(p.folds)))
    const folds: Fold[] = []
    let total = 0
    for (let i = 0; i < count; i++) {
        const angle = (p.flowAngle + 90 + (i === 0 ? 0 : (rand() - 0.5) * 70)) * RAD
        const k = foldRate(p.foldScale, size, i, rand)
        const weight = 1 / (1 + 0.8 * i)
        total += weight
        folds.push({
            dx: Math.cos(angle),
            dy: Math.sin(angle),
            k,
            phase: rand() * TAU,
            weight,
            gather: 0,
        })
    }
    for (const f of folds) {
        f.weight /= total
        // the gather slope stays below 1/2, so the cloth never folds over sideways by itself
        f.gather = (0.5 * p.slide * f.weight) / f.k
    }
    return folds
}

/** Fold profile -1..1: Sharpness > 1 narrows the crests and widens the troughs, like cloth hanging over a ridge. */
export const profile = (s: number, sharpness: number) => 2 * Math.pow(0.5 + 0.5 * Math.sin(s), sharpness) - 1

/** The sheet in 3D (frame mm, y down, z toward the viewer) at a point of the flat cloth. */
function sheetPoint(p: P, folds: Fold[], size: number, x: number, y: number, out: Vec3): void {
    const z0 = p.seed * 17.3
    let qx = x
    let qy = y
    if (p.warp > 0) {
        const ws = Math.max(1, p.warpScale * size)
        const amount = p.warp * p.foldScale * size * 0.5
        qx += amount * simplex3(x / ws, y / ws, z0)
        qy += amount * simplex3(x / ws + 31.7, y / ws - 17.1, z0)
    }
    const depth = p.foldDepth * p.foldScale * size
    let z = 0
    let sx = 0
    let sy = 0
    for (const f of folds) {
        const s = (qx * f.dx + qy * f.dy) * f.k + f.phase
        z += f.weight * profile(s, p.sharpness)
        // cloth slides toward the crests
        const g = f.gather * Math.cos(s)
        sx += g * f.dx
        sy += g * f.dy
    }
    if (p.noise > 0) {
        const ns = (folds[0].k / TAU) * 2.7
        z += p.noise * 0.35 * simplex3(qx * ns, qy * ns, z0 + 5.3)
    }
    out[0] = x + sx
    out[1] = y + sy
    out[2] = z * depth
}

// The two grid loops are functions of their own: JavaScriptCore optimizes a long loop in a large function late, and
// in a short run of prepares they stayed in its slowest compiled tier.

/**
 * The (rows + 1) × (cols + 1) grid: `point(i, j, q)` writes the sheet point into q, which goes to `pts` as a screen
 * point (y' = y - z·sin(tilt)) and to `view` as a view-space point (y up, rotated by the tilt) for the normals.
 */
function sheetGrid(
    rows: number,
    cols: number,
    st: number,
    ct: number,
    pts: Float64Array,
    view: Float64Array,
    point: (i: number, j: number, q: Vec3) => void
): void {
    const q: Vec3 = [0, 0, 0]
    for (let j = 0; j <= rows; j++) {
        for (let i = 0; i <= cols; i++) {
            point(i, j, q)
            const k = j * (cols + 1) + i
            pts[2 * k] = q[0]
            pts[2 * k + 1] = q[1] - q[2] * st
            view[3 * k] = q[0]
            view[3 * k + 1] = -q[1] * ct + q[2] * st
            view[3 * k + 2] = q[2] * ct + q[1] * st
        }
    }
}

/**
 * The unit normal of each grid quad (toward the viewer), from its corner a, the next corner b along the row and the
 * corner d below: normalize(cross(d - a, b - a)), written out without the small arrays of the mesh3d helpers.
 */
function quadNormals(rows: number, cols: number, view: Float64Array): Float64Array {
    const normals = new Float64Array(rows * cols * 3)
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const a = 3 * (j * (cols + 1) + i)
            const b = a + 3
            const d = a + 3 * (cols + 1)
            const u0 = view[d] - view[a]
            const u1 = view[d + 1] - view[a + 1]
            const u2 = view[d + 2] - view[a + 2]
            const v0 = view[b] - view[a]
            const v1 = view[b + 1] - view[a + 1]
            const v2 = view[b + 2] - view[a + 2]
            const c0 = u1 * v2 - u2 * v1
            const c1 = u2 * v0 - u0 * v2
            const c2 = u0 * v1 - u1 * v0
            const l = Math.hypot(c0, c1, c2)
            let n0 = l > 1e-12 ? c0 / l : 0
            let n1 = l > 1e-12 ? c1 / l : 0
            let n2 = l > 1e-12 ? c2 / l : 0
            if (n2 < 0) {
                n0 = -n0
                n1 = -n1
                n2 = -n2
            }
            const o = 3 * (j * cols + i)
            normals[o] = Number.isFinite(n0) ? n0 : 0
            normals[o + 1] = Number.isFinite(n1) ? n1 : 0
            normals[o + 2] = Number.isFinite(n2) ? n2 : 1
        }
    }
    return normals
}

/** The grid and the strips to paint, far → near. */
function fabricGrid(p: P, frame: Size): Data {
    const size = (frame.w + frame.h) / 2
    const folds = makeFolds(p, size)
    const t = Math.max(-80, Math.min(80, p.tilt)) * RAD
    const st = Math.sin(t)
    const ct = Math.cos(t)

    // bleed: how far depth and gather can move a point on screen, so the sheet always covers the frame
    const maxZ = p.foldDepth * p.foldScale * size * (1 + 0.35 * p.noise)
    const maxSide = folds.reduce((n, f) => n + Math.abs(f.gather), 0)
    const spacing = frame.h / Math.max(1, Math.round(p.rows))
    const bleedY = maxZ * Math.abs(st) + maxSide + 2 * spacing
    const bleedX = maxSide + 2
    const rows = Math.max(1, Math.ceil((frame.h + 2 * bleedY) / spacing))
    const top = frame.h / 2 - (rows * spacing) / 2
    const drawCols = p.lines !== 'rows'
    const fullCols = Math.max(1, Math.round((Math.max(20, p.detail) * (frame.w + 2 * bleedX)) / frame.w))
    const step = (frame.w + 2 * bleedX) / fullCols
    const colStep = Math.max(1, Math.round(spacing / step))
    // A draft keeps every f-th grid column only (the last one stays at the right edge). Column lines stay in place, so
    // f divides colStep when they are drawn.
    let f = 1
    if (isDraft()) {
        f = Math.max(1, Math.floor(DRAFT_STEP_MM / step))
        if (drawCols) while (colStep % f) f--
    }
    const cols = Math.ceil(fullCols / f)
    // the step between column lines in grid columns (exact when they are drawn: f divides colStep then)
    const lineStep = Math.max(1, Math.round(colStep / f))

    // screen points (y' = y - z·sin(tilt)) and view-space points (y up, rotated by the tilt) for the normals
    const n = (rows + 1) * (cols + 1)
    const pts = new Float64Array(n * 2)
    const view = new Float64Array(n * 3)
    sheetGrid(rows, cols, st, ct, pts, view, (i, j, q) =>
        sheetPoint(p, folds, size, -bleedX + Math.min(i * f, fullCols) * step, top + j * spacing, q)
    )
    const normals = quadNormals(rows, cols, view)

    // With y' = y - z·sin(tilt) and depth z·cos(tilt) + y·sin(tilt), of two sheet points on the same screen spot the
    // one further down the sheet is nearer when tilt > 0 (further up when tilt < 0), whatever their z. So the strips
    // paint top → bottom for tilt ≥ 0 and bottom → top otherwise.
    const down = st >= 0
    const order: number[] = []
    for (let s = 0; s < rows; s++) {
        const j = down ? s : rows - 1 - s
        let minY = Infinity
        let maxY = -Infinity
        for (let k = j * (cols + 1); k < (j + 2) * (cols + 1); k++) {
            minY = Math.min(minY, pts[2 * k + 1])
            maxY = Math.max(maxY, pts[2 * k + 1])
        }
        if (maxY >= 0 && minY <= frame.h) order.push(j)
    }
    return { pts, normals, rows, cols, order: Uint32Array.from(order), colStep: lineStep, f, fullCols }
}

/**
 * The lines of the strips, far → near: strip k of the order is shape k, with its row line or lines (part 0), then its
 * column segments (part 1). With Fill: the outline of each strip, which hides what is behind it.
 */
function stripLines(p: P, data: Data): ShapeLines {
    const { pts, rows, cols, order, colStep: lineStep, f, fullCols } = data
    // the paint order of `fabricGrid`
    const down = Math.sin(Math.max(-80, Math.min(80, p.tilt)) * RAD) >= 0
    const drawRows = p.lines !== 'columns'
    const drawCols = p.lines !== 'rows'
    // a plain loop: Array.from on a typed array is several times slower, and there are two row copies per strip
    const rowLine = (j: number) => {
        const line = new Array<number>((cols + 1) * 2)
        for (let k = 0; k < line.length; k++) line[k] = pts[j * (cols + 1) * 2 + k]
        return line
    }
    const strip = (j: number) => {
        const lo = rowLine(j)
        const hi = rowLine(j + 1)
        const ring = lo
        for (let k = hi.length - 2; k >= 0; k -= 2) ring.push(hi[k], hi[k + 1])
        ring.push(lo[0], lo[1])
        return ring
    }
    const lines: ShapeLines['lines'][number][] = []
    const fills: number[][][] | undefined = p.fill ? new Array(order.length) : undefined
    for (let shape = 0; shape < order.length; shape++) {
        const j = order[shape]
        // a row line between two strips belongs to the nearer one
        if (drawRows) {
            lines.push({ part: 0, shape, points: rowLine(down ? j : j + 1) })
            if (j === (down ? rows - 1 : 0)) lines.push({ part: 0, shape, points: rowLine(down ? j + 1 : j) })
        }
        if (drawCols) {
            // the bound of the full grid: a draft keeps the last column at the right edge
            for (let i = 0; i * f <= fullCols; i += lineStep) {
                const a = j * (cols + 1) + i
                const b = a + cols + 1
                lines.push({ part: 1, shape, points: [pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1]] })
            }
        }
        if (fills) fills[shape] = [strip(j)]
    }
    return { count: 2, shapeCount: order.length, lines, hides: p.fill, fills }
}

/** Shade levels: neighbouring quads with the same level are painted as one polygon. */
const LEVELS = 160

/** A sheet of cloth in folds, as strips that hide each other; its lines are rows (part 0) and columns (part 1). */
export const fabricSheetNode = defineNode({
    type: 'fabric-sheet',
    name: 'Fabric Sheet',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: clothParams,
    canvas: (_p, frame) => [
        { kind: 'drag', label: 'Tilt the cloth', y: { key: 'tilt', per: 160 / frame.h } },
        // Folds run both ways: 180° is a full turn of their direction.
        { kind: 'rotate', label: 'Fold angle', key: 'flowAngle', sign: 1, wrap: true },
    ],
    // the grid takes a moment, and the tool runs off the main thread only when every heavy node does
    worker: true,
    gpuPreview: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare: (p, { frame }): Data => fabricGrid(p, frame),

    // Built from the grid at a cost, so not `prepared`: Hidden Lines builds them one time, in its prepare.
    lineArt: (p, _ctx, _inputs, data) => stripLines(p, data),

    // each strip, far → near: runs of quads lit alike, each in the ramp colour of its light, then the strip's lines
    paints(p, ctx, _inputs, data) {
        const { pts, normals, cols, order, colStep } = data
        const down = p.tilt >= 0

        // Blinn-Phong half vector between the light and the viewer, for the satin sheen
        const cp = Math.cos(p.lightPitch * RAD)
        const half = normalize([
            cp * Math.sin(p.lightYaw * RAD),
            Math.sin(p.lightPitch * RAD),
            cp * Math.cos(p.lightYaw * RAD) + 1,
        ])
        const shadeOf = (o: number) => {
            const nv: Vec3 = [normals[o], normals[o + 1], normals[o + 2]]
            const diffuse = lambert(nv, p.lightYaw, p.lightPitch)
            const spec = Math.pow(Math.max(0, dot(nv, half)), p.gloss)
            const v = 0.06 + 0.6 * diffuse + p.sheen * spec
            return Math.round(Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0)) * (LEVELS - 1))
        }
        const point = (j: number, i: number, ring: number[]) => {
            const k = 2 * (j * (cols + 1) + i)
            ring.push(pts[k], pts[k + 1])
        }

        const n = order.length
        const shapes: ShapePaints['shapes'] = new Array(n)
        for (let s = 0; s < n; s++) {
            const j = order[s]
            shapes[s] = {
                t: s / Math.max(1, n - 1),
                paint(target, fill, stroke, ramp) {
                    const colourOf = ramp ?? (() => fill.fill)
                    // runs of quads with the same shade, as one polygon each
                    for (let i0 = 0; i0 < cols;) {
                        const level = shadeOf(3 * (j * cols + i0))
                        let i1 = i0 + 1
                        while (i1 < cols && shadeOf(3 * (j * cols + i1)) === level) i1++
                        const ring: number[] = []
                        for (let i = i0; i <= i1; i++) point(j, i, ring)
                        for (let i = i1; i >= i0; i--) point(j + 1, i, ring)
                        const colour = colourOf(level / (LEVELS - 1))
                        // a hairline in the fill color hides the seams between neighbouring runs
                        target.path([ring], true, {
                            fill: colour,
                            fillOpacity: 1,
                            stroke: colour,
                            strokeWidth: 0.12,
                            strokeOpacity: 1,
                        })
                        i0 = i1
                    }
                    if (!(stroke.strokeOpacity > 0 && stroke.strokeWidth > 0)) return
                    const lines: number[][] = []
                    if (p.lines !== 'columns') {
                        const row: number[] = []
                        for (let i = 0; i <= cols; i++) point(down ? j : j + 1, i, row)
                        lines.push(row)
                    }
                    if (p.lines !== 'rows') {
                        for (let i = 0; i <= cols; i += colStep) {
                            const seg: number[] = []
                            point(j, i, seg)
                            point(j + 1, i, seg)
                            lines.push(seg)
                        }
                    }
                    target.path(lines, false, stroke)
                },
            }
        }
        return { strokeUnit: ctx.frame.w / 100, shapes }
    },
})

// The pens of the sheet without their rule: it reads `lines` of Fabric Sheet, so the sheet keeps it.
const { visibleWhen: _rowRule, ...rowPen } = fabricSheet.rowPen
const { visibleWhen: _columnRule, ...columnPen } = fabricSheet.columnPen

/** Gives the rows and the columns a pen each. */
export const fabricPensNode = kindPensNode('fabric-pens', 'Row and Column Pens', ['rowPen', 'columnPen'], {
    rowPen,
    columnPen,
})

/** Paints the strips in a ramp of three colours over their light, and their lines in one colour. */
export const fabricColoursNode = defineNode({
    type: 'fabric-colours',
    name: 'Fabric Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        shadow: fabricSheet.shadow,
        mid: fabricSheet.mid,
        sheenColor: fabricSheet.sheenColor,
        strokeColor: fabricSheet.strokeColor,
        strokeAlpha: fabricSheet.strokeAlpha,
        strokeWidth: fabricSheet.strokeWidth,
        colorSpace: fabricSheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const ramp = colorRamp([p.shadow, p.mid, p.sheenColor], p.colorSpace)
        const stroke = {
            stroke: colorRamp([p.strokeColor], p.colorSpace)(0),
            strokeOpacity: p.strokeAlpha,
            strokeWidth: p.strokeWidth * v.strokeUnit,
        }
        for (const s of v.shapes) s.paint(target, { fill: ramp(s.t), fillOpacity: 1 }, stroke, ramp)
    },
})

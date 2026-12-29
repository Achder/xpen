import type { Size } from '@xpen/vector/types'
import { isMulti, penListParam } from '../border'
import { colorParams, colorRamp, linearGradient } from '../color/mix'
import { defineTool, type NumberSpec, type ParamValues } from '../define'
import { coarser } from '../draft'
import { add, cross, dot, mul, normalize, type Vec3 } from '../mesh3d'
import {
    occludeGeometry,
    packLines,
    packParts,
    unpackLines,
    unpackParts,
    type PackedLines,
    type PackedParts,
} from '../occlude'
import { spreadPens } from '../pens'
import { geodesicGrid, type Pattern } from './geodesic'
import { wobbler } from './pack'
import { chartOf, coveredBy, fineSurface, outlineOf, paintOrder, surfaceOf, type Chart } from './skin'
import { fillPage, type Pile } from './soft'

const container = 'Container'
const shape = 'Shape'
const grid = 'Grid'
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

const color = (label: string, section: string, def: string, hint: string) =>
    ({ kind: 'color', label, section, only: 'color', default: def, hint }) as const

const params = {
    count: num('Blobs', container, 1, 250, 30, 1, {
        hint: 'How many blobs to put in. They keep their size, so more blobs fill the page; those that do not fit are left out.',
        visual: 'count',
    }),
    size: num('Blob Size', container, 10, 150, 50, 1, {
        unit: 'mm',
        hint: 'The mean size of a blob. Pressure blows it up from there.',
        visual: 'size',
    }),
    variety: num('Size Variety', container, 0, 1, 0.7, 0.01, {
        hint: 'Low makes all blobs about the same size; high mixes small and large ones.',
    }),
    depth: num('Depth', container, 1, 4, 2, 0.05, {
        hint: 'How many blobs lie behind each other in the container.',
    }),
    gap: num('Gap', container, 0, 10, 0.8, 0.1, {
        unit: 'mm',
        hint: 'The space between blobs that touch.',
        visual: 'spacing',
    }),
    seed: { kind: 'seed', label: 'Seed', section: container, default: 0.37, hint: 'Picks a different random packing.' },

    pressure: num('Pressure', shape, 0, 1, 0.6, 0.01, {
        hint: 'Blows the blobs up. On a full page, low leaves them loose and round, high presses them flat against each other.',
        visual: 'size',
    }),
    softness: num('Softness', shape, 0, 1, 0.5, 0.01, {
        hint: 'Low keeps the blobs firm and round; high lets them sag under weight and fit tightly together.',
        visual: 'softness',
    }),
    gravity: {
        kind: 'toggle',
        label: 'Gravity',
        section: shape,
        default: false,
        hint: 'Lets the blobs fall down and pile up at the bottom of the page.',
    },
    wobble: num('Wobble', shape, 0, 1, 0, 0.01, {
        hint: 'Bends the blobs out of their natural shape. The page edges stay in place.',
        visual: 'warp',
    }),

    pattern: {
        kind: 'select',
        label: 'Pattern',
        section: grid,
        options: [
            { value: 'triangles', label: 'Triangles' },
            { value: 'hexagons', label: 'Hexagons' },
        ],
        default: 'triangles',
        hint: 'The cells of the geodesic grid on each blob.',
    },
    density: num('Grid Density', grid, 1, 16, 7, 1, {
        hint: 'How fine the grid is. Large blobs get more cells, so the cells are about the same size on each blob.',
        visual: 'detail',
    }),
    outline: {
        kind: 'toggle',
        label: 'Outline',
        section: grid,
        default: true,
        hint: 'Draws the edge of each blob.',
    },

    // set by `offsetCopy` only: 0 in the original
    copyTurn: num('Copy Turn', grid, -45, 45, 0, 0.1, {
        unit: '°',
        hint: 'How far the grid of an offset copy is turned.',
        visibleWhen: () => false,
    }),

    back: color('Back', surface, '#1d3557', 'Fill color of the rear blobs.'),
    front: color('Front', surface, '#e76f51', 'Fill color of the front blobs.'),
    strokeColor: color('Stroke', stroke, '#f1faee', 'Color of the lines.'),
    strokeWidth: num('Stroke Width', stroke, 0, 1, 0.15, 0.001, {
        only: 'color',
        hint: 'How thick the lines are.',
        visual: 'stroke',
    }),
    bgAngle: num('Bg Angle', background, 0, 360, 90, 1, {
        only: 'color',
        hint: 'Direction of the background gradient.',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
    }),
    bgStart: color('Bg Start', background, '#0b1320', 'Color where the background gradient starts.'),
    bgEnd: color('Bg End', background, '#1b2a3a', 'Color where the background gradient ends.'),

    ...colorParams('oklch'),
    pens: penListParam('The pens, spread across the blobs from back to front.'),
} as const

type P = ParamValues<typeof params>

/** All in frame mm; a part is the index of a blob, far to near. */
interface Data {
    outlines: PackedLines
    /** The lines on the front side of each blob, also where another blob covers them. */
    drawn: PackedParts
    /** The visible lines. */
    lines: PackedParts
}

const GEOMETRY = [
    'count',
    'size',
    'variety',
    'depth',
    'gap',
    'seed',
    'pressure',
    'softness',
    'gravity',
    'wobble',
    'pattern',
    'density',
    'outline',
    'copyTurn',
] as const satisfies readonly (keyof P)[]

const OUTLINE_POINTS = 180
/** Points along a grid line, per radian at the blob center. */
const POINTS_PER_RADIAN = 20

/** The grid lines as points on the unit sphere: line i is the directions ends[i - 1] .. ends[i] of the chart. */
interface GridChart {
    chart: Chart
    ends: number[]
}

/** The charts of the last drawing, by grid and sampling: most redraws need the same ones. */
let charts = new Map<string, GridChart>()

/** The axis on the skin that the grid of an offset copy turns around; no axis of the mesh, so all lines move. */
const TURN_AXIS = normalize([0.42, 0.77, 0.23])

function turned(v: Vec3, degrees: number): Vec3 {
    const a = (degrees * Math.PI) / 180
    const along = mul(TURN_AXIS, dot(TURN_AXIS, v) * (1 - Math.cos(a)))
    return add(add(mul(v, Math.cos(a)), mul(cross(TURN_AXIS, v), Math.sin(a))), along)
}

function gridChart(frequency: number, pattern: Pattern, perRadian: number, turn: number): GridChart {
    const { vertices: still, trails } = geodesicGrid(frequency, pattern)
    const vertices = turn === 0 ? still : still.map((v) => turned(v, turn))
    const directions: Vec3[] = []
    const ends = trails.map((trail) => {
        directions.push(vertices[trail[0]])
        for (let k = 1; k < trail.length; k++) {
            const a = vertices[trail[k - 1]]
            const b = vertices[trail[k]]
            const steps = Math.max(1, Math.ceil(Math.acos(Math.min(1, dot(a, b))) * perRadian))
            for (let i = 1; i <= steps; i++) directions.push(normalize(add(mul(a, 1 - i / steps), mul(b, i / steps))))
        }
        return directions.length
    })
    return { chart: chartOf(directions), ends }
}

/** The parts of the lines that the viewer sees when no other blob is in front, as flat x, y lists. */
function frontLines(
    surface: Float64Array,
    ends: readonly number[],
    covered: (x: number, y: number, z: number) => boolean
): number[][] {
    const out: number[][] = []
    const between = (k: number, t: number, a: number) => surface[k - 4 + a] + t * (surface[k + a] - surface[k - 4 + a])
    /** Where the line gets covered, or comes out, on its way from the point before k to k. */
    const edge = (k: number, wasSeen: boolean) => {
        let [low, high] = [0, 1]
        for (let i = 0; i < 6; i++) {
            const t = (low + high) / 2
            if (covered(between(k, t, 0), between(k, t, 1), between(k, t, 2)) === wasSeen) high = t
            else low = t
        }
        return (low + high) / 2
    }
    let start = 0
    for (const end of ends) {
        let line: number[] | null = null
        let wasSeen = false
        for (let k = start * 4; k < end * 4; k += 4) {
            const facing = surface[k + 3]
            const seen = facing > 0 && !covered(surface[k], surface[k + 1], surface[k + 2])
            if (k > start * 4 && seen !== wasSeen) {
                const last = surface[k - 1]
                // the surface turns away between the two points: the line ends on the outline
                const t = facing > 0 !== last > 0 ? last / (last - facing) : edge(k, wasSeen)
                if (!line) out.push((line = []))
                line.push(between(k, t, 0), between(k, t, 1))
            }
            if (seen) {
                if (!line) out.push((line = []))
                line.push(surface[k], surface[k + 1])
            } else line = null
            wasSeen = seen
        }
        start = end
    }
    return out.filter((l) => l.length >= 4)
}

/** What is drawn of a pile, apart from its grid. */
interface Skins {
    pile: Pile
    surfaces: Float64Array[]
    covered: ((x: number, y: number, z: number) => boolean)[]
    /** The blobs from far to near. */
    order: number[]
    /** The outlines, by how many points they have (a draft has fewer). */
    outlines: Map<number, number[][]>
}

/** The last simulated pile: the grid, wobble and pen params do not change it, so they need no new simulation. */
let last: { key: string; count: number; skins: Skins } | undefined

function skinsOf(pile: Pile): Skins {
    const surfaces = pile.bodies.map(fineSurface)
    return {
        pile,
        surfaces,
        covered: pile.bodies.map((body, b) => coveredBy(body, surfaces[b])),
        order: paintOrder(pile.bodies, surfaces, pile.unit),
        outlines: new Map(),
    }
}

function skinsFor(p: P, frame: Size, seed: number): Skins {
    const { size, variety, depth, gap, pressure, softness, gravity } = p
    const count = Math.round(p.count)
    const options = { size, variety, depth, gap, pressure, softness, gravity }
    const key = JSON.stringify([options, seed, frame.w, frame.h])
    // on a full page more blobs change nothing
    const full = last && last.skins.pile.bodies.length < last.count && count > last.skins.pile.bodies.length
    if (!last || last.key !== key || (last.count !== count && !full))
        last = { key, count, skins: skinsOf(fillPage({ ...options, count }, frame, seed)) }
    return last.skins
}

export function blobsData(p: P, frame: Size): Data {
    const seed = Math.abs(p.seed) % 1
    const { pile, surfaces, covered, order, outlines } = skinsFor(p, frame, seed)
    const { bodies, unit } = pile
    const wobble = wobbler(p.wobble, 2 * unit, frame, seed)
    const outlinePoints = coarser(OUTLINE_POINTS, 0.5)
    if (!outlines.has(outlinePoints))
        outlines.set(
            outlinePoints,
            bodies.map((body, b) => outlineOf(body, surfaces[b], outlinePoints))
        )
    const plain = outlines.get(outlinePoints)!
    const perRadian = coarser(POINTS_PER_RADIAN, 0.5)
    const used = new Map<string, GridChart>()

    const shapes = order.map((b, pen) => {
        const frequency = Math.max(1, Math.round((p.density * bodies[b].radius) / unit))
        const key = [frequency, p.pattern, perRadian, p.copyTurn].join()
        const grid =
            used.get(key) ?? charts.get(key) ?? gridChart(frequency, p.pattern as Pattern, perRadian, p.copyTurn)
        used.set(key, grid)
        const outline = wobble(plain[b])
        const lines = frontLines(surfaceOf(bodies[b], grid.chart), grid.ends, covered[b]).map(wobble)
        if (p.outline) lines.push(outline)
        return { lines, fill: [outline], pen }
    })
    charts = used
    return {
        outlines: packLines(shapes.map((s) => s.fill[0])),
        drawn: packParts(shapes.flatMap(({ lines, pen }) => lines.map((points) => ({ pen, points })))),
        lines: packParts(occludeGeometry(shapes, frame)),
    }
}

export const blobsTool = defineTool<typeof params, Data>({
    id: 'blobs',
    name: 'Blobs',
    params,
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare: (p, { frame }) => blobsData(p, frame),

    color(target, p, { frame }, data) {
        const { outlines, drawn } = data ?? blobsData(p, frame)
        const fills = unpackLines(outlines)
        const shade = colorRamp([p.back, p.front], p.colorSpace)
        const strokeColor = colorRamp([p.strokeColor], p.colorSpace)(0)
        const strokeWidth = p.strokeWidth * (frame.w / 100)
        const lines: number[][][] = fills.map(() => [])
        unpackLines(drawn).forEach((l, i) => lines[drawn.parts[i]].push(l.points))
        target.rect(0, 0, frame.w, frame.h, {
            fill: linearGradient(frame, p.bgAngle, [p.bgStart, p.bgEnd], 10),
        })
        // far to near
        fills.forEach(({ points }, i) => {
            target.path([points], true, { fill: shade(fills.length > 1 ? i / (fills.length - 1) : 1) })
            if (strokeWidth > 0 && lines[i].length > 0)
                target.path(lines[i], false, { stroke: strokeColor, strokeWidth })
        })
    },

    // Any other pile would lie across the original as a muddle, so a copy keeps the blobs and changes only their grid.
    offsetCopy(_, strength, random) {
        const side = random() < 0.5 ? -1 : 1
        return { copyTurn: side * (0.7 + 0.6 * random()) * 20 * strength, outline: false }
    },

    messages(p, data) {
        const count = data.outlines.ends.length
        return count < Math.round(p.count) ? [`The page is full: ${count} of ${Math.round(p.count)} blobs fit.`] : []
    },

    lineArt(p, { frame }, data) {
        const { lines, outlines } = data ?? blobsData(p, frame)
        const count = outlines.ends.length
        return unpackParts(lines, isMulti(p) ? spreadPens(p.pens, count) : new Array<number>(count).fill(1))
    },
})

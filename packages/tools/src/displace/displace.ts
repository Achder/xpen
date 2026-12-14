import { polylineLength, type Geometry } from '@xpen/vector/geometry'
import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import { isMulti, penListParam } from '../border'
import { defineTool, type NumberSpec, type ParamValue, type ParamValues } from '../define'
import { coarser } from '../draft'
import { simplex3 } from '../noise'
import {
    joinByPen,
    occludeGeometry,
    packLines,
    packParts,
    unpackLines,
    unpackParts,
    type PackedLines,
    type PackedParts,
} from '../occlude'
import { spreadPens } from '../pens'

const lines = 'Lines'
const noise = 'Noise'
const areas = 'Areas'
const colors = 'Colors'

const STYLES = [
    { value: 'smooth', label: 'Smooth', glyph: 'smooth' },
    { value: 'ridged', label: 'Ridged', glyph: 'ridged' },
    { value: 'billow', label: 'Billow', glyph: 'billow' },
    { value: 'stepped', label: 'Stepped', glyph: 'stepped' },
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
const color = (label: string, def: string) =>
    ({ kind: 'color', label, section: colors, only: 'color', default: def }) as const

const params = {
    rows: num('Rows', lines, 2, 400, 90, 1, {
        visual: 'count',
        reset: 90,
        hint: 'How many horizontal lines run down the sheet.',
    }),
    detail: num('Detail', lines, 20, 2000, 500, 1, {
        visual: 'detail',
        reset: 500,
        hint: 'How many points make each line. More points give finer shapes.',
    }),
    marginX: num('x - Margin', lines, 0, 0.4, 0.06, 0.001, {
        visual: 'margin',
        hint: 'The empty space at the left and right edges, as a part of the width.',
    }),
    marginY: num('y - Margin', lines, 0, 0.4, 0.08, 0.001, {
        visual: 'margin',
        hint: 'The empty space at the top and bottom edges, as a part of the height.',
    }),
    amplitude: num('Amplitude', lines, -30, 30, 10, 0.01, {
        visual: 'amplitude',
        reset: 0,
        hint: 'How far the noise lifts the lines. Below zero pushes them down.',
    }),
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: lines,
        only: 'lineArt',
        default: true,
        hint: 'Each line hides the lines behind it, like a solid surface.',
    },
    flat: {
        kind: 'toggle',
        label: 'Flat Lines',
        section: lines,
        only: 'lineArt',
        default: true,
        hint: 'Keeps the flat parts of each line. Off draws only the raised parts.',
    },

    style: {
        kind: 'select',
        label: 'Style',
        section: noise,
        options: STYLES,
        default: 'ridged',
        hint: 'The shape of the hills: smooth, sharp ridges, round bumps or terraces.',
    },
    scale: num('Scale', noise, 0.2, 30, 4, 0.01, {
        visual: 'frequency',
        reset: 4,
        hint: 'How many hills fit on the sheet. Higher gives smaller hills.',
    }),
    octaves: num('Octaves', noise, 1, 8, 5, 1, {
        visual: 'noise',
        hint: 'How many layers of finer detail sit on top of the big hills.',
    }),
    warp: num('Warp', noise, 0, 3, 0.6, 0.001, {
        visual: 'warp',
        reset: 0,
        hint: 'How much the hills twist and swirl.',
    }),
    seed: {
        kind: 'seed',
        label: 'Seed',
        section: noise,
        default: 7,
        hint: 'Picks a different random pattern of hills.',
    },

    coverage: num('Coverage', areas, 0, 1, 0.55, 0.001, {
        reset: 1,
        hint: 'How much of the sheet has hills. The rest stays flat.',
    }),
    areaScale: num('Area Scale', areas, 0.2, 10, 1.6, 0.01, {
        visual: 'frequency',
        reset: 1.6,
        visibleWhen: (p: Record<string, ParamValue>) => (p.coverage as number) < 1,
        hint: 'How many hilly areas fit on the sheet. Higher gives smaller areas.',
    }),
    softness: num('Softness', areas, 0.01, 1, 0.25, 0.001, {
        visual: 'softness',
        visibleWhen: (p: Record<string, ParamValue>) => (p.coverage as number) < 1,
        hint: 'How gently the hilly areas fade into the flat areas.',
    }),

    background: { ...color('Background', '#0d0b14'), hint: 'The color of the sheet behind the lines.' },
    fillColor: { ...color('Fill', '#0d0b14'), hint: 'The color of the surface under each line.' },
    strokeStart: { ...color('Stroke Start', '#f2ede4'), hint: 'The line color at the top of the sheet.' },
    strokeEnd: { ...color('Stroke End', '#ff7a45'), hint: 'The line color at the bottom of the sheet.' },
    strokeAlpha: num('Stroke Alpha', colors, 0, 1, 1, 0.01, {
        only: 'color',
        tint: ['strokeStart'],
        hint: 'How solid the lines are. Zero hides them.',
    }),
    strokeWidth: num('Stroke Width', colors, 0, 1, 0.2, 0.001, {
        visual: 'stroke',
        only: 'color',
        hint: 'How thick the lines are.',
    }),

    ...colorParams('oklch'),
    pens: penListParam('The pens, spread evenly from the first row to the last.'),
} as const

type P = ParamValues<typeof params>

interface Data {
    /** The full rows, top to bottom: what each row hides with Fill on. */
    rows: PackedLines
    /** The drawn pieces of the rows (the whole rows with Flat Lines on) and the row of each. */
    pieces: PackedLines
    pieceRow: Uint32Array
    /** The visible pieces with Fill on, each with its row as its part (`lineArt` joins them per pen). */
    visible: PackedParts | null
}

const GEOMETRY = [
    'rows',
    'detail',
    'marginX',
    'marginY',
    'amplitude',
    'fill',
    'flat',
    'style',
    'scale',
    'octaves',
    'warp',
    'seed',
    'coverage',
    'areaScale',
    'softness',
] as const satisfies readonly (keyof P)[]

/** A draft samples each row at a quarter of the points, but keeps one point per this many mm (never more than Detail). */
const DRAFT_SAMPLE_MM = 0.5
/** With Flat Lines off, a point counts as flat when it moved less than this (mm), and a piece is left out when no point moved more than `MIN_LIFT`. */
const FLAT = 0.05
const MIN_LIFT = 0.5

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => x * x * (3 - 2 * x)

/** The displacement field 0..1 and the area weight 0..1 at (u, v), in units of the frame's short side. */
export function field(p: P): (u: number, v: number) => [number, number] {
    const octaves = Math.max(1, Math.round(p.octaves))
    const s = (Math.abs(p.seed) % 1000) * 1.731
    const octave = (x: number, y: number, i: number) => simplex3(x, y, s + i * 17.1)
    const shape = (x: number, y: number): number => {
        let sum = 0
        let norm = 0
        let amp = 1
        let f = 1
        for (let i = 0; i < octaves; i++) {
            const n = octave(x * f, y * f, i)
            if (p.style === 'ridged') sum += amp * (1 - Math.abs(n)) ** 2
            else if (p.style === 'billow') sum += amp * Math.abs(n)
            else sum += amp * (0.5 + 0.5 * n)
            norm += amp
            amp *= 0.5
            f *= 2.03
        }
        const v = sum / norm
        if (p.style === 'ridged') return clamp01((v - 0.25) / 0.6) ** 1.5
        if (p.style === 'billow') return clamp01(v * 1.8)
        const h = clamp01((v - 0.5) * 1.6 + 0.5)
        if (p.style !== 'stepped') return h
        // soft steps: flat shelves joined by short slopes
        const k = h * 6
        const step = Math.floor(k)
        return (step + smooth(clamp01((k - step - 0.5) * 3 + 0.5))) / 6
    }
    const area = (u: number, v: number): number => {
        if (p.coverage >= 1) return 1
        if (p.coverage <= 0) return 0
        const a = p.areaScale
        const m = 0.5 + 0.7 * (0.7 * octave(u * a + 31, v * a, 50) + 0.3 * octave(u * a * 2.1, v * a * 2.1 + 7, 51))
        return smooth(clamp01((m - (1 - p.coverage)) / p.softness + 0.5))
    }
    return (u, v) => {
        let x = u * p.scale
        let y = v * p.scale
        if (p.warp > 0) {
            // domain warp: the noise is read at a place pushed by two slower noises, so the forms swirl
            const wx = octave(x * 0.5 + 5.2, y * 0.5 + 1.3, 60)
            const wy = octave(x * 0.5 + 9.7, y * 0.5 + 2.8, 61)
            x += p.warp * wx
            y += p.warp * wy
        }
        return [shape(x, y), area(u, v)]
    }
}

export interface Row {
    points: number[]
    /** The y of the row before it is moved. */
    base: number
}

/** The rows, top to bottom; y grows down the page, a positive Amplitude lifts the lines. */
export function displaceRows(p: P, frame: Size): Row[] {
    const left = p.marginX * frame.w
    const top = p.marginY * frame.h
    const width = frame.w - 2 * left
    const n = Math.max(2, Math.round(p.rows))
    const detail = Math.max(2, Math.round(p.detail))
    // amplitudes are in row spacings, so the overlap does not depend on the row count
    const spacing = (frame.h - 2 * top) / (n - 1)
    const samples = coarser(detail, 0.25, Math.min(detail, Math.ceil(width / DRAFT_SAMPLE_MM)))
    const unit = Math.min(frame.w, frame.h)
    const at = field(p)
    const out: Row[] = []
    for (let i = 0; i < n; i++) {
        const base = top + i * spacing
        const points = new Array<number>((samples + 1) * 2)
        for (let k = 0; k <= samples; k++) {
            const x = left + (k / samples) * width
            const [h, w] = at(x / unit, base / unit)
            points[2 * k] = x
            points[2 * k + 1] = base - p.amplitude * spacing * h * w
        }
        out.push({ points, base })
    }
    return out
}

/** The moved parts of a row, each with one unmoved point at both ends. */
function displacedPieces({ points, base }: Row): number[][] {
    const out: number[][] = []
    const n = points.length / 2
    let start = -1
    let most = 0
    for (let k = 0; k <= n; k++) {
        const lift = k < n ? Math.abs(points[2 * k + 1] - base) : 0
        if (lift > FLAT && start < 0) start = Math.max(0, k - 1)
        if (start >= 0) most = Math.max(most, lift)
        if (lift <= FLAT && start >= 0) {
            if (most > MIN_LIFT) out.push(points.slice(2 * start, 2 * Math.min(n, k + 1)))
            start = -1
            most = 0
        }
    }
    return out
}

/** The edges that close a row into the area below it, down past the frame: from the row's last point to its first. */
function edgesBelow(points: readonly number[], frame: Size): number[] {
    let maxY = frame.h
    for (let k = 1; k < points.length; k += 2) maxY = Math.max(maxY, points[k])
    const floor = maxY + 1
    const n = points.length
    return [points[n - 2], points[n - 1], points[n - 2], floor, points[0], floor, points[0], points[1]]
}

export const displaceTool = defineTool<typeof params, Data>({
    id: 'displace',
    name: 'Displace',
    params,
    // Fill removes hidden lines, which can take a moment with many rows, so it runs off the main thread.
    worker: true,
    prepareDeps: GEOMETRY,
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        const rows = displaceRows(p, frame)
        const drawn = rows.map((r) => (p.flat ? [r.points] : displacedPieces(r)))
        // the pen holds the row index until `lineArt` picks the pens and joins the pieces
        const visible = p.fill
            ? packParts(
                  occludeGeometry(
                      rows.map((r, i) => ({ lines: drawn[i], fill: [r.points, edgesBelow(r.points, frame)], pen: i })),
                      frame
                  )
              )
            : null
        return {
            rows: packLines(rows.map((r) => r.points)),
            pieces: packLines(drawn.flat()),
            pieceRow: Uint32Array.from(drawn.flatMap((d, i) => d.map(() => i))),
            visible,
        }
    },

    color(target, p, { frame }, data) {
        const strokeRamp = colorRamp([p.strokeStart, p.strokeEnd], p.colorSpace)
        const strokeWidth = p.strokeWidth * (frame.w / 100)
        const drawStroke = p.strokeAlpha > 0 && strokeWidth > 0
        const one = (c: string) => colorRamp([c], p.colorSpace)(0)
        const fill = one(p.fillColor)
        target.rect(0, 0, frame.w, frame.h, { fill: one(p.background) })
        const rows = unpackLines(data.rows)
        const pieces = unpackLines(data.pieces)
        const last = Math.max(1, rows.length - 1)
        let k = 0
        rows.forEach(({ points }, i) => {
            target.path([[...points, ...edgesBelow(points, frame).slice(2)]], true, {
                fill,
                fillOpacity: 1,
            })
            const mine: number[][] = []
            for (; k < pieces.length && data.pieceRow[k] === i; k++) mine.push(pieces[k].points)
            if (drawStroke && mine.length > 0) {
                target.path(mine, false, {
                    stroke: strokeRamp(i / last),
                    strokeOpacity: p.strokeAlpha,
                    strokeWidth,
                })
            }
        })
    },

    lineArt(p, _ctx, data) {
        const n = data.rows.ends.length
        const pens = isMulti(p) ? spreadPens(p.pens, n) : new Array<number>(n).fill(1)
        // joined per pen, so in single mode as before; pieces under a millimetre would only plot as dots
        if (data.visible)
            return joinByPen(unpackParts(data.visible, pens), 0.25).filter((l) => polylineLength(l.points) >= 1)
        return unpackLines(data.pieces).map((l, i) => ({
            pen: pens[data.pieceRow[i]],
            points: l.points,
        })) satisfies Geometry
    },
})

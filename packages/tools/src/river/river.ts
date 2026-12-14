import type { Geometry } from '@xpen/vector/geometry'
import { isMulti, penListParam } from '../border'
import { colorParams, colorRamp } from '../color/mix'
import { defineTool, type ParamValues } from '../define'
import { simplex3 } from '../noise'
import { spreadPens } from '../pens'

const shape = 'River'
const time = 'Time'
const color = 'Color'

const params = {
    bend: {
        kind: 'number',
        label: 'Bend Size',
        section: shape,
        unit: 'mm',
        min: 3,
        max: 40,
        default: 9,
        step: 0.5,
        hint: 'The size of the loops: small values give many tight bends.',
        visual: 'size',
    },
    valley: {
        kind: 'number',
        label: 'Valley Width',
        section: shape,
        unit: '%',
        min: 10,
        max: 100,
        default: 75,
        step: 1,
        hint: 'How far the river can wander up and down, as a share of the frame height.',
        visual: 'margin',
    },
    erosion: {
        kind: 'number',
        label: 'Erosion',
        section: shape,
        min: 0.05,
        max: 1,
        default: 0.4,
        step: 0.01,
        hint: 'How fast the outer banks wash away: high values make the bends grow and move faster.',
    },
    wander: {
        kind: 'number',
        label: 'Wander',
        section: shape,
        min: 0,
        max: 1,
        default: 0.3,
        step: 0.01,
        hint: 'Random pushes on the banks, so the bends are less even. At 0 the river still bends a little.',
        visual: 'noise',
    },
    seed: { kind: 'seed', label: 'Seed', section: shape, default: 0.3141, hint: 'Picks a different river.' },

    age: {
        kind: 'number',
        label: 'Age',
        section: time,
        min: 0,
        max: 1500,
        default: 400,
        step: 10,
        hint: 'How long the river flows before the first drawn line: an old river has big loops.',
    },
    generations: {
        kind: 'number',
        label: 'Generations',
        section: time,
        min: 1,
        max: 40,
        default: 12,
        step: 1,
        hint: 'How many courses of the river are drawn on top of each other.',
    },
    gap: {
        kind: 'number',
        label: 'Generation Gap',
        section: time,
        min: 1,
        max: 200,
        default: 15,
        step: 1,
        hint: 'How long the river flows between two drawn courses: large gaps spread them apart.',
        visual: 'spacing',
    },
    oxbows: {
        kind: 'toggle',
        label: 'Oxbow Lakes',
        section: time,
        default: true,
        hint: 'Draws the loops the river cuts off while the drawn courses form.',
    },

    background: {
        kind: 'color',
        label: 'Background',
        section: color,
        only: 'color',
        default: '#f3ecd9',
        hint: 'The color of the land behind the river.',
    },
    oldColor: {
        kind: 'color',
        label: 'Oldest Course',
        section: color,
        only: 'color',
        default: '#c9b48a',
        hint: 'The color of the first drawn course.',
    },
    newColor: {
        kind: 'color',
        label: 'Newest Course',
        section: color,
        only: 'color',
        default: '#1f5e8c',
        hint: 'The color of the last drawn course.',
    },
    strokeWidth: {
        kind: 'number',
        label: 'Stroke Width',
        section: color,
        only: 'color',
        unit: 'mm',
        min: 0.1,
        max: 3,
        default: 0.6,
        step: 0.05,
        hint: 'How thick each course is drawn.',
        visual: 'stroke',
    },
    ...colorParams('oklch'),
    pens: penListParam(
        'The pens, spread evenly from the oldest course to the newest. Oxbow lakes take the pen of their course.'
    ),
} as const

type P = ParamValues<typeof params>

/** Flat [x0, y0, x1, y1, ...] polylines in frame mm. */
interface Data {
    /** The courses of the river, oldest first. */
    courses: number[][]
    /** The cut-off loops, with the index of the course they formed before. */
    oxbows: { course: number; points: number[] }[]
}

/** More points per step give smoother loops but a slower run. */
const POINTS_PER_BEND = 12
/** The run stops growing when the river has this many points (a safety limit). */
const MAX_POINTS = 20_000
/** How much each point moves toward the middle of its neighbors per step: kills short wiggles. */
const TENSION = 0.3
/** The length of the upstream curvature filter, in bend sizes: it sets the length of the loops that grow fastest. */
const FILTER = 0.5

/** A small seeded random generator (mulberry32), 0..1. */
function random(seed: number): () => number {
    let a = Math.round(seed * 1e6) >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** Points every `ds` along the polyline; the first and last points stay. */
function resample(xs: number[], ys: number[], ds: number): [number[], number[]] {
    const ox = [xs[0]]
    const oy = [ys[0]]
    let carry = 0
    for (let i = 1; i < xs.length; i++) {
        const dx = xs[i] - xs[i - 1]
        const dy = ys[i] - ys[i - 1]
        const len = Math.hypot(dx, dy)
        let at = ds - carry
        while (at < len) {
            ox.push(xs[i - 1] + (dx * at) / len)
            oy.push(ys[i - 1] + (dy * at) / len)
            at += ds
        }
        carry = len - (at - ds)
    }
    const last = xs.length - 1
    if (carry < ds * 0.3 && ox.length > 1) {
        ox[ox.length - 1] = xs[last]
        oy[oy.length - 1] = ys[last]
    } else {
        ox.push(xs[last])
        oy.push(ys[last])
    }
    return [ox, oy]
}

/**
 * Removes the first loop where the river touches itself (a neck cutoff). Returns the cut-off loop (flat points) or
 * null. `reach`: closer than this the banks merge; `minGap`: the fewest points a loop needs.
 */
function cutoff(xs: number[], ys: number[], reach: number, minGap: number): number[] | null {
    const n = xs.length
    const cells = new Map<number, number[]>()
    const key = (cx: number, cy: number) => (cx + 50_000) * 100_000 + (cy + 50_000)
    for (let i = 0; i < n; i++) {
        const k = key(Math.floor(xs[i] / reach), Math.floor(ys[i] / reach))
        const list = cells.get(k)
        if (list) list.push(i)
        else cells.set(k, [i])
    }
    const reach2 = reach * reach
    for (let i = 0; i < n; i++) {
        const cx = Math.floor(xs[i] / reach)
        const cy = Math.floor(ys[i] / reach)
        let far = -1
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
            for (let gy = cy - 1; gy <= cy + 1; gy++) {
                for (const j of cells.get(key(gx, gy)) ?? []) {
                    if (j - i < minGap || j <= far) continue
                    const dx = xs[j] - xs[i]
                    const dy = ys[j] - ys[i]
                    if (dx * dx + dy * dy < reach2) far = j
                }
            }
        }
        if (far < 0) continue
        const loop: number[] = []
        for (let k = i; k <= far; k++) loop.push(xs[k], ys[k])
        xs.splice(i + 1, far - i - 1)
        ys.splice(i + 1, far - i - 1)
        return loop
    }
    return null
}

/** One upstream-weighted low pass (an exponential moving average from the source down). */
function lowPass(values: Float64Array, a: number) {
    for (let i = 1; i < values.length; i++) values[i] = a * values[i - 1] + (1 - a) * values[i]
}

/**
 * Two rounds of Chaikin corner cutting, for smooth plotted curves. The ends stay. A closed loop (first point equal to
 * the last) stays closed.
 */
function smooth(points: number[]): number[] {
    let pts = points
    for (let round = 0; round < 2; round++) {
        const n = pts.length / 2
        if (n < 3) return pts
        const out = [pts[0], pts[1]]
        for (let i = 0; i < n - 1; i++) {
            const [x0, y0, x1, y1] = [pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3]]
            out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1)
        }
        out.push(pts[pts.length - 2], pts[pts.length - 1])
        pts = out
    }
    return pts
}

/**
 * Runs the river. It starts as a nearly straight line across the frame, from left to right. Each step, every point
 * moves away from the center of its bend (the outer bank washes away), more where the bend upstream is sharp, so the
 * loops grow and drift downstream. Where a loop touches itself, the river cuts through the neck and the loop stays
 * behind as an oxbow lake. A copy of the river is kept every `gap` steps after `age` steps.
 */
export function simulate(p: P, frame: { w: number; h: number }): Data {
    const B = p.bend
    const ds = B / POINTS_PER_BEND
    const rand = random(p.seed)
    const cy = frame.h / 2
    const half = (frame.h * p.valley) / 200
    // The ends sit outside the frame: the fixed ends pinch the river, and the frame clips that part away.
    const x0 = -2 * B
    const x1 = frame.w + 2 * B

    // a straight line with a small random wobble, so bends can start to grow
    let xs: number[] = []
    let ys: number[] = []
    const waves = Array.from({ length: 4 }, () => ({
        k: (0.5 + rand() * 1.5) / B,
        phase: rand() * Math.PI * 2,
        amp: (rand() - 0.5) * B * 0.4,
    }))
    for (let x = x0; x < x1; x += ds) {
        const fade = Math.sin((Math.PI * (x - x0)) / (x1 - x0))
        xs.push(x)
        ys.push(cy + fade * waves.reduce((s, w) => s + w.amp * Math.sin(w.k * x + w.phase), 0))
    }
    xs.push(x1)
    ys.push(cy)

    const reach = B * 0.45
    const minGap = Math.ceil((4 * reach) / ds)
    const a = Math.exp(-ds / (B * FILTER))
    const noiseZ = p.seed * 997
    const steps = p.age + (p.generations - 1) * p.gap

    const courses: number[][] = []
    const oxbows: Data['oxbows'] = []
    for (let step = 0; step <= steps; step++) {
        if (step >= p.age && (step - p.age) % p.gap === 0) courses.push(smooth(xs.flatMap((x, i) => [x, ys[i]])))
        if (step === steps || xs.length > MAX_POINTS) break

        const n = xs.length
        // signed curvature: positive where the river turns left
        const k = new Float64Array(n)
        for (let i = 1; i < n - 1; i++) {
            const ax = xs[i] - xs[i - 1]
            const ay = ys[i] - ys[i - 1]
            const bx = xs[i + 1] - xs[i]
            const by = ys[i + 1] - ys[i]
            // the wander noise bends the river a little here and there, without moving it as a whole
            const noise = ((0.2 + p.wander) * simplex3((i * ds) / (B * 2), step * 0.02, noiseZ)) / (B * 2)
            k[i] = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / ds + noise
        }
        // the bank follows the bend upstream: two low passes, which also remove short wiggles
        lowPass(k, a)
        lowPass(k, a)

        const nx = new Float64Array(n)
        const ny = new Float64Array(n)
        for (let i = 1; i < n - 1; i++) {
            let push = p.erosion * ds * Math.max(-1, Math.min(1, k[i] * B * 2))
            const tx = xs[i + 1] - xs[i - 1]
            const ty = ys[i + 1] - ys[i - 1]
            const len = Math.hypot(tx, ty) || 1
            // near the valley side the bank is hard rock: it erodes less, and not at all past the side
            const side = (ys[i] - cy) / half
            if (side * -tx * push > 0) push *= Math.max(0, 1 - side ** 4)
            // the left normal is (-ty, tx); a left turn moves the point to the right (outward)
            const mx = (xs[i - 1] + xs[i + 1]) / 2 - xs[i]
            const my = (ys[i - 1] + ys[i + 1]) / 2 - ys[i]
            nx[i] = xs[i] + (ty / len) * push + TENSION * mx
            ny[i] = ys[i] - (tx / len) * push + TENSION * my
        }
        for (let i = 1; i < n - 1; i++) {
            xs[i] = Math.max(x0, Math.min(x1, nx[i]))
            ys[i] = ny[i]
        }

        ;[xs, ys] = resample(xs, ys, ds)
        for (let cuts = 0; cuts < 8; cuts++) {
            const loop = cutoff(xs, ys, reach, minGap)
            if (!loop) break
            if (step >= p.age) oxbows.push({ course: courses.length, points: smooth(loop) })
        }
    }
    return { courses, oxbows }
}

export const riverTool = defineTool<typeof params, Data>({
    id: 'river',
    name: 'River',
    params,
    // hundreds of steps over a few thousand points: off the main thread
    worker: true,
    prepareDeps: ['bend', 'valley', 'erosion', 'wander', 'seed', 'age', 'generations', 'gap'],
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        return simulate(p, frame)
    },

    color(target, p, { frame }, data) {
        target.rect(0, 0, frame.w, frame.h, { fill: p.background })
        const ramp = colorRamp([p.oldColor, p.newColor], p.colorSpace)
        const n = data.courses.length
        const tOf = (course: number) => (n > 1 ? Math.min(course, n - 1) / (n - 1) : 1)
        if (p.oxbows) {
            for (const o of data.oxbows) {
                target.path([o.points], false, { stroke: ramp(tOf(o.course)), strokeWidth: p.strokeWidth * 0.7 })
            }
        }
        data.courses.forEach((points, i) => {
            target.path([points], false, { stroke: ramp(tOf(i)), strokeWidth: p.strokeWidth })
        })
    },

    lineArt(p, _ctx, data) {
        const n = data.courses.length
        const pens = isMulti(p) ? spreadPens(p.pens, n) : new Array<number>(n).fill(1)
        const out: Geometry = data.courses.map((points, i) => ({ pen: pens[i], points }))
        if (p.oxbows) {
            for (const o of data.oxbows) out.push({ pen: pens[Math.min(o.course, n - 1)], points: o.points })
        }
        return out
    },
})

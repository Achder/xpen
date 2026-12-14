import { isMulti, penListParam } from '../border'
import { defineTool, type ParamValues } from '../define'
import { occludeGeometry, packParts, unpackParts, type PackedParts } from '../occlude'
import { spreadPens } from '../pens'

const river = 'River'
const time = 'Time'
const color = 'Color'

const params = {
    width: {
        kind: 'number',
        label: 'Channel Width',
        section: river,
        unit: 'mm',
        min: 1,
        max: 12,
        default: 5,
        step: 0.1,
        hint: 'How wide the river is. The bends are about ten widths long, so a narrow river has many small bends.',
        visual: 'size',
    },
    rivers: {
        kind: 'number',
        label: 'Rivers',
        section: river,
        min: 1,
        max: 6,
        default: 2,
        step: 1,
        hint: 'How many rivers flow side by side across the frame.',
    },
    wander: {
        kind: 'number',
        label: 'Wander',
        section: river,
        min: 0,
        max: 1,
        default: 0.5,
        step: 0.01,
        hint: 'How uneven the bends are: at 0 they are nearly alike, at 1 they differ in size and shape.',
        visual: 'noise',
    },
    seed: { kind: 'seed', label: 'Seed', section: river, default: 0.3141, hint: 'Picks a different river.' },

    generations: {
        kind: 'number',
        label: 'Generations',
        section: time,
        min: 5,
        max: 300,
        default: 60,
        step: 1,
        hint: 'How many past courses of the river are drawn. More courses: the bends have grown further.',
    },
    gap: {
        kind: 'number',
        label: 'Generation Gap',
        section: time,
        min: 1,
        max: 60,
        default: 25,
        step: 1,
        hint: 'How long the river flows between two drawn courses: large gaps put the lines further apart.',
        visual: 'spacing',
    },

    background: {
        kind: 'color',
        label: 'Background',
        section: color,
        only: 'color',
        default: '#f7eab8',
        hint: 'The color of the river bed between the lines.',
    },
    lineColor: {
        kind: 'color',
        label: 'Line Color',
        section: color,
        only: 'color',
        default: '#222222',
        hint: 'The color of the lines.',
    },
    strokeWidth: {
        kind: 'number',
        label: 'Stroke Width',
        section: color,
        only: 'color',
        unit: 'mm',
        min: 0.05,
        max: 1,
        default: 0.15,
        step: 0.01,
        hint: 'How thick the lines are drawn.',
        visual: 'stroke',
    },
    pens: penListParam('The pens, spread evenly from the oldest course to the newest.'),
} as const

type P = ParamValues<typeof params>

interface Data {
    /** The visible lines; the part index is the course (0 is the oldest, `count - 1` the newest). */
    lines: PackedParts
    count: number
}

/** Centerline points per channel width. */
const POINTS_PER_WIDTH = 2
/** Howard and Knutson (1984): weights of the local and of the upstream curvature on the bank migration. */
const OMEGA = -1
const GAMMA = 2.5
/** How fast the weight of upstream curvature falls off, in channel widths (about the depth over twice the friction). */
const DECAY_WIDTHS = 0.7
/** Bank migration per step, in channel widths per unit of normalized curvature. */
const RATE = 0.03
/** Centerlines closer than this many channel widths cut through: the loop between them is left behind. */
const CUTOFF_WIDTHS = 1.1
/** The run stops growing when a river has this many points (a safety limit). */
const MAX_POINTS = 30_000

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

/** Cuts through every neck where the centerline comes closer to itself than `reach` (the loop is dropped). */
function cutoffs(xs: number[], ys: number[], reach: number, minGap: number) {
    for (let cuts = 0; cuts < 16; cuts++) {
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
        let found = false
        for (let i = 0; i < n && !found; i++) {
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
            xs.splice(i + 1, far - i - 1)
            ys.splice(i + 1, far - i - 1)
            found = true
        }
        if (!found) return
    }
}

/** Two rounds of Chaikin corner cutting, for smooth drawn banks; the ends stay. */
function smooth(xs: number[], ys: number[]): [number[], number[]] {
    let [px, py] = [xs, ys]
    for (let round = 0; round < 2; round++) {
        const ox = [px[0]]
        const oy = [py[0]]
        for (let i = 0; i < px.length - 1; i++) {
            ox.push(0.75 * px[i] + 0.25 * px[i + 1], 0.25 * px[i] + 0.75 * px[i + 1])
            oy.push(0.75 * py[i] + 0.25 * py[i + 1], 0.25 * py[i] + 0.75 * py[i + 1])
        }
        ox.push(px[px.length - 1])
        oy.push(py[py.length - 1])
        ;[px, py] = [ox, oy]
    }
    return [px, py]
}

/** Unit left normals of the centerline (from the neighbors). */
function normals(xs: number[], ys: number[]): [Float64Array, Float64Array] {
    const n = xs.length
    const nx = new Float64Array(n)
    const ny = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1)
        const b = Math.min(n - 1, i + 1)
        const tx = xs[b] - xs[a]
        const ty = ys[b] - ys[a]
        const len = Math.hypot(tx, ty) || 1
        nx[i] = -ty / len
        ny[i] = tx / len
    }
    return [nx, ny]
}

/** The centerline moved `d` to its left (a negative `d` moves it right), as flat points. */
function offset(xs: number[], ys: number[], nx: Float64Array, ny: Float64Array, d: number): number[] {
    const out: number[] = []
    for (let i = 0; i < xs.length; i++) out.push(xs[i] + nx[i] * d, ys[i] + ny[i] * d)
    return out
}

/** The channel as a closed band: the left bank downstream, then the right bank back upstream. */
function band(xs: number[], ys: number[], w: number): number[] {
    const [nx, ny] = normals(xs, ys)
    const out = offset(xs, ys, nx, ny, w / 2)
    const right = offset(xs, ys, nx, ny, -w / 2)
    for (let i = right.length - 2; i >= 0; i -= 2) out.push(right[i], right[i + 1])
    out.push(out[0], out[1])
    return out
}

/**
 * Runs one river along the strip `y ± half` and returns its centerline at each drawn course, oldest first. The river starts as a nearly
 * straight line from left to right; its upstream end stays put. Each step, every bank point moves outward by the
 * Howard and Knutson rule: the curvature here pulls it in, the curvature upstream (weighted less with distance)
 * pushes it out. So the bends grow, lean downstream and drift downstream. Where a bend closes on itself the river
 * cuts through the neck and leaves the loop behind.
 */
export function simulate(
    p: P,
    frame: { w: number; h: number },
    y: number,
    half: number,
    seed: number
): [number[], number[]][] {
    const W = p.width
    const ds = W / POINTS_PER_WIDTH
    const rand = random(seed)
    // The upstream end sits well outside the frame: near it the bends have no upstream bends to grow from.
    const x0 = -frame.w * 0.6 - 10 * W
    const x1 = frame.w + 10 * W

    const xs: number[] = []
    const ys: number[] = []
    // a few gentle waves of random length and a little roughness, so the bends start at different places
    const waves = Array.from({ length: 3 }, () => ({
        k: (Math.PI * 2) / (W * (8 + rand() * 12)),
        phase: rand() * Math.PI * 2,
        amp: W * 0.1 * (0.2 + p.wander) * rand(),
    }))
    for (let x = x0; x <= x1; x += ds) {
        const smooth = waves.reduce((s, w) => s + w.amp * Math.sin(w.k * x + w.phase), 0)
        xs.push(x)
        ys.push(y + smooth)
    }
    let cx = xs
    let cy = ys

    const decay = Math.exp(-ds / (W * DECAY_WIDTHS))
    const reach = W * CUTOFF_WIDTHS
    const minGap = Math.ceil((3 * reach) / ds)
    // grow the bends before the drawn courses start: less when the drawn courses already span a long time
    const warmup = 0
    const steps = warmup + (p.generations - 1) * p.gap

    const out: [number[], number[]][] = []
    for (let step = 0; step <= steps; step++) {
        if (step >= warmup && (step - warmup) % p.gap === 0) out.push(smooth(cx, cy))
        if (step === steps || cx.length > MAX_POINTS) break

        const n = cx.length
        // normalized signed curvature W·k (positive where the river turns left), from central differences
        const r0 = new Float64Array(n)
        for (let i = 1; i < n - 1; i++) {
            const dx = (cx[i + 1] - cx[i - 1]) / 2
            const dy = (cy[i + 1] - cy[i - 1]) / 2
            const ddx = cx[i + 1] - 2 * cx[i] + cx[i - 1]
            const ddy = cy[i + 1] - 2 * cy[i] + cy[i - 1]
            r0[i] = (W * (dx * ddy - dy * ddx)) / Math.pow(dx * dx + dy * dy, 1.5)
        }
        // r1 = Ω·r0 + Γ·(upstream average of r0, the weights falling off with distance)
        const [nx, ny] = normals(cx, cy)
        let sum = 0
        let weight = 0
        for (let i = 1; i < n; i++) {
            sum = decay * (sum + r0[i - 1])
            weight = decay * (weight + 1)
            const r1 = OMEGA * r0[i] + (GAMMA * sum) / weight
            // a left turn (r0 > 0) moves the bank to the right, outward; capped for stability
            let move = Math.max(-0.2, Math.min(0.2, RATE * r1)) * W
            // near the edge of its strip the bank is hard: it erodes outward less, and not at all past the edge
            const side = (cy[i] - y) / half
            if (side * -ny[i] * move > 0) move *= Math.max(0, 1 - side ** 4)
            cx[i] -= nx[i] * move
            cy[i] -= ny[i] * move
        }
        ;[cx, cy] = resample(cx, cy, ds)
        cutoffs(cx, cy, reach, minGap)
    }
    return out
}

function prepareRiver(p: P, frame: { w: number; h: number }): Data {
    const runs = Array.from({ length: p.rivers }, (_, r) =>
        simulate(p, frame, (frame.h * (r + 0.5)) / p.rivers, frame.h / p.rivers / 2, p.seed + r * 0.1234567)
    )
    const count = p.generations
    // back to front, course by course: a newer course of any river hides the older courses of every river
    const shapes = []
    for (let c = 0; c < count; c++) {
        for (const run of runs) {
            const [xs, ys] = run[Math.min(c, run.length - 1)]
            shapes.push({ lines: [band(xs, ys, p.width)], pen: c })
        }
    }
    // Every visible line ends on a newer line: nothing is removed after this, so no line ends in empty space.
    return { lines: packParts(occludeGeometry(shapes, frame)), count }
}

export const riverTool = defineTool<typeof params, Data>({
    id: 'river',
    name: 'River',
    params,
    // hundreds of migration steps, then hidden-line removal: off the main thread
    worker: true,
    prepareDeps: ['width', 'rivers', 'wander', 'seed', 'generations', 'gap'],
    prepareUsesFrame: true,

    prepare(p, { frame }) {
        return prepareRiver(p, frame)
    },

    color(target, p, { frame }, data) {
        target.rect(0, 0, frame.w, frame.h, { fill: p.background })
        const lines = unpackParts(data.lines, new Array<number>(data.count).fill(1))
        const style = { stroke: p.lineColor, strokeWidth: p.strokeWidth }
        for (const l of lines) target.path([l.points], false, style)
    },

    lineArt(p, _ctx, data) {
        const pens = isMulti(p) ? spreadPens(p.pens, data.count) : new Array<number>(data.count).fill(1)
        return unpackParts(data.lines, pens)
    },
})

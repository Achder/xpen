import { describe, expect, it, vi } from 'vitest'
import { cross, dot, length3, normalize, sub, type Vec3 } from '../mesh3d'
import { defaultParams } from '../params'
import { random } from '../random'
import { blobsData, blobsTool } from './blobs'
import { geodesicGrid } from './geodesic'
import { wobbler, type PackOptions } from './pack'
import { chartOf, coveredBy, fineSurface, outlineOf, paintOrder, surfaceOf } from './skin'
import { fillPage, pileBlobs, SKIN, type Body } from './soft'

// the simulations of full pages are slow on a busy computer
vi.setConfig({ testTimeout: 30_000 })

type Params = Parameters<typeof blobsTool.lineArt>[0]

const frame = { w: 100, h: 140 }
const params = (over: Partial<Params> = {}) => ({ ...defaultParams(blobsTool.params), ...over }) as Params
const art = (p: Params) => blobsTool.lineArt(p, { frame }, blobsData(p, frame))
const options: PackOptions = {
    count: 12,
    size: 36,
    variety: 0.7,
    depth: 2,
    pressure: 0.6,
    softness: 0.5,
    gravity: false,
    gap: 2,
}
const pile = (over: Partial<PackOptions> = {}) => pileBlobs({ ...options, ...over }, frame, random(0.37))
const fill = (over: Partial<PackOptions> = {}) => fillPage({ ...options, ...over }, frame, 0.37)
const skin = chartOf(SKIN.vertices)

describe('geodesicGrid', () => {
    it.each([
        ['triangles', 1, 12, 30],
        ['triangles', 5, 252, 750],
        ['hexagons', 1, 20, 30],
        ['hexagons', 5, 500, 750],
    ] as const)('%s at frequency %i: %i points, and the trails draw each of the %i edges once', (pattern, f, v, e) => {
        const { vertices, trails } = geodesicGrid(f, pattern)
        expect(vertices).toHaveLength(v)
        for (const p of vertices) expect(length3(p)).toBeCloseTo(1, 12)
        const edges = trails.flatMap((t) => t.slice(1).map((b, i) => [t[i], b].sort((x, y) => x - y).join()))
        expect(edges).toHaveLength(e)
        expect(new Set(edges).size).toBe(e)
        const ends = vertices.map(() => 0)
        for (const k of edges) for (const i of k.split(',')) ends[Number(i)]++
        if (pattern === 'hexagons') expect(ends.every((n) => n === 3)).toBe(true)
        else expect(ends.filter((n) => n === 5)).toHaveLength(12)
    })
})

const pointsOf = (body: Body): Vec3[] => {
    const surface = surfaceOf(body, skin)
    return SKIN.vertices.map((_, k) => [surface[k * 4], surface[k * 4 + 1], surface[k * 4 + 2]])
}

/** How deep the skin points of `a` are inside the skin of `b`, at most (mm; below 0: the space between them). */
function overlap(a: Body, b: Body): number {
    // no skin point is further out than its shift allows, so these can not touch
    const reach = (body: Body) => body.radius * (1 + Math.sqrt(3) * strain(body))
    if (length3(sub(a.center, b.center)) > reach(a) + reach(b)) return -Infinity
    const points = pointsOf(b)
    const normals = points.map((): Vec3 => [0, 0, 0])
    for (const t of SKIN.triangles) {
        const [p, q, r] = t.map((v) => points[v])
        const n = cross(sub(q, p), sub(r, p))
        for (const v of t) for (let axis = 0; axis < 3; axis++) normals[v][axis] += n[axis]
    }
    let deepest = -Infinity
    for (const p of pointsOf(a)) {
        let least = Infinity
        let at = 0
        points.forEach((q, k) => {
            const d = length3(sub(p, q))
            if (d < least) [least, at] = [d, k]
        })
        deepest = Math.max(deepest, -dot(sub(p, points[at]), normalize(normals[at])))
    }
    return deepest
}

/** The volume of a skin, relative to its sphere at rest. */
function volume(body: Body): number {
    const of = (b: Body) => {
        const points = pointsOf(b).map((p) => sub(p, b.center))
        return SKIN.triangles.reduce((sum, [i, j, k]) => sum + dot(points[i], cross(points[j], points[k])) / 6, 0)
    }
    return of(body) / of({ ...body, shift: new Float64Array(body.shift.length) })
}

const strain = (b: Body) => b.shift.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / b.radius
const level = (over: Partial<PackOptions>) => {
    const { bodies } = pile(over)
    return bodies.reduce((s, b) => s + b.center[1], 0) / bodies.length
}

describe('pileBlobs', () => {
    it.each([
        { pressure: 0.2 },
        { gravity: true, softness: 1 },
        // a full page: the blobs may be pressed a little into each other
        { count: 200, pressure: 1, softness: 0, most: 2.5 },
        { count: 200, pressure: 1, softness: 1, most: 2.5 },
        { count: 200, gravity: true, most: 2.5 },
        { count: 200, gravity: true, pressure: 1, softness: 1, most: 2.5 },
        { gravity: true, softness: 0, variety: 1 },
    ])(
        'skins do not grow into each other, stay on the page and keep their volume: %o',
        ({ most = 1, ...over }: Partial<PackOptions> & { most?: number }) => {
            const { bodies } = fill(over)
            bodies.forEach((a, i) => bodies.forEach((b, j) => i !== j && expect(overlap(a, b)).toBeLessThan(most)))
            for (const body of bodies) {
                const points = surfaceOf(body, skin)
                for (let k = 0; k < points.length; k += 4) {
                    expect(Math.min(points[k], frame.w - points[k])).toBeGreaterThan(-0.5)
                    expect(Math.min(points[k + 1], frame.h - points[k + 1])).toBeGreaterThan(-0.5)
                }
                expect(Math.abs(volume(body) - 1)).toBeLessThan(0.05)
            }
        }
    )

    it('a blob that touches nothing is a sphere', () => {
        const { bodies } = pile({ count: 1, size: 60, pressure: 0 })
        expect(strain(bodies[0])).toBeLessThan(1e-6)
        const free = pile({ pressure: 0, gap: 0 }).bodies.filter((b) => strain(b) < 1e-4)
        expect(free.length).toBeGreaterThan(5)
    })

    it('without gravity a free blob stays where it is', () => {
        const { bodies } = pile({ count: 1, size: 60, pressure: 0 })
        const [x, y] = bodies[0].center
        expect(Math.abs(x - frame.w / 2)).toBeLessThan(5)
        expect(Math.abs(y - frame.h / 2)).toBeLessThan(5)
    })

    it('with gravity a blob lies on the bottom edge and is wider than high, more so when it is soft', () => {
        const shape = (softness: number) => {
            const { bodies } = pile({ count: 1, size: 60, pressure: 0, gravity: true, softness })
            const points = surfaceOf(bodies[0], skin)
            const span = (axis: number) => {
                const v = points.filter((_, k) => k % 4 === axis)
                return [Math.min(...v), Math.max(...v)]
            }
            const [[x0, x1], [y0, y1]] = [span(0), span(1)]
            expect(Math.abs(y1 - (frame.h - 1))).toBeLessThan(0.5)
            return (x1 - x0) / (y1 - y0)
        }
        expect(shape(0)).toBeGreaterThan(1.001)
        expect(shape(1)).toBeGreaterThan(shape(0) + 0.05)
    })

    it('more blobs keep their size and pile up higher', () => {
        const [few, more] = [4, 10].map((count) => fill({ count, gravity: true, variety: 0 }))
        expect([few.bodies.length, more.bodies.length]).toEqual([4, 10])
        for (const b of [...few.bodies, ...more.bodies]) expect(b.radius).toBeCloseTo(18 * Math.cbrt(1.6), 6)
        expect(more.empty).toBeLessThan(few.empty - 15)
    })

    // a regression: the page counted as full with a third of it empty
    it.each([
        { depth: 1, softness: 0.95, pressure: 0.76, variety: 0.35, gap: 0 },
        { depth: 1, softness: 0, pressure: 0 },
        { depth: 2, softness: 0.5 },
        { depth: 2, softness: 1, pressure: 0 },
    ])('with gravity, enough blobs fill the page to the top: %o', { timeout: 30_000 }, (over) => {
        const { bodies, empty, unit } = fill({ ...over, gravity: true, count: 250 })
        expect(bodies.length).toBeLessThan(250)
        expect(empty).toBeLessThan(0.7 * unit)
    })

    // the last try of a full page goes on as the final simulation; with the exact count it starts from the beginning
    it('a pile that goes on from its quick simulation is the same as one simulated in one go', () => {
        const full = fill({ gravity: true, count: 250 })
        const exact = fill({ gravity: true, count: full.bodies.length })
        expect(full.bodies.length).toBeLessThan(250)
        expect(exact).toEqual(full)
    })

    it('a pile sinks lower when the blobs are soft', () => {
        const firm = level({ pressure: 0.2, gravity: true, softness: 0 })
        expect(firm).toBeGreaterThan(level({ pressure: 0.2 }) + 10)
        expect(level({ pressure: 0.2, gravity: true, softness: 1 })).toBeGreaterThan(firm + 2)
    })
})

describe('the drawn surface', () => {
    it('the outline holds every point of the surface', () => {
        for (const body of pile({ gravity: true }).bodies) {
            const surface = fineSurface(body)
            const outline = outlineOf(body, surface, 360)
            for (let i = 0; i < surface.length; i += 4) {
                const [x, y] = [surface[i] - body.center[0], surface[i + 1] - body.center[1]]
                const k = Math.round(((Math.atan2(y, x) / Math.PI) * 180 + 360) % 360)
                const edge = Math.hypot(outline[2 * k] - body.center[0], outline[2 * k + 1] - body.center[1])
                expect(Math.hypot(x, y)).toBeLessThan(edge * 1.03)
            }
        }
    })

    it('paints the bodies from far to near', () => {
        const ball = (center: Vec3, radius: number): Body => ({
            center,
            radius,
            turn: Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1),
            shift: new Float64Array(SKIN.vertices.length * 3),
        })
        const bodies = [ball([0, 0, 0], 30), ball([25, 0, 25], 5), ball([25, 0, -25], 5)]
        expect(paintOrder(bodies, bodies.map(fineSurface), 10)).toEqual([2, 0, 1])
    })
})

it('wobble never folds the page and keeps its edges in place', () => {
    for (const seed of [0.1, 0.37, 0.8]) {
        const wobble = wobbler(1, 30, frame, seed)
        const at = (x: number, y: number) => wobble([x, y])
        for (let x = 0; x <= 100; x += 2) {
            expect(at(x, 0)[1]).toBe(0)
            expect(at(x, 140)[1]).toBe(140)
            for (let y = 0; y <= 140; y += 2) {
                const [a, b, c] = [at(x, y), at(x + 0.01, y), at(x, y + 0.01)]
                expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeGreaterThan(0)
            }
        }
    }
})

describe('blobsTool', () => {
    it('same params give the same line art; another seed gives another packing', () => {
        expect(art(params())).toEqual(art(params()))
        expect(art(params({ seed: 0.81 }))).not.toEqual(art(params()))
    })

    it.each([
        { count: 1 },
        { count: 80, depth: 1, variety: 1 },
        { count: 80, depth: 4, gap: 10, pressure: 1, softness: 1, gravity: true, wobble: 1 },
        { density: 1, pressure: 0, softness: 0, outline: false },
        { pattern: 'hexagons', density: 1 },
    ])('extreme params give finite lines on the page: %o', { timeout: 30_000 }, (over) => {
        const lines = art(params(over))
        expect(lines.length).toBeGreaterThan(0)
        const onPage = (v: number, k: number) => v > -1 && v < (k % 2 === 0 ? frame.w : frame.h) + 1
        expect(lines.every(({ points }) => points.every(onPage))).toBe(true)
    })

    it('says how many blobs fit when the page is full', () => {
        const messages = (count: number) => blobsTool.messages!(params({ count }), blobsData(params({ count }), frame))
        expect(messages(3)).toEqual([])
        expect(messages(200)).toEqual([expect.stringMatching(/^The page is full: \d+ of 200 blobs fit\.$/)])
    })

    it('multi pen mode spreads the pens over the blobs', () => {
        const pens = new Set(art(params({ penMode: 'multi', pens: [2, 5] } as Partial<Params>)).map((l) => l.pen))
        expect([...pens].sort()).toEqual([2, 5])
    })
})

describe('coveredBy', () => {
    /** The points of the skin that face the viewer but lie behind the front of the same blob. */
    const folded = (body: Body) => {
        const surface = fineSurface(body)
        const covered = coveredBy(body, surface)
        let count = 0
        for (let k = 0; k < surface.length; k += 4)
            if (surface[k + 3] > 0 && covered(surface[k], surface[k + 1], surface[k + 2])) count++
        return count
    }

    it('covers the back of a free blob and nothing of its front', () => {
        const [body] = pile({ count: 1 }).bodies
        const [x, y, z] = body.center
        expect(folded(body)).toBe(0)
        expect(coveredBy(body, fineSurface(body))(x, y, z - body.radius)).toBe(true)
    })

    it('finds the parts of a pressed blob that bend back under its front', () => {
        const { bodies } = fill({ count: 30, depth: 1, gap: 0, pressure: 0.76, softness: 0.95, gravity: true })
        expect(bodies.some((b) => folded(b) > 0)).toBe(true)
    })
})

describe('offset copy', () => {
    it('keeps the blobs and draws other lines on them', () => {
        const p = params({ count: 8 })
        const original = blobsData(p, frame)
        const copy = blobsData({ ...p, ...blobsTool.offsetCopy!(p, 0.25, random(0.3)) }, frame)
        expect(copy.outlines).toEqual(original.outlines)
        expect(copy.lines).not.toEqual(original.lines)
    })
})

import { expect, test } from 'vitest'
import { createGlMesh, GlMeshError, VERTEX_FLOATS, GRADIENT_WIDTH, type GlMesh } from '../src/gl-mesh'
import type { LinearGradient } from '../src/types'

// One vertex: x, y, t, color (4 bytes), edge left, edge right, gradient row (0 = solid).
const X = 0
const Y = 1
const T = 2
const COLOR = 3
const LEFT = 4
const RIGHT = 5
const ROW = 6

function mesh(pxPerMm = 1): GlMesh {
    const m = createGlMesh()
    m.begin(pxPerMm)
    return m
}

const vertexCount = (m: GlMesh) => m.vertices().length / VERTEX_FLOATS
const at = (m: GlMesh, v: number, slot: number) => m.vertices()[v * VERTEX_FLOATS + slot]
const colorOf = (m: GlMesh, v: number) => {
    const bytes = new Uint8Array(m.vertices().buffer, m.vertices().byteOffset, m.vertices().byteLength)
    const o = (v * VERTEX_FLOATS + COLOR) * 4
    return Array.from(bytes.subarray(o, o + 4))
}

/** The summed area of the triangles in the index range `first`..`first + count`. */
function triangleArea(m: GlMesh, first: number, count: number): number {
    const idx = m.indices()
    let area = 0
    for (let i = first; i < first + count; i += 3) {
        const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]]
        const abx = at(m, b, X) - at(m, a, X)
        const aby = at(m, b, Y) - at(m, a, Y)
        const acx = at(m, c, X) - at(m, a, X)
        const acy = at(m, c, Y) - at(m, a, Y)
        area += Math.abs(abx * acy - aby * acx) / 2
    }
    return area
}

/** True when a triangle of the mesh covers the point. */
function covers(m: GlMesh, x: number, y: number): boolean {
    const idx = m.indices()
    const side = (a: number, b: number) =>
        (at(m, b, X) - at(m, a, X)) * (y - at(m, a, Y)) - (at(m, b, Y) - at(m, a, Y)) * (x - at(m, a, X))
    for (let i = 0; i < idx.length; i += 3) {
        const s = [side(idx[i], idx[i + 1]), side(idx[i + 1], idx[i + 2]), side(idx[i + 2], idx[i])]
        if (s.every((v) => v > 0) || s.every((v) => v < 0)) return true
    }
    return false
}

/** A band of quads along a half circle, as fabric draws a run of quads: the outer row out, the inner row back. */
function band(quads: number): number[] {
    const ring: number[] = []
    const at = (i: number, r: number) => {
        const a = (i / quads) * Math.PI
        ring.push(50 + r * Math.cos(a), 50 + r * Math.sin(a))
    }
    for (let i = 0; i <= quads; i++) at(i, 40)
    for (let i = quads; i >= 0; i--) at(i, 30)
    return ring
}
const bandArea = (Math.PI / 2) * (40 * 40 - 30 * 30)

test('a convex ring becomes triangles over its distinct points', () => {
    const m = mesh()
    // The closing point repeats the first; it is not a vertex of its own.
    m.path([[0, 0, 10, 0, 10, 10, 0, 10, 0, 0]], true, { fill: '#336699' })
    expect(vertexCount(m)).toBe(4)
    expect(m.indices().length).toBe(6)
    expect(triangleArea(m, 0, 6)).toBeCloseTo(100)
})

test('a concave ring and a clockwise ring are triangulated with the area of the polygon', () => {
    // An L shape (area 75), counterclockwise in y-down, with a repeated and a collinear point.
    const l = [0, 0, 10, 0, 10, 5, 10, 5, 5, 5, 5, 10, 0, 10, 0, 5]
    const square = [0, 0, 0, 10, 10, 10, 10, 0]
    for (const [ring, area] of [
        [l, 75],
        [[...l].reverse(), 75],
        [square, 100],
    ] as const) {
        for (const fillOpacity of [1, 0.5]) {
            const m = mesh()
            m.path([ring], true, { fill: '#000000', fillOpacity })
            expect(triangleArea(m, 0, m.indices().length)).toBeCloseTo(area)
        }
    }
})

test('a long opaque band of quads is triangulated without a point limit', () => {
    // 1,000 quads: 2,002 points, more than earcut is allowed, and not convex.
    const m = mesh()
    m.path([band(1000)], true, { fill: '#000000' })
    expect(m.indices().length).toBe(2000 * 3)
    expect(triangleArea(m, 0, m.indices().length)).toBeCloseTo(bandArea, 0)
    // Translucent, the same band would need earcut (no overlaps), which has the point limit.
    expect(() => mesh().path([band(1000)], true, { fill: '#000000', fillOpacity: 0.5 })).toThrow(GlMeshError)
    // A short band goes through earcut and keeps its area.
    const short = mesh()
    short.path([band(20)], true, { fill: '#000000', fillOpacity: 0.5 })
    const chords = 10 * Math.sin(Math.PI / 20) * (40 * 40 - 30 * 30) // the polygon's area, a little below the band's
    expect(triangleArea(short, 0, short.indices().length)).toBeCloseTo(chords)
})

test('several rings, a large ring that is not convex and an ellipse throw the dedicated error', () => {
    const rings = [
        [0, 0, 8, 0, 8, 8, 0, 8],
        [2, 2, 2, 6, 6, 6, 6, 2],
    ]
    expect(() => mesh().path(rings, true, { fill: '#ff0000' })).toThrow(GlMeshError)
    // Several polylines are fine for a stroke.
    expect(() => mesh().path(rings, false, { stroke: '#ff0000' })).not.toThrow()

    const wave: number[] = []
    for (let i = 0; i <= 2000; i++) wave.push(i / 4, 5 + Math.sin(i / 12))
    expect(() => mesh().path([[...wave, 500, 20, 0, 20]], true, { fill: '#000000' })).toThrow(GlMeshError)

    expect(() => mesh().ellipse(5, 5, 2, 1, 0, { fill: '#000000' })).toThrow(GlMeshError)
})

test('a gradient stroke throws the dedicated error', () => {
    const gradient: LinearGradient = { x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: '#000000' }] }
    expect(() => mesh().path([[0, 0, 1, 1]], false, { stroke: gradient })).toThrow(GlMeshError)
})

test('the seam hairline is skipped; a stroke with another color, opacity or a larger width is not', () => {
    const ring = [0, 0, 10, 0, 10, 10, 0, 10]
    const count = (style: Parameters<GlMesh['path']>[2]) => {
        const m = mesh()
        m.path([ring], true, style)
        return m.indices().length
    }
    const fill = { fill: '#336699', fillOpacity: 1 }
    expect(count({ ...fill, stroke: '#336699', strokeWidth: 0.12, strokeOpacity: 1 })).toBe(6)
    expect(count({ ...fill, stroke: '#336698', strokeWidth: 0.12 })).toBeGreaterThan(6)
    expect(count({ ...fill, stroke: '#336699', strokeWidth: 0.5 })).toBeGreaterThan(6)
    expect(count({ ...fill, stroke: '#336699', strokeWidth: 0.12, strokeOpacity: 0.5 })).toBeGreaterThan(6)
    // Canvas 2D draws nothing for these.
    expect(count({ stroke: '#336699', strokeWidth: 0 })).toBe(0)
    expect(count({ stroke: '#336699', strokeOpacity: 0 })).toBe(0)
    expect(count({ fill: '#336699', fillOpacity: 0 })).toBe(0)
})

test('a stroke strip has its width at a straight piece', () => {
    const pxPerMm = 10
    const m = mesh(pxPerMm)
    m.path([[0, 0, 10, 0, 20, 0]], false, { stroke: '#000000', strokeWidth: 2 })
    expect(vertexCount(m)).toBe(6)
    // The pair at the middle point: the strip reaches one device px beyond the stroke on each side, for the
    // antialiased edge; the edge values (device px inside each side) are zero at the stroke's edge.
    const pair = [2, 3]
    const ys = pair.map((v) => at(m, v, Y)).sort((a, b) => a - b)
    expect(ys[0]).toBeCloseTo(-1.1)
    expect(ys[1]).toBeCloseTo(1.1)
    for (const v of pair) {
        expect(at(m, v, X)).toBeCloseTo(10)
        // y where the edge value is 0, from the linear interpolation between the pair
        const zero = (slot: number) => {
            const [a, b] = pair
            const s = at(m, a, slot) / (at(m, a, slot) - at(m, b, slot))
            return at(m, a, Y) + s * (at(m, b, Y) - at(m, a, Y))
        }
        expect(Math.abs(zero(LEFT))).toBeCloseTo(1)
        expect(Math.abs(zero(RIGHT))).toBeCloseTo(1)
        // The two edge values add up to the width in device px everywhere.
        expect(at(m, v, LEFT) + at(m, v, RIGHT)).toBeCloseTo(20)
    }
})

test('a right-angle corner gets a miter, a sharp corner is clamped to a bevel', () => {
    // The vertex farthest from the corner at (10, 0), leaving out the ends 10 mm away.
    const farthest = (points: number[]) => {
        const m = mesh(10)
        m.path([points], false, { stroke: '#000000', strokeWidth: 2 })
        let max = 0
        for (let v = 0; v < vertexCount(m); v++) {
            const d = Math.hypot(at(m, v, X) - 10, at(m, v, Y))
            if (d < 6) max = Math.max(max, d)
        }
        return max
    }
    const h = 1.1 // half the width plus the one-px edge
    expect(farthest([0, 0, 10, 0, 10, 10])).toBeCloseTo(h * Math.SQRT2)
    // A turn of almost 180 degrees: the miter would be about 20 times the half width.
    expect(farthest([0, 0, 10, 0, 0, 1])).toBeLessThanOrEqual(h * 4 + 1e-9)
    expect(farthest([0, 0, 10, 0, 0, 1])).toBeCloseTo(h)
})

test('a gradient has t 0 and 1 at its end points and a texture row with its stops', () => {
    const gradient: LinearGradient = {
        x1: 0,
        y1: 0,
        x2: 10,
        y2: 0,
        stops: [
            { offset: 0, color: '#ff0000' },
            { offset: 1, color: '#0000ff' },
        ],
    }
    const m = mesh()
    m.rect(0, 0, 10, 4, { fill: gradient, fillOpacity: 0.5 })
    for (let v = 0; v < vertexCount(m); v++) {
        expect(at(m, v, T)).toBeCloseTo(at(m, v, X) / 10)
        expect(at(m, v, ROW)).toBe(1)
        // The vertex color multiplies the premultiplied texel by the opacity.
        expect(colorOf(m, v)).toEqual([128, 128, 128, 128])
    }
    expect(m.gradientRows()).toBe(1)
    const texels = m.gradientTexels()
    expect(Array.from(texels.subarray(0, 4))).toEqual([255, 0, 0, 255])
    expect(Array.from(texels.subarray((GRADIENT_WIDTH - 1) * 4, GRADIENT_WIDTH * 4))).toEqual([0, 0, 255, 255])

    // The same gradient again is the same row.
    m.rect(0, 0, 10, 4, { fill: { ...gradient } })
    expect(m.gradientRows()).toBe(1)
})

test('fill opacity gives premultiplied colors', () => {
    const m = mesh()
    m.rect(0, 0, 1, 1, { fill: '#ff8040', fillOpacity: 0.5 })
    expect(colorOf(m, 0)).toEqual([128, 64, 32, 128])
    expect(at(m, 0, ROW)).toBe(0)
    m.rect(0, 0, 1, 1, { fill: '#ff8040' })
    expect(colorOf(m, 4)).toEqual([255, 128, 64, 255])
})

test('text and a paint that is not #rrggbb or a linear gradient throw the dedicated error', () => {
    const m = mesh()
    const font = { family: 'serif', exportFamily: 'serif', size: 4, weight: '400' }
    expect(() => m.text('a', 0, 0, 0, font, { fill: '#000000' })).toThrow(GlMeshError)
    expect(() => m.rect(0, 0, 1, 1, { fill: 'red' })).toThrow(GlMeshError)
    expect(() => m.path([[0, 0, 1, 1]], false, { stroke: 'rgb(0, 0, 0)' })).toThrow(GlMeshError)
    const badStop = { x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: 'blue' }] }
    expect(() => m.rect(0, 0, 1, 1, { fill: badStop })).toThrow(GlMeshError)
})

test('begin starts an empty frame', () => {
    const m = mesh()
    m.rect(0, 0, 1, 1, { fill: '#000000' })
    m.begin(1)
    expect(vertexCount(m)).toBe(0)
    expect(m.indices().length).toBe(0)
    expect(m.gradientRows()).toBe(0)
})

test('an open polyline that ends where it starts keeps its last segment', () => {
    const m = mesh()
    m.path([[0, 0, 10, 0, 10, 10, 0, 0]], false, { stroke: '#000000', strokeWidth: 1 })
    // 4 points with miter joins: 2 vertices each, 3 segments of 2 triangles
    expect(vertexCount(m)).toBe(8)
    expect(m.indices().length).toBe(18)
})

test('a quad whose opposite edges cross fills both lobes, as the nonzero rule does', () => {
    for (const fillOpacity of [1, 0.5]) {
        const m = mesh()
        // edges (0,0)-(10,10) and (10,0)-(0,10) cross at (5,5); the lobes are the right and the left triangle
        m.path([[0, 0, 10, 10, 10, 0, 0, 10]], true, { fill: '#000000', fillOpacity })
        expect(triangleArea(m, 0, m.indices().length)).toBeCloseTo(50)
        expect([covers(m, 9, 5), covers(m, 1, 5), covers(m, 5, 1), covers(m, 5, 9)]).toEqual([true, true, false, false])
    }
})

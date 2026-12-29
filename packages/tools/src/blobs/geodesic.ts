import { add, cross, dot, length3, mul, normalize, sub, type Vec3 } from '../mesh3d'

export type Pattern = 'triangles' | 'hexagons'

/** A grid on the unit sphere: `trails` are paths of vertex indices that together draw each edge once. */
export interface SphereGrid {
    vertices: Vec3[]
    trails: number[][]
}

/** The 12 corners and 20 faces of the icosahedron. */
function icosahedron(): { corners: Vec3[]; faces: [number, number, number][] } {
    const g = (1 + Math.sqrt(5)) / 2
    const corners: Vec3[] = []
    for (const a of [-1, 1]) for (const b of [-g, g]) corners.push([0, a, b], [a, b, 0], [b, 0, a])
    const near = (i: number, j: number) => Math.abs(length3(sub(corners[i], corners[j])) - 2) < 1e-9
    const faces: [number, number, number][] = []
    for (let i = 0; i < 12; i++)
        for (let j = i + 1; j < 12; j++)
            for (let k = j + 1; k < 12; k++)
                if (near(i, j) && near(j, k) && near(i, k)) {
                    const outward = dot(cross(corners[i], corners[j]), corners[k]) > 0
                    faces.push(outward ? [i, j, k] : [i, k, j])
                }
    return { corners: corners.map(normalize), faces }
}

export interface SphereMesh {
    vertices: Vec3[]
    /** Corner indices, counterclockwise as seen from outside. */
    triangles: [number, number, number][]
    /** The two vertices of each edge. */
    edges: [number, number][]
    /** The two triangles beside each edge. */
    sides: [number, number][]
}

/**
 * The geodesic mesh of `frequency`: each icosahedron edge is cut into that many parts, and the points are pushed out
 * to the unit sphere.
 */
export function geodesicMesh(frequency: number): SphereMesh {
    const f = Math.max(1, Math.round(frequency))
    const { corners, faces } = icosahedron()
    const vertices: Vec3[] = []
    const ids = new Map<number, number>()
    const triangles: [number, number, number][] = []
    for (const face of faces) {
        // a point is named by its weights on the icosahedron corners, so neighbouring faces share it
        const known = new Int32Array((f + 1) * (f + 1)).fill(-1)
        const at = (i: number, j: number): number => {
            const slot = i * (f + 1) + j
            if (known[slot] >= 0) return known[slot]
            const weights = [f - i - j, i, j]
            const names = weights.map((w, c) => (w > 0 ? face[c] * (f + 1) + w : 0)).sort((a, b) => a - b)
            const key = names.reduce((k, name) => k * 12 * (f + 1) + name, 0)
            let id = ids.get(key)
            if (id === undefined) {
                id = vertices.length
                ids.set(key, id)
                vertices.push(normalize(weights.reduce<Vec3>((s, w, c) => add(s, mul(corners[face[c]], w)), [0, 0, 0])))
            }
            known[slot] = id
            return id
        }
        for (let i = 0; i < f; i++) {
            for (let j = 0; j < f - i; j++) {
                triangles.push([at(i, j), at(i + 1, j), at(i, j + 1)])
                if (i + j < f - 1) triangles.push([at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)])
            }
        }
    }

    // each edge with the triangles on its two sides
    const sides = new Map<number, number[]>()
    triangles.forEach((t, index) => {
        for (let c = 0; c < 3; c++) {
            const a = t[c]
            const b = t[(c + 1) % 3]
            const key = Math.min(a, b) * vertices.length + Math.max(a, b)
            const list = sides.get(key)
            if (list) list.push(index)
            else sides.set(key, [index])
        }
    })
    const edges = [...sides.keys()].map((k): [number, number] => [Math.floor(k / vertices.length), k % vertices.length])
    return { vertices, triangles, edges, sides: [...sides.values()] as [number, number][] }
}

/**
 * The lines of the geodesic mesh as a grid. 'hexagons' is its dual: one cell around each point (12 of them are
 * pentagons).
 */
export function geodesicGrid(frequency: number, pattern: Pattern): SphereGrid {
    const { vertices, triangles, edges, sides } = geodesicMesh(frequency)
    if (pattern === 'triangles') return { vertices, trails: trailsOf(vertices, edges) }
    const centers = triangles.map(([a, b, c]) => normalize(add(add(vertices[a], vertices[b]), vertices[c])))
    return { vertices: centers, trails: trailsOf(centers, sides) }
}

/**
 * Chains the edges into long trails, so the pen lifts less: at each vertex the edges are joined in pairs, the
 * straightest pair first.
 */
function trailsOf(vertices: readonly Vec3[], edges: readonly [number, number][]): number[][] {
    const at: number[][] = vertices.map(() => [])
    edges.forEach(([a, b], e) => {
        at[a].push(e)
        at[b].push(e)
    })
    const other = (e: number, v: number) => (edges[e][0] === v ? edges[e][1] : edges[e][0])
    // partner[2e], partner[2e + 1]: the edge that goes on from edge e at its first and second end, or -1
    const partner = new Int32Array(edges.length * 2).fill(-1)
    const slot = (e: number, v: number) => 2 * e + (edges[e][0] === v ? 0 : 1)
    at.forEach((list, v) => {
        const out = list.map((e) => normalize(sub(vertices[other(e, v)], vertices[v])))
        const pairs: { a: number; b: number; bend: number }[] = []
        for (let i = 0; i < list.length; i++)
            for (let j = i + 1; j < list.length; j++) pairs.push({ a: list[i], b: list[j], bend: dot(out[i], out[j]) })
        for (const { a, b } of pairs.sort((p, q) => p.bend - q.bend)) {
            if (partner[slot(a, v)] >= 0 || partner[slot(b, v)] >= 0) continue
            partner[slot(a, v)] = b
            partner[slot(b, v)] = a
        }
    })

    const used = new Uint8Array(edges.length)
    const trails: number[][] = []
    const follow = (start: number, from: number) => {
        const trail = [from]
        let v = from
        for (let e = start; e >= 0 && !used[e]; e = partner[slot(e, v)]) {
            used[e] = 1
            v = other(e, v)
            trail.push(v)
        }
        trails.push(trail)
    }
    // the trails with a free end first; what is left are closed loops
    edges.forEach((ends, e) => {
        for (const v of ends) if (!used[e] && partner[slot(e, v)] < 0) follow(e, v)
    })
    edges.forEach(([a], e) => {
        if (!used[e]) follow(e, a)
    })
    return trails
}

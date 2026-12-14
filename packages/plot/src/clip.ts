import { clipPolyline } from 'lineclip'
import { isDot, polylineLength } from '@xpen/vector/geometry'
import type { Geometry, Polyline, Rect } from '@xpen/vector/geometry'
import { collapseZeroLength } from './points'

function geometryLength(g: Geometry): number {
    let total = 0
    for (const p of g) total += polylineLength(p.points)
    return total
}

/** True when the first `end` values (x, y pairs) all lie inside the bounds, boundary inclusive (NaN is not inside). */
function allInside(points: number[], end: number, xmin: number, ymin: number, xmax: number, ymax: number): boolean {
    for (let i = 0; i < end; i += 2) {
        const x = points[i]
        const y = points[i + 1]
        if (!(x >= xmin && x <= xmax && y >= ymin && y <= ymax)) return false
    }
    return true
}

/**
 * Clip geometry to a rectangle (boundary inclusive). A polyline that leaves and re-enters becomes
 * separate pieces (pen lifts), never a stroke along the edge. Dots are kept only when inside.
 * An input whose points are all identical is treated as a dot.
 * `clippedLength` is input length minus output length, in the input units.
 */
export function clipToRect(g: Geometry, rect: Rect): { geometry: Geometry; clippedLength: number } {
    const xmin = rect.x
    const ymin = rect.y
    const xmax = rect.x + rect.w
    const ymax = rect.y + rect.h
    const out: Geometry = []
    for (const input of g) {
        if (input.points.length < 2) continue
        const p: Polyline = { pen: input.pen, points: collapseZeroLength(input.points) }
        if (isDot(p)) {
            const [x, y] = p.points
            if (x >= xmin && x <= xmax && y >= ymin && y <= ymax) out.push({ pen: p.pen, points: [x, y] })
            continue
        }
        // All points inside: the polyline stays whole, so skip the pairs round trip (same result, far less garbage).
        // It has length: a list of identical points was collapsed to a dot above.
        const end = p.points.length - (p.points.length % 2)
        if (allInside(p.points, end, xmin, ymin, xmax, ymax)) {
            out.push({ pen: p.pen, points: p.points.slice(0, end) })
            continue
        }
        const pairs: [number, number][] = []
        for (let i = 0; i + 1 < p.points.length; i += 2) pairs.push([p.points[i], p.points[i + 1]])
        for (const piece of clipPolyline(pairs, [xmin, ymin, xmax, ymax])) {
            const poly: Polyline = { pen: p.pen, points: piece.flatMap(([x, y]) => [x, y]) }
            // Boundary grazes come out as zero-length multi-point pieces; they are not dots.
            if (polylineLength(poly.points) === 0) continue
            out.push(poly)
        }
    }
    return { geometry: out, clippedLength: Math.max(0, geometryLength(g) - geometryLength(out)) }
}

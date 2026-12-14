import Flatbush from 'flatbush'
import simplify from 'simplify-js'
import { isDot, type Geometry, type Polyline } from '@xpen/vector/geometry'
import { collapseZeroLength } from './points'

export interface OptimizeOptions {
    joinTolerance?: number
    simplifyTolerance?: number
    start?: [number, number]
    /** The pens to plot first, in this order; other pens follow in rising slot order. */
    penOrder?: number[]
}

function reversed(points: number[]): number[] {
    const out: number[] = new Array(points.length)
    const n = points.length
    for (let i = 0; i < n; i += 2) {
        out[i] = points[n - 2 - i]
        out[i + 1] = points[n - 1 - i]
    }
    return out
}

function simplified(points: number[], tolerance: number): number[] {
    if (points.length <= 4) return points
    const pts = []
    for (let i = 0; i + 1 < points.length; i += 2) pts.push({ x: points[i], y: points[i + 1] })
    const out: number[] = []
    for (const p of simplify(pts, tolerance, true)) out.push(p.x, p.y)
    return out
}

function key(points: number[]): string {
    return points.join(',')
}

// Orders polylines to reduce pen-up travel. Pure: the input is never mutated.
export function optimize(g: Geometry, opts: OptimizeOptions = {}): Geometry {
    const joinTolerance = opts.joinTolerance ?? 0.05
    let cx = opts.start?.[0] ?? 0
    let cy = opts.start?.[1] ?? 0

    const byPen = new Map<number, number[][]>()
    const seen = new Set<string>()
    for (const { pen, points } of g) {
        let pts = collapseZeroLength(points)
        if (opts.simplifyTolerance !== undefined) pts = simplified(pts, opts.simplifyTolerance)
        const k = pen + ':' + key(pts)
        const kr = pen + ':' + key(reversed(pts))
        if (seen.has(k) || seen.has(kr)) continue
        seen.add(k)
        let list = byPen.get(pen)
        if (!list) byPen.set(pen, (list = []))
        list.push(pts)
    }

    const out: Polyline[] = []
    const order = opts.penOrder ?? []
    const rank = (p: number) => (order.includes(p) ? order.indexOf(p) : order.length + p)
    for (const pen of [...byPen.keys()].sort((a, b) => rank(a) - rank(b))) {
        const list = byPen.get(pen)!
        const n = list.length
        const index = new Flatbush(n * 2)
        for (const pts of list) {
            const sx = pts[0]
            const sy = pts[1]
            const ex = pts[pts.length - 2]
            const ey = pts[pts.length - 1]
            index.add(sx, sy, sx, sy)
            index.add(ex, ey, ex, ey)
        }
        index.finish()
        const used = new Uint8Array(n)
        const filter = (i: number) => used[i >> 1] === 0
        let prev: Polyline | null = null
        for (let step = 0; step < n; step++) {
            const hit = index.neighbors(cx, cy, 1, Infinity, filter)[0]
            const k = hit >> 1
            used[k] = 1
            let pts = list[k]
            const ds = Math.hypot(pts[0] - cx, pts[1] - cy)
            const de = Math.hypot(pts[pts.length - 2] - cx, pts[pts.length - 1] - cy)
            if (de < ds) pts = reversed(pts)
            if (prev && !isDot(prev) && pts.length > 2 && Math.min(ds, de) <= joinTolerance) {
                for (let i = 2; i < pts.length; i++) prev.points.push(pts[i])
            } else {
                prev = { pen, points: pts.slice() }
                out.push(prev)
            }
            cx = pts[pts.length - 2]
            cy = pts[pts.length - 1]
        }
    }
    return out
}

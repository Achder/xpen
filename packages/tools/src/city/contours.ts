import { polylineLength } from '@xpen/vector/geometry'
import { joinLines, longEnough } from '../occlude'

/** A scalar grid, row-major: the value at grid point (x, y) is `values[y * w + x]`. */
export interface Field {
    w: number
    h: number
    values: Float32Array
}

/** Segment ends closer than this (grid units) are one point; crossings on a shared cell edge are bit-identical. */
const JOIN_TOL = 1e-4
/** Polylines no longer than this (grid units) are dots, not lines. */
const MIN_LENGTH = 1e-6

/** Box blur 3x3 (as two 1D passes), edges clamped, repeated `passes` times. */
export function smooth(f: Field, passes: number): Field {
    const { w, h } = f
    let src = new Float32Array(f.values)
    if (passes <= 0 || w === 0 || h === 0) return { w, h, values: src }
    let dst = new Float32Array(src.length)
    for (let p = 0; p < passes; p++) {
        // horizontal
        for (let y = 0; y < h; y++) {
            const r = y * w
            for (let x = 0; x < w; x++) {
                dst[r + x] = (src[r + Math.max(0, x - 1)] + src[r + x] + src[r + Math.min(w - 1, x + 1)]) / 3
            }
        }
        // vertical
        for (let y = 0; y < h; y++) {
            const up = Math.max(0, y - 1) * w
            const mid = y * w
            const down = Math.min(h - 1, y + 1) * w
            for (let x = 0; x < w; x++) src[mid + x] = (dst[up + x] + dst[mid + x] + dst[down + x]) / 3
        }
    }
    return { w, h, values: src }
}

// Edges of a cell with corners a (x, y), b (x+1, y), c (x+1, y+1), d (x, y+1).
const T = 0
const R = 1
const B = 2
const L = 3

/**
 * Per case (bit 1 = a, 2 = b, 4 = c, 8 = d is at or above the level): pairs of [from, to] edges, with the high side
 * on a fixed side of the direction, so neighboring segments chain end to start. Saddles (5, 10) have two variants
 * (index 16 + case for a center at or above the level).
 */
const SEGMENTS: number[][] = (() => {
    const t: number[][] = Array.from({ length: 32 }, () => [])
    t[1] = [T, L]
    t[2] = [R, T]
    t[3] = [R, L]
    t[4] = [B, R]
    t[6] = [B, T]
    t[7] = [B, L]
    t[8] = [L, B]
    t[9] = [T, B]
    t[11] = [R, B]
    t[12] = [L, R]
    t[13] = [T, R]
    t[14] = [L, T]
    // saddle a, c high: center low keeps the corners apart, center high cuts off b and d
    t[5] = [T, L, B, R]
    t[16 + 5] = [T, R, B, L]
    // saddle b, d high
    t[10] = [R, T, L, B]
    t[16 + 10] = [L, T, R, B]
    return t
})()

/**
 * Marching squares at every level `k * interval` between the field's minimum and maximum. Returns polylines as flat
 * [x, y, ...] in grid units, with segments joined into polylines (closed rings end where they start).
 */
export function contours(f: Field, interval: number): number[][] {
    const { w, h, values: v } = f
    if (w < 2 || h < 2 || !(interval > 0)) return []
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < v.length; i++) {
        if (v[i] < lo) lo = v[i]
        if (v[i] > hi) hi = v[i]
    }
    if (!(hi > lo)) return []
    const k0 = Math.ceil(lo / interval)
    const k1 = Math.floor(hi / interval)
    if (k1 < k0) return []
    const segs: number[][][] = Array.from({ length: k1 - k0 + 1 }, () => [])
    // crossing point on an edge, between the corner values p (at 0) and q (at 1)
    const px = [0, 0, 0, 0]
    const py = [0, 0, 0, 0]

    for (let y = 0; y < h - 1; y++) {
        for (let x = 0; x < w - 1; x++) {
            const i = y * w + x
            const a = v[i]
            const b = v[i + 1]
            const c = v[i + w + 1]
            const d = v[i + w]
            const mn = Math.min(a, b, c, d)
            const mx = Math.max(a, b, c, d)
            const ka = Math.max(k0, Math.ceil(mn / interval))
            const kb = Math.min(k1, Math.floor(mx / interval))
            for (let k = ka; k <= kb; k++) {
                const level = k * interval
                const bits = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (c >= level ? 4 : 0) | (d >= level ? 8 : 0)
                if (bits === 0 || bits === 15) continue
                const sel = (bits === 5 || bits === 10) && (a + b + c + d) / 4 >= level ? 16 + bits : bits
                const pairs = SEGMENTS[sel]
                // each edge point is computed from its first corner in the same way by both cells sharing the edge
                for (let e = 0; e < pairs.length; e++) {
                    const edge = pairs[e]
                    let t: number
                    switch (edge) {
                        case T:
                            t = (level - a) / (b - a)
                            px[e & 1] = x + t
                            py[e & 1] = y
                            break
                        case R:
                            t = (level - b) / (c - b)
                            px[e & 1] = x + 1
                            py[e & 1] = y + t
                            break
                        case B:
                            t = (level - d) / (c - d)
                            px[e & 1] = x + t
                            py[e & 1] = y + 1
                            break
                        default:
                            t = (level - a) / (d - a)
                            px[e & 1] = x
                            py[e & 1] = y + t
                    }
                    // a corner equal to the level makes zero-length segments; skip them
                    if (e & 1 && (px[0] !== px[1] || py[0] !== py[1])) segs[k - k0].push([px[0], py[0], px[1], py[1]])
                }
            }
        }
    }

    const out: number[][] = []
    for (const level of segs) {
        if (!level.length) continue
        // a ridge exactly at the level is emitted by the cells on both sides of an edge: keep one copy
        const seen = new Set<string>()
        const unique = level.filter(([x0, y0, x1, y1]) => {
            const key = x0 < x1 || (x0 === x1 && y0 < y1) ? `${x0},${y0},${x1},${y1}` : `${x1},${y1},${x0},${y0}`
            if (seen.has(key)) return false
            seen.add(key)
            return true
        })
        for (const l of joinLines(unique, JOIN_TOL)) if (polylineLength(l) > MIN_LENGTH) out.push(l)
    }
    return out
}

/**
 * Splits polylines where they enter the mask. Each segment is sampled every `step` units (at most); a piece ends at the
 * last sample outside the mask and a new one starts at the first outside sample after it. Pieces shorter than `step`
 * are dropped.
 */
export function cutByMask(lines: number[][], inside: (x: number, y: number) => boolean, step: number): number[][] {
    const out: number[][] = []
    const flush = (piece: number[] | null) => {
        if (piece && longEnough(piece, step)) out.push(piece)
    }
    for (const p of lines) {
        if (p.length < 2) continue
        let cur: number[] | null = null
        let lastX = p[0]
        let lastY = p[1]
        let lastOut = !inside(lastX, lastY)
        if (lastOut) cur = [lastX, lastY]
        for (let i = 0; i + 3 < p.length; i += 2) {
            const ax = p[i]
            const ay = p[i + 1]
            const dx = p[i + 2] - ax
            const dy = p[i + 3] - ay
            const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step))
            for (let k = 1; k <= n; k++) {
                const qx = k === n ? p[i + 2] : ax + (dx * k) / n
                const qy = k === n ? p[i + 3] : ay + (dy * k) / n
                const visible = !inside(qx, qy)
                if (visible) {
                    if (!lastOut) cur = [qx, qy]
                    // keep the polyline's own vertices; the samples between are collinear
                    else if (k === n && cur) cur.push(qx, qy)
                } else if (lastOut && cur) {
                    // the piece ends at the previous sample
                    if (cur[cur.length - 2] !== lastX || cur[cur.length - 1] !== lastY) cur.push(lastX, lastY)
                    flush(cur)
                    cur = null
                }
                lastX = qx
                lastY = qy
                lastOut = visible
            }
        }
        flush(cur)
    }
    return out
}

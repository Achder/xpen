export interface Shape {
    /** Flat [u0, t0, u1, t1, ...] rings in view units 0..1 (may exceed that range). */
    rings: number[][]
    /** Height in meters. */
    height: number
}

export interface HeightGrid {
    w: number
    h: number
    /** Row-major, meters. */
    cells: Float32Array
}

export function rasterize(shapes: Shape[], w: number, h: number): HeightGrid {
    const cells = new Float32Array(w * h)
    const xs: number[] = []
    for (const shape of shapes) {
        if (!(shape.height > 0)) continue
        let minT = Infinity
        let maxT = -Infinity
        for (const ring of shape.rings) {
            for (let i = 1; i < ring.length; i += 2) {
                if (ring[i] < minT) minT = ring[i]
                if (ring[i] > maxT) maxT = ring[i]
            }
        }
        if (minT > maxT) continue
        const j0 = Math.max(0, Math.ceil(minT * h - 0.5))
        const j1 = Math.min(h - 1, Math.floor(maxT * h - 0.5))
        for (let j = j0; j <= j1; j++) {
            const t = (j + 0.5) / h
            xs.length = 0
            for (const ring of shape.rings) {
                const n = ring.length >> 1
                for (let k = 0; k < n; k++) {
                    const m = (k + 1) % n
                    const t0 = ring[2 * k + 1]
                    const t1 = ring[2 * m + 1]
                    if (t0 > t === t1 > t) continue
                    const u0 = ring[2 * k]
                    xs.push(u0 + ((t - t0) / (t1 - t0)) * (ring[2 * m] - u0))
                }
            }
            xs.sort((a, b) => a - b)
            for (let p = 0; p + 1 < xs.length; p += 2) {
                const i0 = Math.max(0, Math.ceil(xs[p] * w - 0.5))
                const i1 = Math.min(w - 1, Math.floor(xs[p + 1] * w - 0.5))
                for (let i = i0; i <= i1; i++) {
                    const idx = j * w + i
                    if (cells[idx] < shape.height) cells[idx] = shape.height
                }
            }
        }
    }
    return { w, h, cells }
}

export function heightAt(g: HeightGrid, u: number, t: number): number {
    if (u < 0 || u > 1 || t < 0 || t > 1) return 0
    const i = Math.min(g.w - 1, Math.floor(u * g.w))
    const j = Math.min(g.h - 1, Math.floor(t * g.h))
    return g.cells[j * g.w + i]
}

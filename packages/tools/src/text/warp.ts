/** Heading transforms, applied in this order about the block center (0, 0), y down. */
export interface WarpOptions {
    /** Horizontal scale. */
    width: number
    /** Degrees; positive leans the tops to the right. */
    skew: number
    /** -1..1: the height grows from one end to the other (positive: taller on the right). */
    taper: number
    /** mm. */
    waveAmplitude: number
    /** mm. */
    waveLength: number
    /** -1..1: bends the block on an arc of up to 180°; positive is an arch, negative a smile. */
    bend: number
    /** Degrees, clockwise. */
    rotation: number
    /** Half the block width before the transforms (mm): taper and bend scale with it. */
    halfWidth: number
}

/** Longest segment before a curved warp, so straight glyph edges bend smoothly. */
const MAX_SEGMENT_MM = 0.5

export type Warp = (x: number, y: number) => [number, number]

/** The point transform, and whether it maps straight lines to straight lines (no resampling needed). */
export function makeWarp(o: WarpOptions): { warp: Warp; straight: boolean } {
    const tan = Math.tan((o.skew * Math.PI) / 180)
    const rad = (o.rotation * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const half = Math.max(o.halfWidth * o.width, 1e-6)
    // the arc radius that spans the block width with bend * 180°
    const angle = o.bend * Math.PI
    const radius = angle === 0 ? 0 : (2 * half) / Math.abs(angle)
    const wave = o.waveAmplitude !== 0 && o.waveLength > 0

    const warp: Warp = (x0, y0) => {
        let x = x0 * o.width
        let y = y0
        x -= y * tan
        if (o.taper !== 0) y *= 1 + 0.8 * o.taper * Math.max(-1, Math.min(1, x / half))
        if (wave) y += o.waveAmplitude * Math.sin((2 * Math.PI * x) / o.waveLength)
        if (radius > 0) {
            const theta = x / radius
            if (angle > 0) {
                const r = radius - y
                ;[x, y] = [r * Math.sin(theta), radius - r * Math.cos(theta)]
            } else {
                const r = radius + y
                ;[x, y] = [r * Math.sin(theta), r * Math.cos(theta) - radius]
            }
        }
        return [x * cos - y * sin, x * sin + y * cos]
    }
    return { warp, straight: o.taper === 0 && !wave && radius === 0 }
}

/** The polyline with extra points so no segment is longer than `maxSegment`. */
export function resample(points: readonly number[], maxSegment: number): number[] {
    const out: number[] = points.length >= 2 ? [points[0], points[1]] : []
    for (let i = 2; i + 1 < points.length; i += 2) {
        const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]]
        const n = Math.ceil(Math.hypot(bx - ax, by - ay) / maxSegment)
        for (let k = 1; k < n; k++) out.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n)
        out.push(bx, by)
    }
    return out
}

/** Applies the warp to every point, resampled first when the warp bends lines. */
export function warpLines(lines: readonly number[][], w: { warp: Warp; straight: boolean }): number[][] {
    return lines.map((line) => {
        const src = w.straight ? line : resample(line, MAX_SEGMENT_MM)
        const out = new Array<number>(src.length)
        for (let i = 0; i + 1 < src.length; i += 2) {
            const [x, y] = w.warp(src[i], src[i + 1])
            out[i] = x
            out[i + 1] = y
        }
        return out
    })
}

// Line-art geometry. Coordinates are sheet mm (origin top-left, x right, y down) unless a caller says otherwise.

// `points` is a flat [x0, y0, x1, y1, ...] list. A single point (length 2) is a dot.
export interface Polyline {
    pen: number
    points: number[]
}

export type Geometry = Polyline[]

export interface Rect {
    x: number
    y: number
    w: number
    h: number
}

export function isDot(p: Polyline): boolean {
    return p.points.length === 2
}

export function polylineLength(points: ArrayLike<number>): number {
    let total = 0
    for (let i = 2; i + 1 < points.length; i += 2) {
        total += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
    }
    return total
}

// Bounding box of all points, or null for empty geometry.
export function geometryBounds(g: Geometry): Rect | null {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const { points } of g) {
        for (let i = 0; i + 1 < points.length; i += 2) {
            const x = points[i]
            const y = points[i + 1]
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
        }
    }
    if (minX === Infinity) return null
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

// Returns new polylines and arrays; the input is never mutated. Pens are kept.
export function mapPoints(g: Geometry, f: (x: number, y: number) => [number, number]): Geometry {
    return g.map(({ pen, points }) => {
        const out: number[] = []
        for (let i = 0; i + 1 < points.length; i += 2) {
            const [x, y] = f(points[i], points[i + 1])
            out.push(x, y)
        }
        return { pen, points: out }
    })
}

const MAX_ELLIPSE_SEGMENTS = 4096

// How many segments `flattenEllipse` uses.
export function ellipseSegments(rx: number, ry: number, tolerance: number, maxSegment = Infinity): number {
    const r = Math.max(rx, ry)
    const ratio = Math.min(1, Math.max(-1, 1 - tolerance / r))
    // Points are evenly spaced in angle, so the longest chord is under 2πr / n.
    const byLength = maxSegment > 0 ? Math.ceil((2 * Math.PI * r) / maxSegment) : 0
    return Math.min(MAX_ELLIPSE_SEGMENTS, Math.max(8, Math.ceil(Math.PI / Math.acos(ratio)), byLength))
}

// Closed ring (last point equals first) approximating an ellipse so the chord sagitta stays within `tolerance`.
// Rotation is in degrees about (cx, cy), in the same direction as the SVG target's rotate().
// With `maxSegment`, no chord is longer than it either: short chords keep large curves smooth on the plotter.
// Uses at most 4096 segments; throws RangeError unless all args are finite, tolerance > 0 and rx, ry >= 0.
export function flattenEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rotationDeg: number,
    tolerance: number,
    maxSegment = Infinity
): number[] {
    if (![cx, cy, rx, ry, rotationDeg, tolerance].every(Number.isFinite)) {
        throw new RangeError('flattenEllipse: all arguments must be finite')
    }
    if (!(tolerance > 0)) throw new RangeError(`flattenEllipse: tolerance must be > 0, got ${tolerance}`)
    if (rx < 0 || ry < 0) throw new RangeError(`flattenEllipse: radii must be >= 0, got ${rx}, ${ry}`)
    const n = ellipseSegments(rx, ry, tolerance, maxSegment)
    const rot = (rotationDeg * Math.PI) / 180
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const out: number[] = []
    for (let i = 0; i < n; i++) {
        const t = (2 * Math.PI * i) / n
        const dx = rx * Math.cos(t)
        const dy = ry * Math.sin(t)
        out.push(cx + dx * cos - dy * sin, cy + dx * sin + dy * cos)
    }
    out.push(out[0], out[1])
    return out
}

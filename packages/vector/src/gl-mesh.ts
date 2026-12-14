// Turns the calls of a tool's color drawing into triangles for the WebGL2 preview target (`gl-target.ts`). Pure: no
// WebGL here. The arrays grow as needed and are reused from frame to frame. It draws what the mesh tools (the tools
// with `gpuPreview`) draw: one-ring fills, strokes in a solid color, rects, and #rrggbb or linear-gradient fills.
// Anything else throws a GlMeshError, and the frame is drawn with Canvas 2D.
import { bowTie, earcutRing, GRADIENT_WIDTH, VERTEX_FLOATS, writeGradientRow, zigzag } from './gl-fill'
import type { LinearGradient, Paint, Style, VectorTarget } from './types'

export { GRADIENT_WIDTH, VERTEX_FLOATS } from './gl-fill'

/** A drawing the mesh does not make (text, an ellipse, several rings, ...); the frame is then drawn with Canvas 2D. */
export class GlMeshError extends Error {}

export type GlMesh = VectorTarget & {
    /** Starts an empty frame drawn at `pxPerMm` device px per mm (for the stroke edges). */
    begin(pxPerMm: number): void
    vertices(): Float32Array
    /** The triangles, in paint order. */
    indices(): Uint32Array
    gradientRows(): number
    /** `gradientRows()` rows of GRADIENT_WIDTH premultiplied RGBA texels. */
    gradientTexels(): Uint8Array
}

/** Edge distance of fill vertices: far inside, so the fragment shader leaves the coverage at 1. */
const FILL_EDGE = 1e4
/** Canvas 2D's miter limit (the SVG default). */
const MITER_LIMIT = 4
/** How far the strip reaches beyond a stroke's edge (device px), so the shader can fade the edge out. */
const EDGE_PAD_PX = 1
/**
 * A stroke in the fill's color, both opaque and at most this wide (mm), is the hairline that the mesh tools draw to
 * hide the seams Canvas 2D antialiasing leaves between neighbouring faces. Triangles that share their edge vertices
 * have no seams, so it is skipped. Preview-only difference: the outer edge of a mesh is about half a device pixel
 * smaller than on Canvas 2D, and where the next face's hairline would cover half of a translucent edge stroke, the
 * stroke stays at its full strength.
 */
const HAIRLINE_MM = 0.2
/** More gradients in one frame than texture rows we want; no tool comes close. */
const MAX_GRADIENTS = 1024
const INITIAL_VERTICES = 1 << 14
/** The value of a hex digit by its char code, -1 for other chars. */
const HEX_DIGITS = Int8Array.from({ length: 128 }, (_, c) => {
    const d = parseInt(String.fromCharCode(c), 16)
    return Number.isNaN(d) ? -1 : d
})

export function createGlMesh(): GlMesh {
    let scale = 1
    let vertexCapacity = INITIAL_VERTICES
    let f = new Float32Array(vertexCapacity * VERTEX_FLOATS)
    let u = new Uint32Array(f.buffer)
    let vertexCount = 0
    let idx = new Uint32Array(vertexCapacity * 3)
    let indexCount = 0

    // Gradients of this frame: one texture row each, by object and by value.
    const rowByObject = new Map<LinearGradient, number>()
    const rowByKey = new Map<string, number>()
    let texels = new Uint8Array(GRADIENT_WIDTH * 4 * 4)
    let rows = 0

    // The paint of the vertices being written.
    let color = 0
    let row = 0
    let gx = 0
    let gy = 0
    let gdx = 0
    let gdy = 0
    /** The gradient parameter t at x, y for the current paint (0 for a solid color). */
    const paramT = (x: number, y: number) => (row ? (x - gx) * gdx + (y - gy) * gdy : 0)

    // The unit normal of the segment from point a to point b of `pts`, set by `normal`.
    let nx = 0
    let ny = 0
    function normal(a: number, b: number) {
        const dx = pts[b * 2] - pts[a * 2]
        const dy = pts[b * 2 + 1] - pts[a * 2 + 1]
        const len = Math.sqrt(dx * dx + dy * dy)
        nx = -dy / len
        ny = dx / len
    }

    // Scratch for the cleaned points of a path's polylines and where each starts (in points).
    let pts = new Float64Array(1024)
    const starts: number[] = []

    function reserve(vertices: number, indices: number) {
        if (vertexCount + vertices > vertexCapacity) {
            vertexCapacity = Math.max(vertexCapacity * 2, vertexCount + vertices)
            const next = new Float32Array(vertexCapacity * VERTEX_FLOATS)
            next.set(f.subarray(0, vertexCount * VERTEX_FLOATS))
            f = next
            u = new Uint32Array(f.buffer)
        }
        if (indexCount + indices > idx.length) {
            const next = new Uint32Array(Math.max(idx.length * 2, indexCount + indices))
            next.set(idx.subarray(0, indexCount))
            idx = next
        }
    }

    /** A vertex of a stroke (a solid color) with its edge distances. */
    function vertex(x: number, y: number, left: number, right: number): number {
        const o = vertexCount * VERTEX_FLOATS
        f[o] = x
        f[o + 1] = y
        f[o + 2] = 0
        u[o + 3] = color
        f[o + 4] = left
        f[o + 5] = right
        f[o + 6] = 0
        return vertexCount++
    }

    function triangle(a: number, b: number, c: number) {
        idx[indexCount++] = a
        idx[indexCount++] = b
        idx[indexCount++] = c
    }

    /** The 0xrrggbb value of a `#rrggbb` color. */
    function rgb(hex: string): number {
        let v = hex.length === 7 && hex.charCodeAt(0) === 35 ? 0 : -1
        for (let i = 1; i < 7 && v >= 0; i++) {
            const code = hex.charCodeAt(i)
            const d = code < 128 ? HEX_DIGITS[code] : -1
            v = d < 0 ? -1 : v * 16 + d
        }
        if (v < 0) throw new GlMeshError(`Unsupported color: ${hex}`)
        return v
    }

    function gradientRow(g: LinearGradient): number {
        let r = rowByObject.get(g)
        if (r) return r
        const stops = [...g.stops].sort((a, b) => a.offset - b.offset)
        const colors = stops.map((s) => rgb(s.color))
        const key = `${g.x1},${g.y1},${g.x2},${g.y2}|${stops.map((s) => s.offset + s.color).join()}`
        r = rowByKey.get(key)
        if (!r) {
            if (rows >= MAX_GRADIENTS) throw new GlMeshError('Too many gradients')
            r = ++rows
            if (texels.length < rows * GRADIENT_WIDTH * 4) {
                const next = new Uint8Array(texels.length * 2)
                next.set(texels)
                texels = next
            }
            writeGradientRow(texels, (r - 1) * GRADIENT_WIDTH * 4, stops, colors)
            rowByKey.set(key, r)
        }
        rowByObject.set(g, r)
        return r
    }

    /** Sets the paint of the next vertices; false when Canvas 2D would paint nothing. */
    function setPaint(paint: Paint, opacity: number): boolean {
        const a = Math.min(1, Math.max(0, opacity))
        if (!(a > 0)) return false
        row = 0
        if (typeof paint === 'string') {
            const c = rgb(paint)
            if (a === 1) color = (((c >> 16) & 255) | (c & 0xff00) | ((c & 255) << 16) | 0xff000000) >>> 0
            else {
                const r = Math.round(((c >> 16) & 255) * a)
                const g = Math.round(((c >> 8) & 255) * a)
                const b = Math.round((c & 255) * a)
                color = (r | (g << 8) | (b << 16) | (Math.round(a * 255) << 24)) >>> 0
            }
            return true
        }
        if (typeof paint !== 'object' || !Array.isArray(paint.stops)) throw new GlMeshError('Unsupported paint')
        const dx = paint.x2 - paint.x1
        const dy = paint.y2 - paint.y1
        const len2 = dx * dx + dy * dy
        // Canvas 2D paints nothing with a gradient of zero length or without stops.
        if (!(len2 > 0) || paint.stops.length === 0) {
            for (const stop of paint.stops) rgb(stop.color)
            return false
        }
        row = gradientRow(paint)
        const alpha = Math.round(a * 255)
        color = (alpha | (alpha << 8) | (alpha << 16) | (alpha << 24)) >>> 0
        gx = paint.x1
        gy = paint.y1
        gdx = dx / len2
        gdy = dy / len2
        return true
    }

    /**
     * Copies the polylines into `pts` without repeated points (for a closed path also a closing point that repeats the
     * first one); `starts` gets where each kept polyline (2 points or more) starts. Returns the point count.
     */
    function clean(polylines: ArrayLike<number>[], closed: boolean): number {
        starts.length = 0
        let n = 0
        for (const line of polylines) {
            if (n * 2 + line.length > pts.length) {
                const next = new Float64Array(Math.max(pts.length * 2, n * 2 + line.length))
                next.set(pts.subarray(0, n * 2))
                pts = next
            }
            const start = n
            for (let i = 0; i + 1 < line.length; i += 2) {
                const x = line[i]
                const y = line[i + 1]
                if (n > start && x === pts[n * 2 - 2] && y === pts[n * 2 - 1]) continue
                pts[n * 2] = x
                pts[n * 2 + 1] = y
                n++
            }
            if (closed && n - start > 1 && pts[start * 2] === pts[n * 2 - 2] && pts[start * 2 + 1] === pts[n * 2 - 1])
                n--
            if (n - start >= 2) starts.push(start)
            else n = start
        }
        starts.push(n)
        return n
    }

    function fill(polylines: ArrayLike<number>[], style: Style) {
        if (!setPaint(style.fill!, style.fillOpacity ?? 1)) return
        let ring: ArrayLike<number> | null = null
        for (const line of polylines) {
            if (line.length < 6) continue
            if (ring) throw new GlMeshError('The WebGL2 preview does not fill several rings')
            ring = line
        }
        if (!ring) return
        // The vertices, written here without repeated points (a closing point that repeats the first one included).
        const points = ring.length >> 1
        reserve(points + 1, points * 3)
        const base = vertexCount
        let o = base * VERTEX_FLOATS
        let px = NaN
        let py = NaN
        for (let i = 0; i < points; i++) {
            const x = ring[i * 2]
            const y = ring[i * 2 + 1]
            if (x === px && y === py) continue
            px = x
            py = y
            f[o] = x
            f[o + 1] = y
            f[o + 2] = row ? (x - gx) * gdx + (y - gy) * gdy : 0
            u[o + 3] = color
            f[o + 4] = FILL_EDGE
            f[o + 5] = FILL_EDGE
            f[o + 6] = row
            o += VERTEX_FLOATS
        }
        let n = o / VERTEX_FLOATS - base
        if (n > 1 && px === ring[0] && py === ring[1]) n--
        if (n < 3) return
        vertexCount = base + n
        // An opaque paint takes the zigzag when it is valid; a translucent one would show its overlaps.
        const zig = (style.fillOpacity ?? 1) >= 1 ? zigzag(f, idx, indexCount, base, n) : -1
        if (zig >= 0) {
            indexCount = zig
            return
        }
        if (n === 4 && bowTie(f, idx, indexCount, base, vertexCount, paramT)) {
            vertexCount++
            indexCount += 6
            return
        }
        if (pts.length < n * 2) pts = new Float64Array(n * 2)
        const count = earcutRing(f, idx, indexCount, base, n, pts)
        if (count < 0) throw new GlMeshError('The WebGL2 preview does not fill this ring')
        indexCount = count
    }

    /**
     * One triangle strip per polyline, half the width plus EDGE_PAD_PX on each side: miter joins up to the miter
     * limit, else a bevel; butt caps; closed rings joined all around. Preview-only difference: the triangles are
     * blended one by one, so where the polylines of one call cross, or a sharp join folds over itself, a stroke with
     * an opacity below 1 is blended twice (Canvas 2D covers each pixel once per path).
     */
    function stroke(polylines: ArrayLike<number>[], closed: boolean, style: Style, width: number) {
        if (typeof style.stroke !== 'string') throw new GlMeshError('The WebGL2 preview strokes with colors only')
        if (!setPaint(style.stroke, style.strokeOpacity ?? 1)) return
        const n = clean(polylines, closed)
        const h = width / 2 + EDGE_PAD_PX / scale
        const wPx = width * scale
        // Edge distances (device px) of a vertex on the + side, on the - side, and at the center line.
        const outside = -EDGE_PAD_PX
        const across = wPx + EDGE_PAD_PX
        const center = wPx / 2
        // Up to 5 vertices and 4 triangles per point (a bevel), plus the closing quad.
        reserve(n * 5, n * 12 + 6)
        for (let r = 0; r + 1 < starts.length; r++) {
            const s = starts[r]
            const m = starts[r + 1] - s
            const ring = closed && m > 1
            let prevPlus = -1
            let prevMinus = -1
            let firstPlus = -1
            let firstMinus = -1
            // the normal of the segment into the point (for an open polyline's first point: out of it)
            if (ring) normal(s + m - 1, s)
            else normal(s, s + 1)
            let n0x = nx
            let n0y = ny
            for (let i = 0; i < m; i++) {
                const px = pts[(s + i) * 2]
                const py = pts[(s + i) * 2 + 1]
                if (i + 1 < m) normal(s + i, s + i + 1)
                else if (ring) normal(s + i, s)
                const n1x = nx
                const n1y = ny
                let inPlus: number
                let inMinus: number
                let outPlus: number
                let outMinus: number
                const mx = n0x + n1x
                const my = n0y + n1y
                const mlen = Math.sqrt(mx * mx + my * my)
                const cosHalf = mlen / 2
                if (cosHalf * MITER_LIMIT >= 1) {
                    const k = h / cosHalf / mlen
                    inPlus = outPlus = vertex(px + mx * k, py + my * k, outside, across)
                    inMinus = outMinus = vertex(px - mx * k, py - my * k, across, outside)
                } else {
                    inPlus = vertex(px + n0x * h, py + n0y * h, outside, across)
                    inMinus = vertex(px - n0x * h, py - n0y * h, across, outside)
                    outPlus = vertex(px + n1x * h, py + n1y * h, outside, across)
                    outMinus = vertex(px - n1x * h, py - n1y * h, across, outside)
                    // the bevel on the outer side of the turn
                    const c = vertex(px, py, center, center)
                    const turn = n0x * n1y - n0y * n1x
                    if (turn > 0) triangle(c, inMinus, outMinus)
                    else triangle(c, inPlus, outPlus)
                }
                if (i === 0) {
                    firstPlus = inPlus
                    firstMinus = inMinus
                } else {
                    triangle(prevPlus, prevMinus, inPlus)
                    triangle(prevMinus, inMinus, inPlus)
                }
                prevPlus = outPlus
                prevMinus = outMinus
                n0x = n1x
                n0y = n1y
            }
            if (ring) {
                triangle(prevPlus, prevMinus, firstPlus)
                triangle(prevMinus, firstMinus, firstPlus)
            }
        }
    }

    const mesh: GlMesh = {
        begin(pxPerMm) {
            scale = pxPerMm
            // Give back memory after a frame much larger than the current ones.
            if (vertexCount * 4 < vertexCapacity && vertexCapacity > INITIAL_VERTICES) {
                vertexCapacity = Math.max(INITIAL_VERTICES, vertexCount * 2)
                f = new Float32Array(vertexCapacity * VERTEX_FLOATS)
                u = new Uint32Array(f.buffer)
            }
            if (indexCount * 4 < idx.length && idx.length > INITIAL_VERTICES * 3)
                idx = new Uint32Array(Math.max(INITIAL_VERTICES * 3, indexCount * 2))
            vertexCount = indexCount = rows = 0
            rowByObject.clear()
            rowByKey.clear()
        },

        rect(x, y, w, h, style) {
            mesh.path([[x, y, x + w, y, x + w, y + h, x, y + h]], true, style)
        },

        ellipse() {
            throw new GlMeshError('The WebGL2 preview does not draw ellipses')
        },

        path(polylines, closed, style) {
            // Fill before stroke, as Canvas 2D paints them.
            if (style.fill) fill(polylines, style)
            const width = style.strokeWidth ?? 1
            if (!style.stroke || !(width > 0)) return
            const hairline =
                style.stroke === style.fill &&
                (style.fillOpacity ?? 1) === 1 &&
                (style.strokeOpacity ?? 1) === 1 &&
                width <= HAIRLINE_MM
            if (!hairline) stroke(polylines, closed, style, width)
        },

        text() {
            throw new GlMeshError('The WebGL2 preview does not draw text')
        },

        vertices: () => f.subarray(0, vertexCount * VERTEX_FLOATS),
        indices: () => idx.subarray(0, indexCount),
        gradientRows: () => rows,
        gradientTexels: () => texels.subarray(0, rows * GRADIENT_WIDTH * 4),
    }
    return mesh
}

import type { Size } from '@xpen/vector/types'

/**
 * A small 3D kit for the depth tools. World space: x right, y up, z toward the viewer. Models are built around the
 * origin with a radius of about 1; the camera turns them, projects them and fits radius 1 into the frame.
 */
export type Vec3 = [number, number, number]

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
]
export const length3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export function normalize(a: Vec3): Vec3 {
    const l = length3(a)
    return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]
}

export interface Camera {
    /** Turn around the vertical axis, degrees. */
    yaw: number
    /** Tilt toward the viewer, degrees. */
    pitch: number
    /** Turn in the picture plane, degrees. */
    roll: number
    /** 0 = orthographic; 1 = strong perspective (camera close to the model). */
    perspective: number
    /** Radius 1 maps to `scale` times half the shorter frame side. */
    scale: number
}

const RAD = Math.PI / 180

/** Turns a world vector into view space (yaw, then pitch, then roll); z grows toward the viewer. */
export function rotate(v: Vec3, cam: Camera): Vec3 {
    return rotator(cam)(v)
}

/** `rotate` for one camera, with its sines and cosines worked out once (a mesh has many points). */
function rotator(cam: Camera): (v: Vec3) => Vec3 {
    const cy = Math.cos(cam.yaw * RAD)
    const sy = Math.sin(cam.yaw * RAD)
    const cp = Math.cos(cam.pitch * RAD)
    const sp = Math.sin(cam.pitch * RAD)
    const cr = Math.cos(cam.roll * RAD)
    const sr = Math.sin(cam.roll * RAD)
    return ([x, y, z]) => {
        const x1 = x * cy + z * sy
        const z1 = -x * sy + z * cy
        const y2 = y * cp - z1 * sp
        const z2 = y * sp + z1 * cp
        return [x1 * cr - y2 * sr, x1 * sr + y2 * cr, z2]
    }
}

/** Camera distance from the origin for a perspective of 0..1 (Infinity = orthographic). */
function distance(perspective: number): number {
    return perspective > 0 ? 1.5 + 8 * (1 - Math.min(1, perspective)) : Infinity
}

/**
 * A projector for `cam` in `frame`: world point → [x, y, depth] in frame mm (y down). Depth is the view-space z,
 * so larger is nearer. Points at or behind the camera are pushed just in front of it.
 */
export function projector(cam: Camera, frame: Size): (p: Vec3) => Vec3 {
    const d = distance(cam.perspective)
    const s = (cam.scale * Math.min(frame.w, frame.h)) / 2
    const cx = frame.w / 2
    const cy = frame.h / 2
    const turn = rotator(cam)
    return (p) => {
        const [x, y, z] = turn(p)
        const k = Number.isFinite(d) ? d / Math.max(d - z, 0.05) : 1
        return [cx + x * k * s, cy - y * k * s, z]
    }
}

/**
 * Rotation-minimizing frames along a 3D path: one unit normal per point, at right angles to the tangent. Unlike
 * Frenet frames they do not flip on straight parts. On a closed path the leftover twist is spread along the path,
 * so the last frame meets the first.
 */
export function transportFrames(path: readonly Vec3[], closed: boolean): { tangents: Vec3[]; normals: Vec3[] } {
    const n = path.length
    const tangents: Vec3[] = path.map((_, i) => {
        const a = closed ? path[(i - 1 + n) % n] : path[Math.max(0, i - 1)]
        const b = closed ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)]
        return normalize(sub(b, a))
    })
    const t0 = tangents[0] ?? [1, 0, 0]
    // a start normal: the axis least parallel to the tangent, made perpendicular
    const axis: Vec3 = Math.abs(t0[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    let nrm = normalize(sub(axis, mul(t0, dot(axis, t0))))
    const normals: Vec3[] = []
    for (let i = 0; i < n; i++) {
        const t = tangents[i]
        const projected = sub(nrm, mul(t, dot(nrm, t)))
        nrm = length3(projected) > 1e-9 ? normalize(projected) : normalize(cross(cross(t, nrm), t))
        normals.push(nrm)
    }
    if (closed && n > 2) {
        // carry the last normal once more to the start and measure how far it ended up turned
        const back = normalize(sub(normals[n - 1], mul(t0, dot(normals[n - 1], t0))))
        const angle = Math.atan2(dot(cross(back, normals[0]), t0), dot(back, normals[0]))
        for (let i = 0; i < n; i++) normals[i] = turn(normals[i], tangents[i], (angle * i) / n)
    }
    return { tangents, normals }
}

/** `v` turned by `angle` around the unit axis `axis` (`v` at right angles to it). */
function turn(v: Vec3, axis: Vec3, angle: number): Vec3 {
    return add(mul(v, Math.cos(angle)), mul(cross(axis, v), Math.sin(angle)))
}

/**
 * A quad of a mesh. Corners: p0 → p1 runs "across" (around a tube, across a strip), p1 → p2 and p3 → p0 run along
 * the path. `normal` is cross(p1 − p0, p3 − p0), pointing out of a tube. `u` is the position along the path
 * (0..1), `v` the position across.
 */
export interface Quad {
    p: [Vec3, Vec3, Vec3, Vec3]
    normal: Vec3
    u: number
    v: number
}

/** A projected quad: closed outline in frame mm, mean depth (larger = nearer), view-space normal. */
export interface Face {
    /** Closed flat outline [x0, y0, ..., x3, y3, x0, y0]. */
    pts: number[]
    depth: number
    /** Unit normal in view space (z toward the viewer). */
    normal: Vec3
    /** The front side (the side `normal` points to) faces the viewer. */
    front: boolean
    /** Index of the quad in the input list. */
    index: number
}

/** Projects quads, drops back faces when `cull`, and sorts them far → near (the order to paint and to occlude). */
export function projectFaces(quads: readonly Quad[], cam: Camera, frame: Size, cull = false): Face[] {
    const project = projector(cam, frame)
    const turn = rotator(cam)
    const out: Face[] = []
    quads.forEach((q, index) => {
        const s0 = project(q.p[0])
        const s1 = project(q.p[1])
        const s2 = project(q.p[2])
        const s3 = project(q.p[3])
        const pts = [s0[0], s0[1], s1[0], s1[1], s2[0], s2[1], s3[0], s3[1], s0[0], s0[1]]
        let area = 0
        for (let i = 0; i < 8; i += 2) area += pts[i] * pts[i + 3] - pts[i + 2] * pts[i + 1]
        // with y down, a normal toward the viewer winds the outline with negative area
        const front = area < 0
        if (cull && !front) return
        const depth = (s0[2] + s1[2] + s2[2] + s3[2]) / 4
        out.push({ pts, depth, normal: turn(q.normal), front, index })
    })
    return out.sort((a, b) => a.depth - b.depth)
}

/** Lambert light (0..1) for a view-space normal; two-sided: the side toward the viewer is lit. */
export function lambert(normal: Vec3, lightYaw: number, lightPitch: number): number {
    const n = normal[2] < 0 ? mul(normal, -1) : normal
    const cp = Math.cos(lightPitch * RAD)
    const light: Vec3 = [cp * Math.sin(lightYaw * RAD), Math.sin(lightPitch * RAD), cp * Math.cos(lightYaw * RAD)]
    return Math.max(0, dot(n, light))
}

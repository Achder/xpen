import { mapPoints } from '@xpen/vector/geometry'
import type { Paint, Size, Style, VectorTarget } from '@xpen/vector/types'
import type { CanvasGesture, ParamSchema, ParamValue, Tool } from './define'
import { defineNode } from './graph/types'

const section = 'Position'

/** Params that scale, move and turn the whole drawing (see `withPlacement`). Keys must not clash with a tool's own params. */
export const placementParams = {
    placeRotation: {
        kind: 'number',
        label: 'Rotate',
        section,
        unit: '°',
        control: 'dial',
        min: -180,
        max: 180,
        default: 0,
        step: 0.5,
        reset: 0,
        hint: 'Turns the whole drawing around the center of the frame.',
    },
    placeScale: {
        kind: 'number',
        label: 'Overall Scale',
        section,
        unit: '%',
        min: 10,
        max: 400,
        default: 100,
        step: 1,
        reset: 100,
        visual: 'size',
        hint: 'Makes the whole drawing bigger or smaller around the center of the frame. Line widths stay the same.',
    },
    placeX: {
        kind: 'number',
        label: 'Move Right',
        section,
        unit: 'mm',
        min: -420,
        max: 420,
        default: 0,
        step: 0.5,
        reset: 0,
        visual: 'offset',
        hint: 'Moves the whole drawing right (or left, below zero). Lines past the frame are cut off.',
    },
    placeY: {
        kind: 'number',
        label: 'Move Down',
        section,
        unit: 'mm',
        min: -420,
        max: 420,
        default: 0,
        step: 0.5,
        reset: 0,
        visual: 'offset',
        hint: 'Moves the whole drawing down (or up, below zero). Lines past the frame are cut off.',
    },
} satisfies ParamSchema

export const PLACEMENT_KEYS: readonly string[] = Object.keys(placementParams)

/** `[a, b, c, d, e, f]`: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Affine = readonly [number, number, number, number, number, number]

/** The scale-turn-and-move for these values in this frame, or null when it changes nothing. */
export function placementMatrix(p: Record<string, ParamValue>, frame: Size): Affine | null {
    const deg = Number(p.placeRotation) || 0
    const k = (Number(p.placeScale) || 100) / 100
    const dx = Number(p.placeX) || 0
    const dy = Number(p.placeY) || 0
    if (deg === 0 && k === 1 && dx === 0 && dy === 0) return null
    const rad = (deg * Math.PI) / 180
    const cos = k * Math.cos(rad)
    const sin = k * Math.sin(rad)
    // Scale and turn clockwise on screen (y down) around the frame center, then move.
    const cx = frame.w / 2
    const cy = frame.h / 2
    return [cos, sin, -sin, cos, cx - cos * cx + sin * cy + dx, cy - sin * cx - cos * cy + dy]
}

const apply = (m: Affine, x: number, y: number): [number, number] => [
    m[0] * x + m[2] * y + m[4],
    m[1] * x + m[3] * y + m[5],
]

/** The angle (°) the matrix turns by. */
const angleOf = (m: Affine) => (Math.atan2(m[1], m[0]) * 180) / Math.PI

function mapPaint(paint: Paint | undefined, m: Affine): Paint | undefined {
    if (typeof paint !== 'object') return paint
    const [x1, y1] = apply(m, paint.x1, paint.y1)
    const [x2, y2] = apply(m, paint.x2, paint.y2)
    return { ...paint, x1, y1, x2, y2 }
}

function mapLine(line: ArrayLike<number>, m: Affine): Float64Array {
    const out = new Float64Array(line.length)
    for (let i = 0; i + 1 < line.length; i += 2) {
        out[i] = m[0] * line[i] + m[2] * line[i + 1] + m[4]
        out[i + 1] = m[1] * line[i] + m[3] * line[i + 1] + m[5]
    }
    return out
}

/** A target that scales, turns and moves everything drawn on it by `m` (gradients too; line widths stay). */
export function transformTarget(target: VectorTarget, m: Affine): VectorTarget {
    const turn = angleOf(m)
    const k = Math.hypot(m[0], m[1])
    const style = (s: Style): Style =>
        typeof s.fill === 'object' || typeof s.stroke === 'object'
            ? { ...s, fill: mapPaint(s.fill, m), stroke: mapPaint(s.stroke, m) }
            : s
    return {
        rect: (x, y, w, h, s) =>
            turn === 0
                ? target.rect(k * x + m[4], k * y + m[5], k * w, k * h, style(s))
                : target.path([mapLine([x, y, x + w, y, x + w, y + h, x, y + h], m)], true, style(s)),
        ellipse: (cx, cy, rx, ry, rotation, s) => {
            const [x, y] = apply(m, cx, cy)
            target.ellipse(x, y, k * rx, k * ry, rotation + turn, style(s))
        },
        path: (polylines, closed, s) =>
            target.path(
                polylines.map((line) => mapLine(line, m)),
                closed,
                style(s)
            ),
        text: (content, x, y, rotation, font, s) => {
            const [tx, ty] = apply(m, x, y)
            target.text(content, tx, ty, rotation + turn, k === 1 ? font : { ...font, size: font.size * k }, style(s))
        },
        composite: target.composite ? (op) => target.composite!(op) : undefined,
    }
}

/** Gestures that follow the art: their centers (the frame center when absent) move like the art. */
function placeGestures(p: Record<string, ParamValue>, frame: Size, gestures: CanvasGesture[]): CanvasGesture[] {
    const m = placementMatrix(p, frame)
    return gestures.map((g) => {
        if (!m || g.kind === 'drag') return g
        const c = g.center ?? { x: frame.w / 2, y: frame.h / 2 }
        const [x, y] = apply(m, c.x, c.y)
        return { ...g, center: { x, y } }
    })
}

/**
 * The tool with the Position params added: line art and the color drawing are scaled and turned around the frame
 * center and moved. At the defaults nothing changes (the same line art, bit for bit). The tool's preview controls follow the art.
 */
export function withPlacement(tool: Tool<any, any>): Tool<any, any> {
    for (const key of PLACEMENT_KEYS) {
        if (Object.hasOwn(tool.params, key)) throw new Error(`${tool.id}: param "${key}" clashes with the position`)
    }
    const { color, canvas } = tool
    return {
        ...tool,
        params: { ...tool.params, ...placementParams },
        lineArt: (p, ctx, data) => {
            const art = tool.lineArt(p, ctx, data)
            const m = placementMatrix(p, ctx.frame)
            return m ? mapPoints(art, (x, y) => apply(m, x, y)) : art
        },
        color: color
            ? (target, p, ctx, data) => {
                  const m = placementMatrix(p, ctx.frame)
                  color(m ? transformTarget(target, m) : target, p, ctx, data)
              }
            : undefined,
        canvas: canvas ? (p, frame, data) => placeGestures(p, frame, canvas(p, frame, data)) : undefined,
    }
}

/** Scales and turns its input around the frame center and moves it. At the defaults the art is the same array. */
export const positionNode = defineNode({
    type: 'position',
    name: 'Position',
    category: 'modify',
    inputs: [{ key: 'art', label: 'Art', type: 'art' }],
    output: 'art',
    params: placementParams,
    fixedInCopies: true,
    lineArt: (p, { frame }, inputs) => {
        const m = placementMatrix(p, frame)
        return m ? mapPoints(inputs.art, (x, y) => apply(m, x, y)) : inputs.art
    },
    color: (target, p, { frame }, inputs) => {
        const m = placementMatrix(p, frame)
        inputs.art(m ? transformTarget(target, m) : target)
    },
    mapGestures: placeGestures,
})

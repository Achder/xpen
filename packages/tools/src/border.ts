import { LINE_ART_STROKE_MM } from '@xpen/vector/line-art-svg'
import { mapPoints } from '@xpen/vector/geometry'
import type { Paint, Size, Style, VectorTarget } from '@xpen/vector/types'
import type { ParamSchema, ParamValue, ParamValues, Tool, ToolContext } from './define'

const section = 'Border'

/** True when the tool's own multi-pen params apply (pen mode "multi"). */
export const isMulti = (p: Record<string, ParamValue>) => p.penMode === 'multi'

/** The `pens` param of tools that spread a pen list across their items (rows, rings, layers, copies). */
export const penListParam = (hint: string) =>
    ({
        kind: 'penList',
        label: 'Pens',
        section: 'Pens',
        default: [1, 2, 3, 4],
        hint,
        visibleWhen: isMulti,
    }) as const

/** Params every studio tool gets (see `withBorder`). Keys must not clash with a tool's own params. */
export const borderParams = {
    penMode: {
        kind: 'select',
        label: 'Pen Mode',
        section: 'Pens',
        options: [
            { value: 'single', label: 'Single' },
            { value: 'multi', label: 'Multi' },
        ],
        default: 'single',
        hint: 'Single draws everything with one pen. Multi lets the tool use several pens.',
    },
    pen: {
        kind: 'pen',
        label: 'Pen',
        section: 'Pens',
        default: 1,
        hint: 'The pen that draws every line.',
        visibleWhen: (p) => p.penMode === 'single',
    },
    borderPen: {
        kind: 'pen',
        label: 'Border Pen',
        section: 'Pens',
        default: 1,
        hint: 'The pen that draws the border.',
        visibleWhen: (p) => p.border === true && p.penMode === 'multi',
    },
    border: {
        kind: 'toggle',
        label: 'Draw Border',
        section,
        default: false,
        hint: 'Draws a rectangle around the art.',
    },
    borderInset: {
        kind: 'number',
        label: 'Inset (mm)',
        section,
        min: 0,
        max: 50,
        default: 5,
        step: 0.5,
        reset: 5,
        visual: 'margin',
        hint: 'The space between the sheet edge and the border. The art fits inside.',
        visibleWhen: (p) => p.border === true,
    },
    borderColor: {
        kind: 'color',
        label: 'Border Color',
        section,
        only: 'color',
        default: '#1d1d1f',
        hint: 'The color of the border line.',
        visibleWhen: (p) => p.border === true,
    },
} satisfies ParamSchema

type BorderValues = ParamValues<typeof borderParams>

/** The inset in use: at most a quarter of the short side, so the art keeps at least half the frame. */
function insetOf(frame: Size, p: BorderValues): number {
    return p.border ? Math.min(p.borderInset, Math.min(frame.w, frame.h) / 4) : 0
}

/** The closed border rectangle in frame-local mm: the edge of the inner frame the art is drawn in. */
export function borderPoints(frame: Size, inset: number): number[] {
    const x1 = frame.w - inset
    const y1 = frame.h - inset
    return [inset, inset, x1, inset, x1, y1, inset, y1, inset, inset]
}

function innerCtx(ctx: ToolContext, inset: number): ToolContext {
    return { frame: { w: ctx.frame.w - 2 * inset, h: ctx.frame.h - 2 * inset } }
}

function offsetPaint(paint: Paint | undefined, d: number): Paint | undefined {
    if (typeof paint !== 'object') return paint
    return { ...paint, x1: paint.x1 + d, y1: paint.y1 + d, x2: paint.x2 + d, y2: paint.y2 + d }
}

/** A target that moves everything drawn on it by `d` mm right and down (gradients too). */
function offsetTarget(target: VectorTarget, d: number): VectorTarget {
    const style = (s: Style): Style =>
        typeof s.fill === 'object' || typeof s.stroke === 'object'
            ? { ...s, fill: offsetPaint(s.fill, d), stroke: offsetPaint(s.stroke, d) }
            : s
    return {
        rect: (x, y, w, h, s) => target.rect(x + d, y + d, w, h, style(s)),
        ellipse: (cx, cy, rx, ry, rotation, s) => target.ellipse(cx + d, cy + d, rx, ry, rotation, style(s)),
        path: (polylines, closed, s) =>
            target.path(
                polylines.map((line) => {
                    const out = new Float64Array(line.length)
                    for (let i = 0; i < line.length; i++) out[i] = line[i] + d
                    return out
                }),
                closed,
                style(s)
            ),
        text: (content, x, y, rotation, font, s) => target.text(content, x + d, y + d, rotation, font, style(s)),
    }
}

/**
 * The tool with the border params added. When on, the tool draws in the frame shrunk by the inset, and line art and
 * color mode both draw a rectangle on the edge of that inner frame, so the art ends at the border.
 */
export function withBorder(tool: Tool<any, any>): Tool<any, any> {
    for (const key of Object.keys(borderParams)) {
        if (Object.hasOwn(tool.params, key)) throw new Error(`${tool.id}: param "${key}" clashes with the border`)
    }
    const { prepare, color, canvas } = tool
    return {
        ...tool,
        params: { ...tool.params, ...borderParams },
        // Art that a tool draws past its frame stops at the border.
        clipRect: (p, frame) => {
            const inset = insetOf(frame, p as BorderValues)
            return (p as BorderValues).border
                ? { x: inset, y: inset, w: frame.w - 2 * inset, h: frame.h - 2 * inset }
                : null
        },
        // The inner frame depends on the border, so a prepare that reads the frame also reads the border params.
        prepareDeps:
            prepare && tool.prepareUsesFrame
                ? [...(tool.prepareDeps ?? []), 'border', 'borderInset']
                : tool.prepareDeps,
        // The tool's gestures live in the inner frame: centers move with the inset.
        canvas: canvas
            ? (p, frame, data) => {
                  const inset = insetOf(frame, p as BorderValues)
                  const inner = { w: frame.w - 2 * inset, h: frame.h - 2 * inset }
                  return canvas(p, inner, data).map((g) =>
                      g.kind !== 'drag' && g.center
                          ? { ...g, center: { x: g.center.x + inset, y: g.center.y + inset } }
                          : g
                  )
              }
            : undefined,
        prepare: prepare ? (p, ctx) => prepare(p, innerCtx(ctx, insetOf(ctx.frame, p as BorderValues))) : undefined,
        lineArt: (p, ctx, data) => {
            const inset = insetOf(ctx.frame, p as BorderValues)
            const b = p as BorderValues
            const art = tool.lineArt(p, innerCtx(ctx, inset), data)
            const single = b.penMode === 'single'
            const penned = single ? art.map((l) => (l.pen === b.pen ? l : { ...l, pen: b.pen })) : art
            if (!b.border) return penned
            const moved = mapPoints(penned, (x, y) => [x + inset, y + inset])
            return [...moved, { pen: single ? b.pen : b.borderPen, points: borderPoints(ctx.frame, inset) }]
        },
        color: color
            ? (target, p, ctx, data) => {
                  const b = p as BorderValues
                  const inset = insetOf(ctx.frame, b)
                  if (!b.border) return color(target, p, ctx, data)
                  color(offsetTarget(target, inset), p, innerCtx(ctx, inset), data)
                  target.path([borderPoints(ctx.frame, inset)], false, {
                      stroke: b.borderColor,
                      strokeWidth: LINE_ART_STROKE_MM,
                  })
              }
            : undefined,
    }
}

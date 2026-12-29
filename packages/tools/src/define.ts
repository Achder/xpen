import type { Geometry, Rect } from '@xpen/vector/geometry'
import type { Size, VectorTarget } from '@xpen/vector/types'
import type { GraphStructure } from './graph/types'

export type Mode = 'color' | 'lineArt'

export interface ImportFile {
    name: string
    text: string
}
/** A draggable ball, in frame-width units: x 0..1 spans the frame width and y is measured the same way from the top. */
export interface Handle {
    x: number
    y: number
    radius: number
}
/** A position in the frame: x and y are fractions of the frame width and height (0..1, from the top left). */
export interface Point {
    x: number
    y: number
}
/** A decoded raster image: RGBA pixels, `width * height * 4` long. `id` identifies the source file and size. */
export interface ImageValue {
    id: string
    name: string
    width: number
    height: number
    pixels: Uint8ClampedArray
}

export function isImageValue(v: unknown): v is ImageValue {
    if (typeof v !== 'object' || v === null) return false
    const o = v as Record<string, unknown>
    return (
        typeof o.id === 'string' &&
        typeof o.name === 'string' &&
        typeof o.width === 'number' &&
        typeof o.height === 'number' &&
        o.pixels instanceof Uint8ClampedArray &&
        o.pixels.length === o.width * o.height * 4
    )
}

export type ParamValue =
    | number
    | string
    | boolean
    | string[]
    | Handle[]
    | Point
    | ImportFile
    | ImageValue
    | number[]
    | Record<string, number>
    | null

interface Base {
    label: string
    section?: string
    /**
     * The param's control shows only in this mode. A contract for `'color'`: line art must not read the param, because
     * the preview keeps the line art when such a param changes (`color-only.test.ts` checks it).
     */
    only?: Mode
    visibleWhen?: (p: Record<string, ParamValue>) => boolean
    /** One short sentence: what the param does to the art. The panel shows it when the control is hovered or focused. */
    hint?: string
}

export type ParamSpec =
    | (Base & {
          kind: 'number'
          min: number
          max: number
          step: number
          /** The value is kept as it is inside `min` and `max`: `step` is only for the controls. */
          exact?: true
          default: number
          reset?: number
          /**
           * The ends of the slider where they are not `min` and `max`: a number, or the key of another number param. Such
           * a param must do nothing else: its value starts no new calculation. An offset copy moves the value by a part
           * of the slider (see `sliderRange`).
           */
          slider?: { min: number | string; max: number | string }
          /** Shown after the value, e.g. '°', 'mm' or '%'. */
          unit?: string
          /**
           * How the panel draws the param. 'dial': an angle knob (one turn is 360 when `unit` is '°', else max - min).
           * 'steps': one bar per value, for small integer ranges. Default: a slider, or 'steps' for an integer range of
           * at most 16 values.
           */
          control?: 'slider' | 'dial' | 'steps'
          /** Color param keys painted on the control: a dial shows their linear gradient at its angle; a slider (an opacity) fades to the first. */
          tint?: readonly string[]
          /**
           * Draw this param (yaw) and the number param `pair.y` (pitch) as one lit ball that the user turns: a light or
           * view direction. `pair.y` gets no control of its own.
           */
          pair?: { y: string; label: string; control: 'sphere' }
          /** A small live drawing above the control that shows what the value does (see `Visual`). */
          visual?: Visual
      })
    | (Base & { kind: 'color'; default: string })
    | (Base & {
          kind: 'select'
          /** `glyph`: a small drawing of the option; options with glyphs show as a row of drawn choices. */
          options: readonly { value: string; label: string; glyph?: Glyph }[]
          default: string
      })
    | (Base & {
          kind: 'text'
          default: string
          maxLength?: number
          /** A text area: Enter adds a line. */ multiline?: boolean
          /** The value changes on Enter or on leaving the field, not at each key. */ commit?: true
      })
    | (Base & { kind: 'toggle'; default: boolean })
    | (Base & { kind: 'seed'; default: number })
    | (Base & { kind: 'file'; accept: readonly string[] })
    | (Base & { kind: 'image' })
    | (Base & {
          kind: 'checklist'
          default: readonly string[]
          /** The list holds the shown options; default: the hidden ones. */ lists?: 'shown'
      })
    | (Base & { kind: 'handles'; default: readonly Handle[]; maxCount: number })
    /** A dot the user drags on the sheet. */
    | (Base & { kind: 'point'; default: Readonly<Point> })
    /** A plotter pen slot, 1..8. */
    | (Base & { kind: 'pen'; default: number })
    /** One or more pen slots, spread across the items of the drawing. */
    | (Base & { kind: 'penList'; default: readonly number[] })
    /** A pen slot per layer id; the default is empty. */
    | (Base & { kind: 'penMap' })

/**
 * What the drawing above a number control shows as the value grows ("signed": a negative value mirrors it).
 * frequency: a wave with more cycles. amplitude (signed): a taller wave. phase: a wave that slides sideways.
 * count: more evenly spaced ticks. spacing: parallel lines further apart. stroke: one thicker line. size: a bigger
 * circle. noise: a curve with finer, rougher detail. detail: a curve drawn with more segments (smoother).
 * taper (signed): a band that narrows toward one end. bend (signed): a line that curves. twist (signed): a ribbon
 * with more turns. skew (signed): a box that slants. offset (signed): a dot that moves away from the centre.
 * margin: a box inset further from the edges. sharpness: a bump from round to pointed. perspective: a floor grid
 * that converges more. warp: grid lines that bend more. softness: an edge from hard to blurred. polygon: a shape
 * with that many sides (integers). stretch (signed): a circle that gets wider (or taller). hatch (dials only): the dial face shows lines at the angle.
 */
export type Visual =
    | 'frequency'
    | 'amplitude'
    | 'phase'
    | 'count'
    | 'spacing'
    | 'stroke'
    | 'size'
    | 'noise'
    | 'detail'
    | 'taper'
    | 'bend'
    | 'twist'
    | 'skew'
    | 'offset'
    | 'margin'
    | 'sharpness'
    | 'perspective'
    | 'warp'
    | 'softness'
    | 'polygon'
    | 'stretch'
    | 'hatch'

/** Drawings for select options (`options[].glyph`). */
export const GLYPHS = [
    // Waveforms
    'sine',
    'triangle',
    'square',
    'saw',
    'hills',
    'zigzag',
    'scallop',
    // Outlines
    'ellipse',
    'polygon',
    'star',
    'squircle',
    'heart',
    // Lines and decorations
    'none',
    'line',
    'double',
    'wave',
    'dots',
    'diamond',
    'box',
    'doubleBox',
    'brackets',
    // Line directions on a surface
    'rows',
    'columns',
    'grid',
    'rings',
    'lengthwise',
    'both',
    // Noise styles
    'smooth',
    'ridged',
    'billow',
    'stepped',
    // Fill styles
    'outline',
    'hatch',
    'cross',
    'hatchOnly',
    // Curves
    'torus',
    'lissajous',
    // Placement and text alignment
    'fit',
    'actual',
    'scale',
    'alignLeft',
    'alignCenter',
    'alignRight',
] as const
export type Glyph = (typeof GLYPHS)[number]

export type ParamSchema = Record<string, ParamSpec>
export type NumberSpec = Extract<ParamSpec, { kind: 'number' }>

type ValueOf<P extends ParamSpec> = P extends { kind: 'number' | 'seed' }
    ? number
    : P extends { kind: 'color' | 'select' | 'text' }
      ? string
      : P extends { kind: 'toggle' }
        ? boolean
        : P extends { kind: 'file' }
          ? ImportFile | null
          : P extends { kind: 'image' }
            ? ImageValue | null
            : P extends { kind: 'checklist' }
              ? string[]
              : P extends { kind: 'handles' }
                ? Handle[]
                : P extends { kind: 'point' }
                  ? Point
                  : P extends { kind: 'pen' }
                    ? number
                    : P extends { kind: 'penList' }
                      ? number[]
                      : P extends { kind: 'penMap' }
                        ? Record<string, number>
                        : never

export type ParamValues<S extends ParamSchema> = { [K in keyof S]: ValueOf<S[K]> }

/**
 * A message under the tool's controls: plain text is a hint; `tone: 'error'` is a problem to fix (e.g. an unreadable
 * file). `retry`: preparing the same params again may fix it (a failed load), so the app offers that.
 */
export type ToolMessage = string | { text: string; tone: 'error'; retry?: true }

export interface ToolContext {
    frame: Size
    /** How the nodes after this one scale (a factor) and turn (degrees) the art; absent when none does. */
    placement?: Placement
    /** How the nodes after this one scale the points (a factor); absent when none does. */
    pointScale?: number
}

export interface Placement {
    scale: number
    rotation: number
}

/** A number param that a preview gesture sets: `per` is its change for one frame-local mm of pointer travel. */
export interface GestureAxis {
    key: string
    per: number
    /** Angles that go around: the value wraps inside [min, max) in place of stopping at the ends. */
    wrap?: boolean
}

/**
 * A control drawn on the preview that sets number params (display-only, like panel metadata). Points are in
 * frame-local mm; an absent center is the frame center.
 * drag: drag the art; the x and y axes follow the pointer (move, pan or turn a 3D view).
 * rotate: a knob on a ring; `sign` 1 when a larger value turns the art clockwise on screen, -1 when counterclockwise.
 * scale: a knob dragged to or from the center; the value grows with the distance (`log`: by its base-2 log, a zoom).
 */
export type CanvasGesture =
    | { kind: 'drag'; label: string; x?: GestureAxis; y?: GestureAxis }
    | { kind: 'rotate'; label: string; key: string; sign: 1 | -1; wrap?: boolean; center?: { x: number; y: number } }
    | { kind: 'scale'; label: string; key: string; log?: boolean; center?: { x: number; y: number } }

export interface Tool<S extends ParamSchema = ParamSchema, D = unknown> {
    id: string
    name: string
    params: S
    /** Run prepare in the tool worker. */
    worker?: boolean
    /** Params prepare reads; absent means none. */
    prepareDeps?: readonly (keyof S & string)[]
    prepareUsesFrame?: boolean
    /** Clip line art to the frame before plotting; absent means true. Import opts out so oversized art is never cut silently. */
    clipToFrame?: boolean
    /** Frame-local mm rect line art and the color drawing are clipped to in place of the whole frame; null: the frame. */
    clipRect?: (p: ParamValues<S>, frame: Size) => Rect | null
    /**
     * The color preview may draw through the WebGL2 target (`@xpen/vector` gl-target): for tools that draw many small
     * one-ring fills and solid strokes. A drawing it does not support falls back to Canvas 2D; Export is unchanged.
     */
    gpuPreview?: boolean
    /** Result must be structured-cloneable. */
    prepare?: (p: ParamValues<S>, ctx: ToolContext) => D | Promise<D>
    color?: (target: VectorTarget, p: ParamValues<S>, ctx: ToolContext, data: D) => void
    lineArt: (p: ParamValues<S>, ctx: ToolContext, data: D) => Geometry
    messages?: (p: ParamValues<S>, data: D) => ToolMessage[]
    dynamicOptions?: (data: D) => Record<string, { value: string; label: string; defaultPen?: number }[]>
    /** The controls on the preview, for these values and frame; `data` is absent until prepared. */
    canvas?: (p: ParamValues<S>, frame: Size, data: D | undefined) => CanvasGesture[]
    /** Set on a compiled graph: what a worker needs to build the same tool. */
    structure?: GraphStructure
    /** Set on a compiled graph: the values with the numbers of its wires (see `CompiledTool`). */
    resolve?(P: Record<string, ParamValue>): Record<string, ParamValue>
    /** Params an offset copy never changes. */
    fixedInCopies?: ReadonlySet<string>
}

export function defineTool<const S extends ParamSchema, D = undefined>(tool: Tool<S, D>): Tool<S, D> {
    return tool
}

export function modesOf(tool: Tool<any, any>): Mode[] {
    return tool.color ? ['color', 'lineArt'] : ['lineArt']
}

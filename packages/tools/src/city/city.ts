import type { Size } from '@xpen/vector/types'
import { colorParams, colorRamp } from '../color/mix'
import type { NumberSpec, ParamValue, ParamValues, ToolMessage } from '../define'
import { isMulti } from '../border'
import { defineNode, type ShapeLines, type ShapePaints } from '../graph/types'
import { kindPensNode } from '../nodes/kind-pens'
import { shapeGeometry } from '../nodes/ramp-colours'
import { packLines, unpackLines, type PackedLines } from '../occlude'
import { contours, cutByMask, smooth, type Field } from './contours'
import { makeView, MAX_TILES, metersPerWorld, tilesFor, viewToWorld, worldToView, type View } from './geo'
import { cityIo, TERRAIN_SIZE, type CityIo, type CityTile } from './io'
import { heightAt, rasterize, type HeightGrid, type Shape } from './raster'

const view = 'View'
const streetsSection = 'Streets'
const pensSection = 'Pens'
const terrain = 'Terrain'
const colors = 'Colors'

const num = <const M extends Partial<NumberSpec> = {}>(
    label: string,
    section: string,
    min: number,
    max: number,
    def: number,
    step: number,
    more: M = {} as M
) => ({ kind: 'number', label, section, min, max, default: def, step, ...more }) as const
const toggle = (label: string, section: string, def: boolean) =>
    ({ kind: 'toggle', label, section, default: def }) as const
const color = (label: string, def: string) =>
    ({ kind: 'color', label, section: colors, only: 'color', default: def }) as const

/** The params of the City tool, in panel order: the template takes their order, defaults, resets, hints and rules. */
export const citySheet = {
    address: {
        kind: 'text',
        label: 'Address',
        section: view,
        default: '',
        maxLength: 200,
        hint: 'The place to map. Press Enter to search. The address goes to photon.komoot.io.',
        commit: true,
    },
    zoom: num('Zoom', view, 14, 19, 16, 0.01, {
        hint: 'How close the map is. Higher shows a smaller area in more detail.',
    }),
    panX: num('x - Pan', view, -2000, 2000, 0, 1, {
        visual: 'offset',
        reset: 0,
        unit: 'm',
        hint: 'Moves the view left or right across the map, in meters.',
    }),
    panY: num('y - Pan', view, -2000, 2000, 0, 1, {
        visual: 'offset',
        reset: 0,
        unit: 'm',
        hint: 'Moves the view up or down across the map, in meters.',
    }),
    rotation: num('Rotation', view, -180, 180, 0, 0.1, {
        reset: 0,
        control: 'dial',
        unit: '°',
        hint: 'Turns the map around its center.',
    }),
    showBuildings: { ...toggle('Buildings', view, true), hint: 'Draws the outlines of the buildings.' },

    showStreets: { ...toggle('Streets', streetsSection, true), hint: 'Draws the streets as outlined areas.' },
    streetClasses: {
        kind: 'checklist',
        label: 'Street Classes',
        section: streetsSection,
        lists: 'shown',
        default: ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'],
        hint: 'Which kinds of streets, paths and rails the map shows.',
    },
    streetWidth: num('Street Width', streetsSection, 0.25, 4, 1, 0.05, {
        visual: 'stroke',
        hint: 'Makes all streets wider or narrower than their real width.',
    }),
    hatch: { ...toggle('Hatch', streetsSection, true), hint: 'Fills the streets with parallel lines.' },
    hatchSpacing: num('Hatch Spacing (mm)', streetsSection, 0.3, 5, 0.8, 0.05, {
        visual: 'spacing',
        hint: 'The distance between the fill lines in the streets.',
    }),
    hatchAngle: num('Hatch Angle', streetsSection, 0, 180, 45, 1, {
        control: 'dial',
        visual: 'hatch',
        unit: '°',
        hint: 'The direction of the fill lines in the streets.',
    }),

    showContours: { ...toggle('Contours', terrain, true), hint: 'Draws lines of equal height across the land.' },
    interval: num('Interval (m)', terrain, 0.5, 50, 2, 0.5, {
        visual: 'spacing',
        hint: 'The height step between two contour lines. Smaller gives more lines.',
    }),
    smoothing: num('Smoothing', terrain, 0, 4, 1, 1, {
        visual: 'softness',
        hint: 'How much the contour lines are smoothed. Zero keeps all detail.',
    }),
    hideUnderBuildings: {
        ...toggle('Hide under buildings & streets', terrain, true),
        hint: 'Cuts the contour lines where they cross buildings or streets.',
    },

    background: { ...color('Background', '#0d0b14'), hint: 'The color of the sheet behind the map.' },
    buildingColor: { ...color('Building Color', '#f2ede4'), hint: 'The color of the building outlines.' },
    contourColor: { ...color('Contour Color', '#ff7a45'), hint: 'The color of the contour lines.' },
    streetColor: { ...color('Street Color', '#8fa3b8'), hint: 'The color of the streets and their fill lines.' },
    strokeAlpha: num('Stroke Alpha', colors, 0, 1, 1, 0.01, {
        only: 'color',
        tint: ['buildingColor'],
        hint: 'How solid all lines are. Zero hides them.',
    }),
    strokeWidth: num('Stroke Width', colors, 0, 1, 0.2, 0.001, {
        visual: 'stroke',
        only: 'color',
        hint: 'How thick all lines are.',
    }),

    contourPen: {
        kind: 'pen',
        label: 'Contour Pen',
        section: pensSection,
        default: 1,
        hint: 'The pen that draws the contour lines.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.showContours === true,
    },
    streetPen: {
        kind: 'pen',
        label: 'Street Pen',
        section: pensSection,
        default: 1,
        hint: 'The pen that draws the street outlines.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.showStreets === true,
    },
    streetHatchPen: {
        kind: 'pen',
        label: 'Street Hatch Pen',
        section: pensSection,
        default: 1,
        hint: 'The pen that draws the fill lines in the streets.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.showStreets === true && p.hatch === true,
    },
    buildingPen: {
        kind: 'pen',
        label: 'Building Pen',
        section: pensSection,
        default: 1,
        hint: 'The pen that draws the building outlines.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && p.showBuildings === true,
    },

    // City has one plain color per layer, so there is nothing to mix
    colorSpace: { ...colorParams('oklch').colorSpace, visibleWhen: () => false },
} as const

/** The params of the map: the keys of the sheet that shape the lines, with the same specs. */
const mapParams = {
    address: citySheet.address,
    zoom: citySheet.zoom,
    panX: citySheet.panX,
    panY: citySheet.panY,
    rotation: citySheet.rotation,
    showBuildings: citySheet.showBuildings,
    showStreets: citySheet.showStreets,
    streetClasses: citySheet.streetClasses,
    streetWidth: citySheet.streetWidth,
    hatch: citySheet.hatch,
    hatchSpacing: citySheet.hatchSpacing,
    hatchAngle: citySheet.hatchAngle,
    showContours: citySheet.showContours,
    interval: citySheet.interval,
    smoothing: citySheet.smoothing,
    hideUnderBuildings: citySheet.hideUnderBuildings,
}

type P = ParamValues<typeof mapParams>

export type Status =
    | { kind: 'empty' }
    | { kind: 'ok'; buildings: number }
    | { kind: 'notFound'; address: string }
    | { kind: 'tooLarge' }
    | { kind: 'error'; message: string }

interface Data {
    outlines: PackedLines
    contours: PackedLines
    streets: PackedLines
    /** The fill lines of the streets (they plot after the street outlines). */
    streetHatch: PackedLines
    status: Status
    /** Sheet mm per map meter; 0 when no map loaded. */
    mmPerMeter: number
}

const PREPARE_DEPS = [
    'address',
    'zoom',
    'panX',
    'panY',
    'rotation',
    'showBuildings',
    'showStreets',
    'streetClasses',
    'streetWidth',
    'hatch',
    'hatchSpacing',
    'hatchAngle',
    'showContours',
    'interval',
    'smoothing',
    'hideUnderBuildings',
] as const satisfies readonly (keyof P)[]

const STREET_CLASSES = [
    { value: 'motorway', label: 'Motorway' },
    { value: 'trunk', label: 'Trunk' },
    { value: 'primary', label: 'Primary' },
    { value: 'secondary', label: 'Secondary' },
    { value: 'tertiary', label: 'Tertiary' },
    { value: 'minor', label: 'Minor' },
    { value: 'service', label: 'Service' },
    { value: 'path', label: 'Path' },
    { value: 'rail', label: 'Rail' },
]

/** Street widths in meters, before `streetWidth`. */
const STREET_WIDTH_M: Record<string, number> = {
    motorway: 24,
    trunk: 20,
    primary: 16,
    secondary: 14,
    tertiary: 12,
    minor: 8,
    service: 5,
    path: 3,
    rail: 6,
}

/** Cell size of the street and building masks, in mm. */
const MASK_MM = 0.1

/** Sets every cell of the mask within `r` cells of the segment (discs along it, so caps and joins are round). */
function stampCapsule(
    mask: Uint8Array,
    w: number,
    h: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    r: number
) {
    const len = Math.hypot(bx - ax, by - ay)
    const n = Math.max(1, Math.ceil(len / Math.max(1, r * 0.5)))
    const r2 = r * r
    for (let k = 0; k <= n; k++) {
        const cx = ax + ((bx - ax) * k) / n
        const cy = ay + ((by - ay) * k) / n
        const j0 = Math.max(0, Math.ceil(cy - r - 0.5))
        const j1 = Math.min(h - 1, Math.floor(cy + r - 0.5))
        for (let j = j0; j <= j1; j++) {
            const dy = j + 0.5 - cy
            const half = Math.sqrt(Math.max(0, r2 - dy * dy))
            const i0 = Math.max(0, Math.ceil(cx - half - 0.5))
            const i1 = Math.min(w - 1, Math.floor(cx + half - 0.5))
            if (i1 >= i0) mask.fill(1, j * w + i0, j * w + i1 + 1)
        }
    }
}

/** Parallel lines across the rect (mm). */
function hatchLines(r: Rect, spacing: number, angleDeg: number): number[][] {
    const a = (angleDeg * Math.PI) / 180
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    const cx = (r.x0 + r.x1) / 2
    const cy = (r.y0 + r.y1) / 2
    const half = Math.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2
    const out: number[][] = []
    const k = Math.floor(half / spacing)
    for (let i = -k; i <= k; i++) {
        const ox = cx - dy * i * spacing
        const oy = cy + dx * i * spacing
        out.push(...clipPolyline(r, [ox - dx * half, oy - dy * half, ox + dx * half, oy + dy * half]))
    }
    return out
}

/** Terrain grid columns; rows follow the aspect of the drawing area. */
const TERRAIN_W = 256
/** The building mask is this much finer than the terrain grid. */
const MASK_SCALE = 2
/** Mask sampling step along a contour, in terrain grid units. */
const MASK_STEP = 0.5

interface Rect {
    x0: number
    y0: number
    x1: number
    y1: number
}

/** Liang-Barsky: the part of segment a-b inside the rect, or null. */
function clipSegment(r: Rect, ax: number, ay: number, bx: number, by: number): number[] | null {
    const dx = bx - ax
    const dy = by - ay
    let t0 = 0
    let t1 = 1
    for (const [pk, qk] of [
        [-dx, ax - r.x0],
        [dx, r.x1 - ax],
        [-dy, ay - r.y0],
        [dy, r.y1 - ay],
    ]) {
        if (pk === 0) {
            if (qk < 0) return null
        } else {
            const t = qk / pk
            if (pk < 0) {
                if (t > t1) return null
                t0 = Math.max(t0, t)
            } else {
                if (t < t0) return null
                t1 = Math.min(t1, t)
            }
        }
    }
    const s = [ax + t0 * dx, ay + t0 * dy, ax + t1 * dx, ay + t1 * dy]
    return Math.hypot(s[2] - s[0], s[3] - s[1]) < 1e-9 ? null : s
}

/** The parts of a polyline inside the rect. */
function clipPolyline(r: Rect, line: readonly number[]): number[][] {
    const out: number[][] = []
    let cur: number[] | null = null
    for (let i = 0; i + 3 < line.length; i += 2) {
        const s = clipSegment(r, line[i], line[i + 1], line[i + 2], line[i + 3])
        if (!s) {
            cur = null
            continue
        }
        if (cur && cur[cur.length - 2] === s[0] && cur[cur.length - 1] === s[1]) cur.push(s[2], s[3])
        else out.push((cur = [...s]))
    }
    return out
}

const ON_EDGE = 1e-12

/** Splits a polyline where a segment lies on the boundary of the rect: those are the tile's artificial edges. */
function dropOnBoundary(r: Rect, line: readonly number[]): number[][] {
    const out: number[][] = []
    let cur: number[] | null = null
    const near = (a: number, b: number) => Math.abs(a - b) <= ON_EDGE
    for (let i = 0; i + 3 < line.length; i += 2) {
        const [ax, ay, bx, by] = [line[i], line[i + 1], line[i + 2], line[i + 3]]
        const onEdge =
            (near(ax, bx) && (near(ax, r.x0) || near(ax, r.x1))) || (near(ay, by) && (near(ay, r.y0) || near(ay, r.y1)))
        if (onEdge) {
            cur = null
            continue
        }
        if (cur) cur.push(bx, by)
        else out.push((cur = [ax, ay, bx, by]))
    }
    return out
}

/** Terrain heights on a w x h grid over the view, bilinear from the z14 tile pixels. Throws when a tile is missing. */
function sampleTerrain(v: View, tiles: Map<string, Float32Array>, w: number, h: number): Field {
    const n = 2 ** 14
    const last = TERRAIN_SIZE - 1
    const values = new Float32Array(w * h)
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            const world = viewToWorld(v, i / (w - 1), j / (h - 1))
            const tx = Math.floor(world.x * n)
            const ty = Math.floor(world.y * n)
            const tile = tiles.get(`${tx}/${ty}`)
            if (!tile) throw new Error('Terrain tile missing')
            const px = Math.min(last, Math.max(0, (world.x * n - tx) * TERRAIN_SIZE - 0.5))
            const py = Math.min(last, Math.max(0, (world.y * n - ty) * TERRAIN_SIZE - 0.5))
            const x0 = Math.min(last - 1, Math.floor(px))
            const y0 = Math.min(last - 1, Math.floor(py))
            const fx = px - x0
            const fy = py - y0
            const a = tile[y0 * TERRAIN_SIZE + x0]
            const b = tile[y0 * TERRAIN_SIZE + x0 + 1]
            const c = tile[(y0 + 1) * TERRAIN_SIZE + x0]
            const d = tile[(y0 + 1) * TERRAIN_SIZE + x0 + 1]
            values[j * w + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
        }
    }
    return { w, h, values }
}

/** Building outlines and terrain contours in mm, clipped to the drawing area. Never throws. */
export async function loadMap(
    p: P,
    frame: Size,
    io: CityIo
): Promise<{
    outlines: number[][]
    contours: number[][]
    /** Street outlines, then the hatch lines from index `hatchFrom`. */
    streets: number[][]
    hatchFrom: number
    status: Status
    mmPerMeter: number
}> {
    const fail = (status: Status) => ({ outlines: [], contours: [], streets: [], hatchFrom: 0, status, mmPerMeter: 0 })
    const address = p.address.trim()
    if (address === '') return fail({ kind: 'empty' })
    try {
        const center = await io.geocode(address)
        if (!center) return fail({ kind: 'notFound', address })
        // the view covers the whole frame (the shared Border param gives an inset when wanted)
        const v = makeView(center, p.zoom, p.panX, p.panY, p.rotation, frame)
        const tiles = tilesFor(v)
        if (tiles.length > MAX_TILES) return fail({ kind: 'tooLarge' })
        const [loaded, heights] = await Promise.all([
            Promise.all(tiles.map((t) => io.tile(t.x, t.y))),
            Promise.all(tiles.map((t) => (p.showContours ? io.terrain(t.x, t.y) : null))),
        ])

        const inner = frame
        const left = 0
        const top = 0
        const rect: Rect = { x0: 0, y0: 0, x1: frame.w, y1: frame.h }

        // footprints in view units
        const shapes: Shape[] = []
        const outlines: number[][] = []
        let count = 0
        const segs: { line: number[]; r: number }[] = []
        const mmPerMeter = inner.w / (v.w * metersPerWorld(center.lat))
        const wanted = new Set(p.showStreets ? p.streetClasses : [])
        for (const [ti, tile] of loaded.entries()) {
            // a tile's polygons reach into a buffer outside it: each outline is drawn only inside its own tile
            const own: Rect = {
                x0: tiles[ti].x / 2 ** 14,
                y0: tiles[ti].y / 2 ** 14,
                x1: (tiles[ti].x + 1) / 2 ** 14,
                y1: (tiles[ti].y + 1) / 2 ** 14,
            }
            for (const s of tile.streets) {
                if (!wanted.has(s.cls)) continue
                for (const piece of clipPolyline(own, s.line)) {
                    const mm = new Array<number>(piece.length)
                    for (let k = 0; k < piece.length; k += 2) {
                        const { u, t } = worldToView(v, piece[k], piece[k + 1])
                        mm[k] = left + u * inner.w
                        mm[k + 1] = top + t * inner.h
                    }
                    for (const part of clipPolyline(rect, mm))
                        segs.push({ line: part, r: (STREET_WIDTH_M[s.cls] * p.streetWidth * mmPerMeter) / 2 / MASK_MM })
                }
            }
            for (const b of tile.buildings) {
                let minU = Infinity
                let maxU = -Infinity
                let minT = Infinity
                let maxT = -Infinity
                const rings = b.rings.map((ring) => {
                    const out = new Array<number>(ring.length)
                    for (let k = 0; k < ring.length; k += 2) {
                        const { u, t } = worldToView(v, ring[k], ring[k + 1])
                        out[k] = u
                        out[k + 1] = t
                        minU = Math.min(minU, u)
                        maxU = Math.max(maxU, u)
                        minT = Math.min(minT, t)
                        maxT = Math.max(maxT, t)
                    }
                    return out
                })
                if (!(maxU >= 0 && minU <= 1 && maxT >= 0 && minT <= 1)) continue
                count++
                shapes.push({ rings, height: 1 })
                if (!p.showBuildings) continue
                for (const ring of b.rings) {
                    if (ring.length < 4) continue
                    const closed = ring.slice()
                    if (closed[0] !== closed[closed.length - 2] || closed[1] !== closed[closed.length - 1]) {
                        closed.push(closed[0], closed[1])
                    }
                    for (const piece of clipPolyline(own, closed)) {
                        for (const part of dropOnBoundary(own, piece)) {
                            const mm = new Array<number>(part.length)
                            for (let k = 0; k < part.length; k += 2) {
                                const { u, t } = worldToView(v, part[k], part[k + 1])
                                mm[k] = left + u * inner.w
                                mm[k + 1] = top + t * inner.h
                            }
                            outlines.push(...clipPolyline(rect, mm))
                        }
                    }
                }
            }
        }

        // street areas on a fine mask over the inner rect; buildings cover them
        const mw = Math.max(2, Math.ceil(inner.w / MASK_MM))
        const mh = Math.max(2, Math.ceil(inner.h / MASK_MM))
        const street = new Uint8Array(mw * mh)
        for (const sg of segs) {
            for (let i = 0; i + 3 < sg.line.length; i += 2) {
                stampCapsule(
                    street,
                    mw,
                    mh,
                    (sg.line[i] - left) / MASK_MM,
                    (sg.line[i + 1] - top) / MASK_MM,
                    (sg.line[i + 2] - left) / MASK_MM,
                    (sg.line[i + 3] - top) / MASK_MM,
                    sg.r
                )
            }
        }
        const streets: number[][] = []
        let hatchFrom = 0
        if (segs.length > 0) {
            const cover = p.showBuildings ? rasterize(shapes, mw, mh).cells : null
            const values = new Float32Array(mw * mh)
            const visible = new Uint8Array(mw * mh)
            for (let i = 0; i < values.length; i++) {
                const on = street[i] === 1 && !(cover && cover[i] > 0)
                visible[i] = on ? 1 : 0
                values[i] = on ? 0.5 : -0.5
            }
            for (const l of contours({ w: mw, h: mh, values }, 1)) {
                const out = new Array<number>(l.length)
                for (let k = 0; k < l.length; k += 2) {
                    out[k] = left + (l[k] + 0.5) * MASK_MM
                    out[k + 1] = top + (l[k + 1] + 0.5) * MASK_MM
                }
                streets.push(out)
            }
            hatchFrom = streets.length
            if (p.hatch) {
                const hit = (x: number, y: number) => {
                    const i = Math.floor((x - left) / MASK_MM)
                    const j = Math.floor((y - top) / MASK_MM)
                    return i < 0 || j < 0 || i >= mw || j >= mh || visible[j * mw + i] === 0
                }
                streets.push(...cutByMask(hatchLines(rect, p.hatchSpacing, p.hatchAngle), hit, MASK_MM / 2))
            }
        }

        let lines: number[][] = []
        if (p.showContours) {
            const w = TERRAIN_W
            const h = Math.max(2, Math.round((w * inner.h) / inner.w))
            const byTile = new Map<string, Float32Array>()
            tiles.forEach((t, i) => byTile.set(`${t.x}/${t.y}`, heights[i]!))
            const field = smooth(sampleTerrain(v, byTile, w, h), Math.round(p.smoothing))
            lines = contours(field, p.interval)
            if (p.hideUnderBuildings) {
                // only what is drawn hides the contours: no footprints when buildings are off
                const mask: HeightGrid = rasterize(p.showBuildings ? shapes : [], w * MASK_SCALE, h * MASK_SCALE)
                lines = cutByMask(
                    lines,
                    (x, y) => {
                        const u = x / (w - 1)
                        const t = y / (h - 1)
                        if (heightAt(mask, u, t) > 0) return true
                        const i = Math.floor((u * inner.w) / MASK_MM)
                        const j = Math.floor((t * inner.h) / MASK_MM)
                        return i >= 0 && j >= 0 && i < mw && j < mh && street[j * mw + i] === 1
                    },
                    MASK_STEP
                )
            }
            lines = lines.map((l) => {
                const out = new Array<number>(l.length)
                for (let k = 0; k < l.length; k += 2) {
                    out[k] = left + (l[k] / (w - 1)) * inner.w
                    out[k + 1] = top + (l[k + 1] / (h - 1)) * inner.h
                }
                return out
            })
        }
        return { outlines, contours: lines, streets, hatchFrom, status: { kind: 'ok', buildings: count }, mmPerMeter }
    } catch (e) {
        return fail({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    }
}

/** Loads the map and packs it; `prepare` with an injectable `io` for tests. */
export async function prepareCity(p: P, frame: Size, io: CityIo): Promise<Data> {
    const m = await loadMap(p, frame, io)
    return {
        outlines: packLines(m.outlines),
        contours: packLines(m.contours),
        streets: packLines(m.streets.slice(0, m.hatchFrom)),
        streetHatch: packLines(m.streets.slice(m.hatchFrom)),
        status: m.status,
        mmPerMeter: m.mmPerMeter,
    }
}

/**
 * The map at an address: contours, street outlines, the fill lines of the streets and building outlines. Parts:
 * 0 contours, 1 street outlines, 2 street hatch, 3 buildings.
 */
export const cityMapNode = defineNode({
    type: 'city-map',
    name: 'City Map',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: mapParams,
    // Dragging the map moves the view the other way; pan y grows upward on the page.
    canvas: (p, _frame, data: Data | undefined) => [
        ...(data && data.mmPerMeter > 0
            ? [
                  {
                      kind: 'drag' as const,
                      label: 'Pan the map',
                      x: { key: 'panX', per: -1 / data.mmPerMeter },
                      y: { key: 'panY', per: 1 / data.mmPerMeter },
                  },
              ]
            : []),
        { kind: 'rotate', label: 'Map rotation', key: 'rotation', sign: -1 },
        { kind: 'scale', label: 'Map zoom', key: 'zoom', log: true },
    ],
    // Loading the map and cutting the contours run off the main thread.
    worker: true,
    prepareDeps: PREPARE_DEPS,
    prepareUsesFrame: true,

    prepare: (p, { frame }) => prepareCity(p, frame, cityIo),

    // the lines are unpacked at the first read
    lineArt(_p, _ctx, _inputs, data): ShapeLines {
        const { contours, streets, streetHatch, outlines } = data
        let lines: ShapeLines['lines'] | undefined
        const build = () =>
            [contours, streets, streetHatch, outlines].flatMap((packed, part) =>
                unpackLines(packed).map(({ points }) => ({ part, points }))
            )
        return {
            count: 4,
            get lines() {
                return (lines ??= build())
            },
            hides: false,
            prepared: true,
        }
    },

    // one shape for each color, the streets with their fill lines; each layer is unpacked when it is painted
    paints(_p, { frame }, _inputs, data): ShapePaints {
        const { contours, streets, streetHatch, outlines } = data
        const shape = (t: number, layers: PackedLines[]): ShapePaints['shapes'][number] => ({
            t,
            paint(target, _fill, { stroke, strokeOpacity, strokeWidth }) {
                const lines = layers.flatMap((part) => unpackLines(part).map((l) => l.points))
                if (lines.length === 0) return
                target.path(lines, false, { stroke, strokeOpacity, strokeWidth })
            },
        })
        return {
            strokeUnit: frame.w / 100,
            shapes: [shape(0, [contours]), shape(0.5, [streets, streetHatch]), shape(1, [outlines])],
        }
    },

    dynamicOptions: () => ({ streetClasses: STREET_CLASSES }),

    messages(_p, { status }) {
        switch (status.kind) {
            case 'empty':
                return ['Type an address to load the map.']
            case 'notFound':
                return [{ text: `Address not found: ${status.address}`, tone: 'error' }]
            case 'tooLarge':
                return [{ text: 'View too large, zoom in.', tone: 'error' }]
            case 'error':
                return [{ text: `Network error: ${status.message}`, tone: 'error', retry: true }]
            case 'ok':
                return [
                    'Map data © OpenStreetMap contributors (openstreetmap.org/copyright), © OpenMapTiles, OpenFreeMap. ' +
                        'Terrain: AWS Terrain Tiles (USGS and others). Add this credit when you publish or sell the map.',
                ] satisfies ToolMessage[]
        }
    },
})

// the sheet carries the rules: they read the layer switches, which are params of the map
const { visibleWhen: _contourRule, ...contourPen } = citySheet.contourPen
const { visibleWhen: _streetRule, ...streetPen } = citySheet.streetPen
const { visibleWhen: _hatchRule, ...streetHatchPen } = citySheet.streetHatchPen
const { visibleWhen: _buildingRule, ...buildingPen } = citySheet.buildingPen

/** Gives each layer of the map a pen, in part order. */
export const cityPensNode = kindPensNode(
    'city-pens',
    'City Pens',
    ['contourPen', 'streetPen', 'streetHatchPen', 'buildingPen'],
    { contourPen, streetPen, streetHatchPen, buildingPen }
)

/** Draws the lines of each layer of the map in its own color, with no fill and no background. */
export const cityColoursNode = defineNode({
    type: 'city-colours',
    name: 'City Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        buildingColor: citySheet.buildingColor,
        contourColor: citySheet.contourColor,
        streetColor: citySheet.streetColor,
        strokeAlpha: citySheet.strokeAlpha,
        strokeWidth: citySheet.strokeWidth,
        colorSpace: citySheet.colorSpace,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, _ctx, inputs) {
        const v = inputs.shapes
        const one = (c: string) => colorRamp([c], p.colorSpace)(0)
        const strokeWidth = p.strokeWidth * v.strokeUnit
        if (!(p.strokeAlpha > 0 && strokeWidth > 0)) return
        const colors = [p.contourColor, p.streetColor, p.buildingColor]
        for (const s of v.shapes) {
            const color = one(colors[Math.min(2, Math.max(0, Math.round(s.t * 2))) || 0])
            const stroke = { stroke: color, strokeOpacity: p.strokeAlpha, strokeWidth }
            s.paint(target, { fill: color, fillOpacity: 0 }, stroke)
        }
    },
})

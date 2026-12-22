import type { Style, VectorTarget } from '@xpen/vector/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ParamSchema, ParamValue, ParamValues, Tool } from '../define'
import { compileGraph } from '../graph/compile'
import { structureOf } from '../graph/graph'
import { cityChain } from '../graph/splits'
import { packLines } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { cityTool, knotTool, toolFor } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches } from '../test-variants'
import { cityColoursNode, cityMapNode, citySheet, loadMap, prepareCity } from './city'
import { lonLatToWorld, makeView, metersPerWorld, worldToView } from './geo'
import type { Building, CityIo, Street } from './io'

// The compiled tool reads the module constant `cityIo`: the mock puts this object in its place, each test fills it.
const { mockIo } = vi.hoisted(() => ({ mockIo: {} as CityIo }))
vi.mock('./io', async (original) => ({ ...(await original<typeof import('./io')>()), cityIo: mockIo }))

type Params = ParamValues<typeof citySheet>

function defaults(over: Partial<Params> = {}): Params {
    const base = defaultParams(cityTool.params)
    return { ...base, address: 'Marienplatz, München', ...over } as Params
}

const frame = { w: 100, h: 140 }
const CENTER = { lon: 11.5755, lat: 48.1374 }
const c0 = lonLatToWorld(CENTER.lon, CENTER.lat)
const N = 2 ** 14

/** A square of `side` meters centered on the geocoded point, shifted by `dx` meters. */
function square(side: number, dx = 0): Building {
    const r = side / 2 / metersPerWorld(CENTER.lat)
    const cx = c0.x + dx / metersPerWorld(CENTER.lat)
    return {
        rings: [[cx - r, c0.y - r, cx + r, c0.y - r, cx + r, c0.y + r, cx - r, c0.y + r]],
        height: 10,
    }
}

/** Terrain tiles holding a slope: height = 0.1 * pixel column (within the tile). */
const slope = () => {
    const h = new Float32Array(256 * 256)
    for (let i = 0; i < h.length; i++) h[i] = (i % 256) * 0.1
    return h
}

/** A street from (x0, y0) to (x1, y1), given in meters from the center. */
function street(cls: string, x0: number, y0: number, x1: number, y1: number): Street {
    const m = metersPerWorld(CENTER.lat)
    return { cls, line: [c0.x + x0 / m, c0.y + y0 / m, c0.x + x1 / m, c0.y + y1 / m] }
}

function fakeIo(
    buildings: Building[] = [square(40)],
    terrain = slope,
    streets: Street[] = []
): CityIo & { geocode: any; tile: any; terrain: any } {
    return {
        geocode: vi.fn(async () => CENTER),
        tile: vi.fn(async (x: number, y: number) =>
            x === Math.floor(c0.x * N) && y === Math.floor(c0.y * N)
                ? { buildings, streets }
                : { buildings: [], streets }
        ),
        terrain: vi.fn(async () => terrain()),
    }
}

const inner = (_p: Params) => ({ x0: 0, x1: frame.w, y0: 0, y1: frame.h })

function inside(p: Params, lines: number[][]) {
    const r = inner(p)
    for (const l of lines) {
        for (let i = 0; i < l.length; i += 2) {
            expect(l[i]).toBeGreaterThanOrEqual(r.x0 - 1e-9)
            expect(l[i]).toBeLessThanOrEqual(r.x1 + 1e-9)
            expect(l[i + 1]).toBeGreaterThanOrEqual(r.y0 - 1e-9)
            expect(l[i + 1]).toBeLessThanOrEqual(r.y1 + 1e-9)
        }
    }
}

describe('loadMap', () => {
    it('an empty address makes no call and draws nothing', async () => {
        const io = fakeIo()
        for (const address of ['', '   ']) {
            expect(await loadMap(defaults({ address }), frame, io)).toEqual({
                outlines: [],
                contours: [],
                streets: [],
                hatchFrom: 0,
                status: { kind: 'empty' },
                mmPerMeter: 0,
            })
        }
        expect(io.geocode).not.toHaveBeenCalled()
        expect(io.tile).not.toHaveBeenCalled()
        expect(io.terrain).not.toHaveBeenCalled()
    })

    it('outlines a building as one closed ring inside the inner rect, centered', async () => {
        const p = defaults({ showContours: false })
        const m = await loadMap(p, frame, fakeIo())
        expect(m.status).toEqual({ kind: 'ok', buildings: 1 })
        expect(m.outlines).toHaveLength(1)
        const ring = m.outlines[0]
        expect(ring).toHaveLength(10)
        expect(ring.slice(0, 2)).toEqual(ring.slice(8, 10))
        inside(p, m.outlines)
        const xs = [0, 2, 4, 6].map((i) => ring[i])
        const ys = [1, 3, 5, 7].map((i) => ring[i])
        expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(frame.w / 2, 1)
        expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(frame.h / 2, 1)
        expect(m.contours).toEqual([])
    })

    it('clips a building that crosses the edge instead of dropping it', async () => {
        const p = defaults({ showContours: false, zoom: 17 })
        const m = await loadMap(p, frame, fakeIo([square(400, 150)]))
        expect(m.outlines.length).toBeGreaterThan(0)
        inside(p, m.outlines)
        // the cut edge lies on the inner rect
        const xs = m.outlines.flatMap((l) => l.filter((_, i) => i % 2 === 0))
        expect(Math.max(...xs)).toBeCloseTo(inner(p).x1, 6)
    })

    it('draws a building split across two tiles once, without the artificial edges in the tile buffers', async () => {
        const tx = Math.floor(c0.x * N)
        const ty = Math.floor(c0.y * N)
        const edge = (tx + 1) / N
        const r = 20 / metersPerWorld(CENTER.lat)
        const buf = 5 / metersPerWorld(CENTER.lat)
        const copy = (x0: number, x1: number): Building => ({
            rings: [[x0, c0.y - r, x1, c0.y - r, x1, c0.y + r, x0, c0.y + r, x0, c0.y - r]],
            height: 10,
        })
        const io: CityIo = {
            geocode: async () => ({ lon: edge * 360 - 180, lat: CENTER.lat }),
            tile: async (x, y) => ({
                buildings:
                    y !== ty
                        ? []
                        : x === tx
                          ? [copy(edge - r, edge + buf)]
                          : x === tx + 1
                            ? [copy(edge - buf, edge + r)]
                            : [],
                streets: [],
            }),
            terrain: async () => slope(),
        }
        const p = defaults({ showContours: false })
        const m = await loadMap(p, frame, io)
        const xs = m.outlines.flatMap((l) => l.filter((_, i) => i % 2 === 0))
        const side = Math.max(...xs) - Math.min(...xs)
        const x0 = Math.min(...xs)
        let total = 0
        for (const l of m.outlines) {
            for (let i = 0; i + 3 < l.length; i += 2) {
                const dx = l[i + 2] - l[i]
                const dy = l[i + 3] - l[i + 1]
                total += Math.hypot(dx, dy)
                // no vertical segment except the two real sides
                if (Math.abs(dx) < 1e-9) {
                    const x = l[i]
                    expect(Math.min(Math.abs(x - x0), Math.abs(x - x0 - side))).toBeLessThan(1e-6)
                }
            }
        }
        expect(side).toBeGreaterThan(1)
        expect(total).toBeCloseTo(4 * side, 4)
    })

    it('showBuildings off gives no outlines', async () => {
        const m = await loadMap(defaults({ showBuildings: false }), frame, fakeIo())
        expect(m.outlines).toEqual([])
        expect(m.contours.length).toBeGreaterThan(0)
    })

    it('a slope gives several roughly parallel contours inside the inner rect', async () => {
        const p = defaults({ showBuildings: false, interval: 0.5 })
        const m = await loadMap(p, frame, fakeIo())
        expect(m.contours.length).toBeGreaterThanOrEqual(3)
        inside(p, m.contours)
        // slope runs along the tile columns; the world x axis is the page x axis, so lines are vertical
        for (const l of m.contours) {
            const xs = l.filter((_, i) => i % 2 === 0)
            expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(1)
        }
    })

    it('showContours off gives no contours and fetches no terrain', async () => {
        const io = fakeIo()
        const m = await loadMap(defaults({ showContours: false }), frame, io)
        expect(m.contours).toEqual([])
        expect(io.terrain).not.toHaveBeenCalled()
    })

    it('hideUnderBuildings leaves a gap at the building, off keeps the line whole', async () => {
        const base = { showStreets: false, interval: 0.5, zoom: 17 }
        // the 60 m building is about 13 mm wide, the vertical contours are about 7 mm apart
        const over = (m: { contours: number[][] }) => m.contours.filter((l) => Math.abs(l[0] - frame.w / 2) < 6)
        const hidden = await loadMap(defaults({ ...base, hideUnderBuildings: true }), frame, fakeIo([square(60)]))
        const shown = await loadMap(defaults({ ...base, hideUnderBuildings: false }), frame, fakeIo([square(60)]))
        const k = over(shown).length
        expect(k).toBeGreaterThanOrEqual(1)
        expect(over(hidden).length).toBe(2 * k)
    })

    it('hidden buildings do not cut the contours', async () => {
        const base = { showStreets: false, interval: 0.5, zoom: 17, hideUnderBuildings: true }
        const over = (m: { contours: number[][] }) => m.contours.filter((l) => Math.abs(l[0] - frame.w / 2) < 6)
        const off = await loadMap(defaults({ ...base, showBuildings: false }), frame, fakeIo([square(60)]))
        const none = await loadMap(defaults({ ...base, hideUnderBuildings: false }), frame, fakeIo([square(60)]))
        expect(over(off).length).toBe(over(none).length)
    })

    it('a terrain tile that fails is an error even though buildings load', async () => {
        const io = fakeIo()
        io.terrain = vi.fn(async () => Promise.reject(new Error('HTTP 404')))
        expect(await loadMap(defaults(), frame, io)).toEqual({
            outlines: [],
            contours: [],
            streets: [],
            hatchFrom: 0,
            status: { kind: 'error', message: 'HTTP 404' },
            mmPerMeter: 0,
        })
    })

    it('reports an unknown address and errors without throwing', async () => {
        const none = { ...fakeIo(), geocode: async () => null }
        expect((await loadMap(defaults(), frame, none)).status).toEqual({
            kind: 'notFound',
            address: 'Marienplatz, München',
        })
        const bad = { ...fakeIo(), tile: async () => Promise.reject(new Error('offline')) }
        expect((await loadMap(defaults(), frame, bad)).status).toEqual({ kind: 'error', message: 'offline' })
    })

    it('refuses a view that needs too many tiles', async () => {
        const io = fakeIo()
        const big = await loadMap(defaults({ zoom: 14, rotation: 45 }), { w: 100, h: 10000 }, io)
        expect(big.status).toEqual({ kind: 'tooLarge' })
        expect(io.tile).not.toHaveBeenCalled()
    })

    it('keeps a square building square in a non-square frame', async () => {
        const m = await loadMap(defaults({ showContours: false }), { w: 60, h: 200 }, fakeIo())
        const ring = m.outlines[0]
        const xs = [0, 2, 4, 6].map((i) => ring[i])
        const ys = [1, 3, 5, 7].map((i) => ring[i])
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(Math.max(...ys) - Math.min(...ys), 3)
    })
})

describe('loadMap streets', () => {
    const base = { showContours: false, showBuildings: false }
    const CELL = 0.1
    const minor = () => [street('minor', -1500, 0, 1500, 0)]
    const io = (streets: Street[], buildings: Building[] = []) => fakeIo(buildings, slope, streets)
    /** mm per meter at the default zoom */
    const mmPerM = (p: Params) => {
        const v = makeView(CENTER, p.zoom, p.panX, p.panY, p.rotation, frame)
        return frame.w / (v.w * metersPerWorld(CENTER.lat))
    }
    /** long horizontal lines (the outline) and the rest (hatch) */
    const split = (lines: number[][]) => {
        const long = lines.filter(
            (l) => Math.abs(l[0] - l[l.length - 2]) > 20 && Math.abs(l[1] - l[l.length - 1]) < 0.3
        )
        return { long, rest: lines.filter((l) => !long.includes(l)) }
    }
    const ys = (lines: number[][]) => lines.map((l) => l[1]).sort((a, b) => a - b)

    it('a straight street gives two parallel outline lines 8 m apart, hatched in between', async () => {
        const p = defaults(base)
        const m = await loadMap(p, frame, io(minor()))
        inside(p, m.streets)
        const { long, rest } = split(m.streets)
        expect(long).toHaveLength(2)
        const [top, bottom] = ys(long)
        expect(bottom - top).toBeCloseTo(8 * mmPerM(p), 0)
        expect(Math.abs(bottom - top - 8 * mmPerM(p))).toBeLessThanOrEqual(2.5 * CELL)
        expect(rest.length).toBeGreaterThan(3)
        for (const l of rest) {
            for (let i = 1; i < l.length; i += 2) {
                expect(l[i]).toBeGreaterThanOrEqual(top - CELL)
                expect(l[i]).toBeLessThanOrEqual(bottom + CELL)
            }
        }
    })

    it('hatch off gives the outline only, streetWidth 2 doubles the gap', async () => {
        const p = defaults({ ...base, hatch: false })
        const one = split((await loadMap(p, frame, io(minor()))).streets)
        expect(one.rest).toEqual([])
        const wide = split((await loadMap({ ...p, streetWidth: 2 }, frame, io(minor()))).streets)
        const [a, b] = ys(one.long)
        const [c, d] = ys(wide.long)
        expect(Math.abs(d - c - 2 * (b - a))).toBeLessThanOrEqual(2.5 * CELL)
    })

    it('hides paths by default, shows them when listed, and draws nothing when off', async () => {
        const path = () => io([street('path', -1500, 0, 1500, 0)])
        expect((await loadMap(defaults(base), frame, path())).streets).toEqual([])
        expect(
            (await loadMap(defaults({ ...base, streetClasses: ['path'] }), frame, path())).streets.length
        ).toBeGreaterThan(0)
        for (const over of [{ streetClasses: [] }, { showStreets: false }]) {
            expect((await loadMap(defaults({ ...base, ...over }), frame, io(minor()))).streets).toEqual([])
        }
    })

    it('merges crossing streets: no outline inside the crossing', async () => {
        const p = defaults({ ...base, hatch: false })
        const m = await loadMap(p, frame, io([street('minor', -1500, 0, 1500, 0), street('minor', 0, -1500, 0, 1500)]))
        const half = 4 * mmPerM(p) * 0.8
        const cx = frame.w / 2
        const cy = frame.h / 2
        for (const l of m.streets) {
            for (let i = 0; i < l.length; i += 2) {
                expect(Math.abs(l[i] - cx) < half && Math.abs(l[i + 1] - cy) < half).toBe(false)
            }
        }
    })

    it('a building on the street cuts outline and hatch', async () => {
        const p = defaults({ ...base, showBuildings: true })
        const b = square(20)
        const m = await loadMap(p, frame, io(minor(), [b]))
        const r = 10 * mmPerM(p) - 2 * CELL
        for (const l of m.streets) {
            for (let i = 0; i < l.length; i += 2) {
                expect(Math.abs(l[i] - frame.w / 2) < r && Math.abs(l[i + 1] - frame.h / 2) < r).toBe(false)
            }
        }
        expect(m.streets.length).toBeGreaterThan(0)
    })

    it('hideUnderBuildings also cuts contours under a street', async () => {
        const run = async (hideUnderBuildings: boolean) =>
            (await loadMap(defaults({ showBuildings: false, interval: 0.5, hideUnderBuildings }), frame, io(minor())))
                .contours
        const cross = (ls: number[][]) => ls.filter((l) => Math.abs(l[0] - frame.w / 2) < 6)
        const shown = await run(false)
        const hidden = await run(true)
        expect(cross(shown).length).toBeGreaterThan(0)
        expect(cross(hidden).length).toBe(2 * cross(shown).length)
    })

    it('a street across two tiles has no seam in its outline', async () => {
        const tx = Math.floor(c0.x * N)
        const ty = Math.floor(c0.y * N)
        const edge = (tx + 1) / N
        const m = metersPerWorld(CENTER.lat)
        const buf = 10 / m
        const part = (x0: number, x1: number): Street => ({ cls: 'minor', line: [x0, c0.y, x1, c0.y] })
        const two: CityIo = {
            geocode: async () => ({ lon: edge * 360 - 180, lat: CENTER.lat }),
            tile: async (x, yy) => ({
                buildings: [],
                streets:
                    yy !== ty
                        ? []
                        : x === tx
                          ? [part(edge - 400 / m, edge + buf)]
                          : x === tx + 1
                            ? [part(edge - buf, edge + 400 / m)]
                            : [],
            }),
            terrain: async () => slope(),
        }
        const p = defaults({ ...base, hatch: false, zoom: 17 })
        const out = await loadMap(p, frame, two)
        const { long, rest } = split(out.streets)
        expect(long).toHaveLength(2)
        expect(rest.filter((l) => l.length > 4)).toEqual([])
        const [a, b] = ys(long)
        expect(b - a).toBeGreaterThan(1)
    })
})

describe('cityTool', () => {
    beforeEach(() => void Object.assign(mockIo, fakeIo()))

    it('offers the street classes', () => {
        const o = cityTool.dynamicOptions!({} as any)
        expect(o.streetClasses.map((c) => c.value)).toEqual([
            'motorway',
            'trunk',
            'primary',
            'secondary',
            'tertiary',
            'minor',
            'service',
            'path',
            'rail',
        ])
    })

    it('has no color space setting: City mixes no colors (Knot keeps its own)', () => {
        expect(visibleParams(cityTool.params, defaults(), 'color')).not.toContain('colorSpace')
        expect(visibleParams(knotTool.params, defaultParams(knotTool.params), 'color')).toContain('colorSpace')
    })

    it('draws streets under the buildings, contours first', () => {
        const calls: string[] = []
        const target = { rect() {}, path: (_l: unknown, _c: boolean, s: { stroke: string }) => calls.push(s.stroke) }
        const p = defaults({ buildingColor: '#ff0000', contourColor: '#00ff00', streetColor: '#0000ff' })
        const lines = [[0, 0, 1, 1]]
        const pk = (packLines as any)(lines)
        cityTool.color!(target as any, p, { frame } as any, {
            core: {
                outlines: pk,
                contours: pk,
                streets: pk,
                streetHatch: pk,
                status: { kind: 'empty' },
                mmPerMeter: 0,
            },
        })
        expect(calls).toHaveLength(3)
        expect(new Set(calls).size).toBe(3)
    })

    it('messages', () => {
        const credit =
            'Map data © OpenStreetMap contributors (openstreetmap.org/copyright), © OpenMapTiles, OpenFreeMap. ' +
            'Terrain: AWS Terrain Tiles (USGS and others). Add this credit when you publish or sell the map.'
        const m = (status: any, p = defaults()) => cityTool.messages!(p, { core: { status } } as any)
        expect(m({ kind: 'empty' })).toEqual(['Type an address to load the map.'])
        expect(m({ kind: 'notFound', address: 'Marienplatz, München' })).toEqual([
            { text: 'Address not found: Marienplatz, München', tone: 'error' },
        ])
        expect(m({ kind: 'tooLarge' })).toEqual([{ text: 'View too large, zoom in.', tone: 'error' }])
        expect(m({ kind: 'error', message: 'offline' })).toEqual([
            { text: 'Network error: offline', tone: 'error', retry: true },
        ])
        expect(m({ kind: 'ok', buildings: 0 })).toEqual([credit])
        expect(m({ kind: 'ok', buildings: 3 })).toEqual([credit])
    })

    it('line art is contours, streets, outlines on one pen, and repeatable', async () => {
        const p = defaults()
        const art = async () => cityTool.lineArt(p, { frame }, await cityTool.prepare!(p, { frame }))
        const a = await art()
        expect(a.length).toBeGreaterThan(1)
        expect(new Set(a.map((l) => l.pen))).toEqual(new Set([1]))
        expect(a[a.length - 1].points).toHaveLength(10)
        expect(await art()).toEqual(a)
    })

    it('prepare with an empty address stays offline and draws nothing', async () => {
        const p = defaults({ address: '' })
        const data = await cityTool.prepare!(p, { frame })
        expect(cityTool.lineArt(p, { frame }, data)).toEqual([])
        expect(mockIo.geocode).not.toHaveBeenCalled()
    })
})

describe('cityTool pens', () => {
    it('draws contours, streets, street hatch and buildings on their own pens', async () => {
        const road = street('minor', -1500, 0, 1500, 0)
        const p = defaults({
            penMode: 'multi',
            contourPen: 2,
            streetPen: 3,
            streetHatchPen: 4,
            buildingPen: 5,
        } as never)
        const data = { core: await prepareCity(p, frame, fakeIo([square(40)], slope, [road])) }
        const g = cityTool.lineArt(p, { frame }, data)
        expect(new Set(g.map((l) => l.pen))).toEqual(new Set([2, 3, 4, 5]))
    })
})

const penKeys = ['contourPen', 'streetPen', 'streetHatchPen', 'buildingPen']

describe('the City chain', () => {
    const colourKeys = ['buildingColor', 'contourColor', 'streetColor', 'strokeAlpha', 'strokeWidth', 'colorSpace']

    it('City Map has the first 16 keys of the sheet, City Colours its 6 colour keys, same specs', () => {
        expect(Object.keys(citySheet)).toHaveLength(27)
        expect(Object.keys(cityMapNode.params)).toEqual(Object.keys(citySheet).slice(0, 16))
        expect(Object.keys(cityColoursNode.params)).toEqual(colourKeys)
        const sheet = citySheet as ParamSchema
        for (const [key, spec] of Object.entries(cityMapNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(cityColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('the nodes after the source have the specs of the sheet, except default, hint and the rules', () => {
        expect(sharedSpecMismatches(citySheet, cityChain)).toEqual({ checked: 11, mismatches: [] })
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        expect(() => cityTool.lineArt(defaults(), { frame }, undefined)).toThrow()
        expect(() => cityTool.color!(target, defaults(), { frame }, undefined)).toThrow()
    })

    it('shows the four pens as before, also with one added node', () => {
        const s = structureOf(getTemplate('city')!.graph)
        const added = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(added.id.startsWith('graph:')).toBe(true)
        const bools = [true, false]
        for (const tool of [cityTool, added]) {
            for (const penMode of ['single', 'multi']) {
                for (const showContours of bools) {
                    for (const showStreets of bools) {
                        for (const hatch of bools) {
                            for (const showBuildings of bools) {
                                const over = { penMode, showContours, showStreets, hatch, showBuildings }
                                const visible = visibleParams(
                                    tool.params,
                                    { ...defaultParams(tool.params), ...over },
                                    'lineArt'
                                )
                                const multi = penMode === 'multi'
                                const want = {
                                    contourPen: multi && showContours,
                                    streetPen: multi && showStreets,
                                    streetHatchPen: multi && showStreets && hatch,
                                    buildingPen: multi && showBuildings,
                                }
                                const got = penKeys.map((key) => [key, visible.includes(key)])
                                expect(Object.fromEntries(got), JSON.stringify(over)).toEqual(want)
                            }
                        }
                    }
                }
            }
        }
    })
})

describe('the City nodes in odd graphs', () => {
    const ctx = { frame }
    const address = 'Marienplatz, München'
    const pens = { contourPen: 2, streetPen: 3, streetHatchPen: 4, buildingPen: 5, pens: [7, 8] }
    beforeEach(() => void Object.assign(mockIo, fakeIo([square(40)], slope, [street('minor', -1500, 0, 1500, 0)])))

    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const arts: { pen: number; points: number[] }[][] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), address, ...pens, penMode, ...over }
            arts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)))
        }
        for (const l of arts.flat()) expect(l.points.every(Number.isFinite)).toBe(true)
        const p = { ...defaultParams(tool.params), address, ...over }
        const calls: { kind: string; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) =>
                    void calls.push({ kind, style: args.at(-1) as Style }),
        })
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return { arts, pens: arts.map((a) => new Set(a.map((l) => l.pen))), calls }
    }
    /** Nodes (id = type) wired in a line, in order, then Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'border', 'plot']
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }
    const points = (art: { points: number[] }[]) => art.map((l) => l.points)

    it('with stroke alpha 0 the only colour call is the background', async () => {
        const { calls } = await run(cityTool, { strokeAlpha: 0 })
        expect(calls).toEqual([{ kind: 'rect', style: { fill: '#0d0b14' } }])
    })

    it('City Colours takes its first or last colour for a `t` outside 0 to 1, the first for NaN', () => {
        const strokes: unknown[] = []
        const shapes = [-1, 2, NaN].map((t) => ({
            t,
            paint: (_target: VectorTarget, _fill: Style, stroke: Style) => void strokes.push(stroke.stroke),
        }))
        const p = defaultParams(cityColoursNode.params) as Parameters<NonNullable<typeof cityColoursNode.color>>[1]
        cityColoursNode.color!({} as VectorTarget, p, ctx, { shapes: { strokeUnit: 1, shapes } }, undefined)
        const first = citySheet.contourColor.default
        expect(strokes).toEqual([first, citySheet.buildingColor.default, first])
    })

    it('Review Focus 3: runs City Map straight into City Colours: the same lines on pen 1, no background', async () => {
        const got = await run(chain('city-map', 'city-colours'))
        const template = await run(cityTool)
        expect(got.arts.map(points)).toEqual(template.arts.map(points))
        expect(got.pens).toEqual([new Set([1]), new Set([1])])
        expect(got.calls).toEqual(template.calls.slice(1))
    })

    it('Review Focus 3: Hidden Lines before City Pens keeps the same lines', async () => {
        const tool = chain('city-map', 'hidden-lines', 'city-pens', 'city-colours')
        const got = await run(tool)
        const template = await run(cityTool)
        expect(got.arts).toEqual(template.arts)
        expect(template.pens).toEqual([new Set([1]), new Set([2, 3, 4, 5])])
        expect(got.calls).toEqual(template.calls.slice(1))
    })

    it('Review Focus 3: City Pens after a source with more parts than keys starts again at the first pen', async () => {
        const { arts } = await run(chain('swirly-rings', 'city-pens', 'city-colours'))
        expect(arts[1].slice(0, 6).map((l) => l.pen)).toEqual([2, 3, 4, 5, 2, 3])
    })

    it('Review Focus 4: City Map into Spread Pens and Ramp Colours draws three stroke colours', async () => {
        const { arts, calls } = await run(chain('city-map', 'spread-pens', 'ramp-colours'))
        expect(arts.map(points)).toEqual((await run(cityTool)).arts.map(points))
        expect(calls.map((c) => c.kind)).toEqual(['path', 'path', 'path'])
        expect(new Set(calls.map((c) => c.style.stroke)).size).toBe(3)
    })

    it('Review Focus 4: runs Swirly Rings into City Colours: each ring in one of the three colours', async () => {
        const { arts, calls } = await run(chain('swirly-rings', 'hidden-lines', 'spread-pens', 'city-colours'))
        expect(arts[0].length).toBeGreaterThan(0)
        const colours = [citySheet.contourColor, citySheet.streetColor, citySheet.buildingColor]
        expect(new Set(calls.map((c) => c.style.stroke))).toEqual(new Set(colours.map((c) => c.default)))
    })
})

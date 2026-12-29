import { PbfWriter } from 'pbf'
import { describe, expect, it, vi } from 'vitest'
import { DATA_ZOOM } from './geo'
import { decodeBuildings, decodeStreets, decodeTerrarium, makeCityIo } from './io'

interface TestFeature {
    layer: string
    props: Record<string, number | boolean | string>
    /** Geometry type: 3 polygon (default), 2 line. */
    type?: 2 | 3
}

const zz = (n: number) => (n << 1) ^ (n >> 31)

function writeValue(v: number | boolean | string, pbf: PbfWriter) {
    if (typeof v === 'string') pbf.writeStringField(1, v)
    else if (typeof v === 'boolean') pbf.writeBooleanField(7, v)
    else pbf.writeDoubleField(3, v)
}

// Minimal MVT encoder: one layer per distinct layer name, each feature a 200x200 square at (100,100).
function encodeTile(features: TestFeature[]): ArrayBuffer {
    const tile = new PbfWriter()
    for (const name of [...new Set(features.map((f) => f.layer))]) {
        const own = features.filter((f) => f.layer === name)
        const keys: string[] = []
        const values: (number | boolean | string)[] = []
        const encoded = own.map((f) => {
            const tags: number[] = []
            for (const [k, v] of Object.entries(f.props)) {
                let ki = keys.indexOf(k)
                if (ki < 0) ki = keys.push(k) - 1
                values.push(v)
                tags.push(ki, values.length - 1)
            }
            const geom = [9, zz(100), zz(100), 26, zz(200), zz(0), zz(0), zz(200), zz(-200), zz(0), 15]
            return { tags, geom: f.type === 2 ? [9, zz(100), zz(100), 10, zz(200), zz(0)] : geom, type: f.type ?? 3 }
        })
        const layer = new PbfWriter()
        layer.writeVarintField(15, 2)
        layer.writeStringField(1, name)
        for (const e of encoded) {
            layer.writeMessage(
                2,
                (_: null, p: PbfWriter) => {
                    p.writePackedVarint(2, e.tags)
                    p.writeVarintField(3, e.type)
                    p.writePackedVarint(4, e.geom)
                },
                null
            )
        }
        for (const k of keys) layer.writeStringField(3, k)
        for (const v of values) layer.writeMessage(4, (_: null, p: PbfWriter) => writeValue(v, p), null)
        layer.writeVarintField(5, 4096)
        const bytes = layer.finish()
        tile.writeBytesField(3, bytes)
    }
    const out = tile.finish()
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
}

const X = 8718
const Y = 5685
const n = 2 ** DATA_ZOOM

describe('decodeBuildings', () => {
    it('decodes a square with its height into world units inside the tile', () => {
        const out = decodeBuildings(encodeTile([{ layer: 'building', props: { render_height: 25 } }]), X, Y)
        expect(out).toHaveLength(1)
        expect(out[0]!.height).toBe(25)
        const pts = out[0]!.rings[0]!
        for (let i = 0; i < pts.length; i += 2) {
            expect(pts[i]!).toBeGreaterThanOrEqual(X / n)
            expect(pts[i]!).toBeLessThanOrEqual((X + 1) / n)
            expect(pts[i + 1]!).toBeGreaterThanOrEqual(Y / n)
            expect(pts[i + 1]!).toBeLessThanOrEqual((Y + 1) / n)
        }
        expect(pts[0]!).toBeCloseTo((X + 100 / 4096) / n, 12)
        expect(pts[1]!).toBeCloseTo((Y + 100 / 4096) / n, 12)
    })

    it('uses null height when render_height is absent', () => {
        const out = decodeBuildings(encodeTile([{ layer: 'building', props: { colour: 1 } }]), X, Y)
        expect(out[0]!.height).toBeNull()
    })

    it('skips hide_3d features and other layers', () => {
        const buf = encodeTile([
            { layer: 'building', props: { render_height: 10, hide_3d: true } },
            { layer: 'building', props: { render_height: 12 } },
            { layer: 'transportation', props: { render_height: 99 } },
        ])
        const out = decodeBuildings(buf, X, Y)
        expect(out.map((b) => b.height)).toEqual([12])
    })

    it('returns nothing when there is no building layer', () => {
        expect(decodeBuildings(encodeTile([{ layer: 'water', props: {} }]), X, Y)).toEqual([])
    })
})

const reply = (body: unknown, status = 200) =>
    ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        arrayBuffer: async () => body as ArrayBuffer,
    }) as unknown as Response

describe('decodeStreets', () => {
    const line = (props: TestFeature['props'], type: 2 | 3 = 2): TestFeature => ({
        layer: 'transportation',
        props,
        type,
    })

    it('decodes a secondary line into world units', () => {
        const out = decodeStreets(encodeTile([line({ class: 'secondary' })]), X, Y)
        expect(out).toHaveLength(1)
        expect(out[0]!.cls).toBe('secondary')
        const f = (v: number) => (X + v / 4096) / n
        expect(out[0]!.line[0]).toBeCloseTo(f(100), 12)
        expect(out[0]!.line[2]).toBeCloseTo(f(300), 12)
        expect(out[0]!.line).toHaveLength(4)
    })

    it('maps track to path and transit to rail', () => {
        const out = decodeStreets(encodeTile([line({ class: 'track' }), line({ class: 'transit' })]), X, Y)
        expect(out.map((s) => s.cls)).toEqual(['path', 'rail'])
    })

    it('skips tunnels, polygons and unknown classes; keeps bridges', () => {
        const buf = encodeTile([
            line({ class: 'minor', brunnel: 'tunnel' }),
            line({ class: 'path' }, 3),
            line({ class: 'ferry' }),
            line({ class: 'minor', brunnel: 'bridge' }),
        ])
        expect(decodeStreets(buf, X, Y).map((s) => s.cls)).toEqual(['minor'])
    })

    it('returns nothing without a transportation layer', () => {
        expect(decodeStreets(encodeTile([{ layer: 'building', props: {} }]), X, Y)).toEqual([])
    })
})

describe('makeCityIo geocode', () => {
    const photon = { features: [{ geometry: { coordinates: [11.57, 48.13] } }] }

    it('returns lon/lat, null for no hits, and caches by trimmed lower-case address', async () => {
        const f = vi.fn(async (_url: string) => reply(photon))
        const io = makeCityIo(f as unknown as typeof fetch, 0)
        expect(await io.geocode('Marienplatz')).toEqual({ lon: 11.57, lat: 48.13 })
        expect(await io.geocode('  marienplatz ')).toEqual({ lon: 11.57, lat: 48.13 })
        expect(f).toHaveBeenCalledTimes(1)
        expect(String(f.mock.calls[0]![0])).toBe('https://photon.komoot.io/api?q=Marienplatz&limit=1')

        const g = vi.fn(async () => reply({ features: [] }))
        expect(await makeCityIo(g as unknown as typeof fetch, 0).geocode('nowhere')).toBeNull()
    })

    it('does not cache a rejected request', async () => {
        const f = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(reply(photon))
        const io = makeCityIo(f as unknown as typeof fetch, 0)
        await expect(io.geocode('Marienplatz')).rejects.toThrow('offline')
        expect(await io.geocode('Marienplatz')).toEqual({ lon: 11.57, lat: 48.13 })
        expect(f).toHaveBeenCalledTimes(2)
    })

    it('throws on non-2xx', async () => {
        const f = vi.fn(async () => reply({}, 503))
        await expect(makeCityIo(f as unknown as typeof fetch, 0).geocode('x')).rejects.toThrow('HTTP 503')
    })

    const answer = (coordinates: unknown) =>
        makeCityIo((async () => reply({ features: [{ geometry: { coordinates } }] })) as unknown as typeof fetch, 0)

    it.each([
        ['latitude 90', [11.5, 90]],
        ['latitude -90', [11.5, -90]],
        ['longitude 1e300', [1e300, 48.1]],
        ['NaN', [NaN, 48.1]],
        ['strings', ['11.5', '48.1']],
        ['a one-item list', [11.5]],
        ['a number', 5],
        ['an object', {}],
    ])('gives null for %s', async (_name, coordinates) => {
        expect(await answer(coordinates).geocode('x')).toBeNull()
    })

    it('accepts the edge of the map', async () => {
        expect(await answer([180, 85.05]).geocode('x')).toEqual({ lon: 180, lat: 85.05 })
    })
})

describe('makeCityIo tile', () => {
    it('reads the TileJSON once and fetches the tile from tiles[0]', async () => {
        const tileJson = { tiles: ['https://tiles.openfreemap.org/planet/v1/{z}/{x}/{y}.pbf'] }
        const buf = encodeTile([{ layer: 'building', props: { render_height: 7 } }])
        const f = vi.fn(async (url: string) => (url.endsWith('/planet') ? reply(tileJson) : reply(buf)))
        const io = makeCityIo(f as unknown as typeof fetch, 0)
        const a = await io.tile(X, Y)
        expect(a.buildings[0]!.height).toBe(7)
        expect(a.streets).toEqual([])
        await io.tile(X + 1, Y)
        await io.tile(X, Y)
        const urls = f.mock.calls.map((c) => String(c[0]))
        expect(urls.filter((u) => u.endsWith('/planet'))).toHaveLength(1)
        expect(urls).toContain('https://tiles.openfreemap.org/planet/v1/14/8718/5685.pbf')
        expect(urls.filter((u) => u.endsWith('/8718/5685.pbf'))).toHaveLength(1)
        expect(urls).toHaveLength(3)
    })

    it('resolves a request that answers before the timeout', async () => {
        const f = async () => reply({ features: [{ geometry: { coordinates: [11.57, 48.13] } }] })
        const io = makeCityIo(f as unknown as typeof fetch, 0, undefined, 20)
        expect(await io.geocode('x')).toEqual({ lon: 11.57, lat: 48.13 })
    })

    it('gives up on a request that never answers and asks again on the next call', async () => {
        const f = vi.fn(
            (_url: string, init?: RequestInit) =>
                new Promise<Response>((_, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
                })
        )
        const io = makeCityIo(f as unknown as typeof fetch, 0, undefined, 20)
        await expect(io.tile(X, Y)).rejects.toThrow()
        await expect(io.tile(X, Y)).rejects.toThrow()
        expect(f).toHaveBeenCalledTimes(2)
    })

    it.each([
        'http://tiles.openfreemap.org/{z}/{x}/{y}.pbf',
        'https://other.example/{z}/{x}/{y}.pbf',
        'https://tiles.openfreemap.org.example/{z}/{x}/{y}.pbf',
        'https://tiles.openfreemap.org@other.example/{z}/{x}/{y}.pbf',
    ])('refuses the tile address %s', async (template) => {
        const f = vi.fn(async (_url: string) => reply({ tiles: [template] }))
        const io = makeCityIo(f as unknown as typeof fetch, 0)
        await expect(io.tile(X, Y)).rejects.toThrow('Unexpected tile address')
        expect(f).toHaveBeenCalledTimes(1)
    })
})

describe('decodeTerrarium', () => {
    it('decodes R * 256 + G + B / 256 - 32768', () => {
        const h = decodeTerrarium(new Uint8ClampedArray([128, 0, 0, 255, 128, 10, 128, 255]))
        expect(Array.from(h)).toEqual([0, 10.5])
    })
})

describe('makeCityIo terrain', () => {
    it('fetches the terrarium tile, decodes it and caches by x/y', async () => {
        const f = vi.fn(
            async (_url: string) => ({ ok: true, status: 200, blob: async () => new Blob() }) as unknown as Response
        )
        const decode = vi.fn(async (_b: Blob) => new Uint8ClampedArray([128, 10, 128, 255]))
        const io = makeCityIo(f as unknown as typeof fetch, 0, decode)
        expect(Array.from(await io.terrain(X, Y))).toEqual([10.5])
        await io.terrain(X, Y)
        expect(f).toHaveBeenCalledTimes(1)
        expect(String(f.mock.calls[0]![0])).toBe(
            `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/${X}/${Y}.png`
        )
        expect(decode).toHaveBeenCalledTimes(1)
    })

    it('throws on non-2xx and does not cache the failure', async () => {
        const f = vi
            .fn()
            .mockResolvedValueOnce({ ok: false, status: 404 })
            .mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob() })
        const io = makeCityIo(f as unknown as typeof fetch, 0, async () => new Uint8ClampedArray([128, 0, 0, 255]))
        await expect(io.terrain(X, Y)).rejects.toThrow('HTTP 404')
        expect(Array.from(await io.terrain(X, Y))).toEqual([0])
    })
})

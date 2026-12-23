import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { DATA_ZOOM } from './geo'

export interface Building {
    /** Flat rings `[x, y, ...]` in world units 0..1. */
    rings: number[][]
    /** `render_height` in meters, `null` when absent. */
    height: number | null
}

export interface Street {
    /** Flat polyline `[x, y, ...]` in world units 0..1. */
    line: number[]
    /** Mapped class key, see `STREET_CLASSES`. */
    cls: string
}

export interface CityTile {
    buildings: Building[]
    streets: Street[]
}

/** Street classes in the tile's `transportation` layer, keyed by what the tool offers. */
const CLASS_MAP: Record<string, string> = {
    motorway: 'motorway',
    trunk: 'trunk',
    primary: 'primary',
    secondary: 'secondary',
    tertiary: 'tertiary',
    minor: 'minor',
    service: 'service',
    path: 'path',
    track: 'path',
    rail: 'rail',
    transit: 'rail',
}

export interface CityIo {
    geocode(address: string): Promise<{ lon: number; lat: number } | null>
    tile(x: number, y: number): Promise<CityTile>
    /** 256x256 heights in meters, row-major. */
    terrain(x: number, y: number): Promise<Float32Array>
}

const TILE_ORIGIN = 'https://tiles.openfreemap.org'
const TILEJSON_URL = `${TILE_ORIGIN}/planet`
const PHOTON_URL = 'https://photon.komoot.io/api'
const TERRAIN_URL = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${DATA_ZOOM}`
export const TERRAIN_SIZE = 256
// A request that never answers would block the worker, and with it the previews of all tools.
const TIMEOUT_MS = 30_000

/** Terrarium: height m = R * 256 + G + B / 256 - 32768. */
export function decodeTerrarium(rgba: Uint8ClampedArray): Float32Array {
    const out = new Float32Array(rgba.length / 4)
    for (let i = 0; i < out.length; i++) {
        out[i] = rgba[4 * i] * 256 + rgba[4 * i + 1] + rgba[4 * i + 2] / 256 - 32768
    }
    return out
}

/** RGBA pixels of a PNG; runs in a web worker, so no DOM canvas. */
async function decodePngDefault(blob: Blob): Promise<Uint8ClampedArray> {
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    try {
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
        if (!ctx) throw new Error('No 2d canvas')
        ctx.drawImage(bitmap, 0, 0)
        return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
    } finally {
        bitmap.close()
    }
}

export function decodeBuildings(buf: ArrayBuffer, x: number, y: number, z = DATA_ZOOM): Building[] {
    const layer = new VectorTile(new PbfReader(buf)).layers.building
    if (!layer) return []
    const n = 2 ** z
    const out: Building[] = []
    for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i)
        if (f.type !== 3 || f.properties.hide_3d === true) continue
        const rings = f.loadGeometry().map((ring) => {
            const flat: number[] = []
            for (const p of ring) flat.push((x + p.x / f.extent) / n, (y + p.y / f.extent) / n)
            return flat
        })
        const h = f.properties.render_height
        out.push({ rings, height: typeof h === 'number' ? h : null })
    }
    return out
}

export function decodeStreets(buf: ArrayBuffer, x: number, y: number, z = DATA_ZOOM): Street[] {
    const layer = new VectorTile(new PbfReader(buf)).layers.transportation
    if (!layer) return []
    const n = 2 ** z
    const out: Street[] = []
    for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i)
        if (f.type !== 2 || f.properties.brunnel === 'tunnel') continue
        const cls = typeof f.properties.class === 'string' ? CLASS_MAP[f.properties.class] : undefined
        if (!cls) continue
        for (const part of f.loadGeometry()) {
            const line: number[] = []
            for (const p of part) line.push((x + p.x / f.extent) / n, (y + p.y / f.extent) / n)
            if (line.length >= 4) out.push({ line, cls })
        }
    }
    return out
}

/** Memoizes by key; a rejected promise is evicted so the next call retries. */
function memo<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
    let p = cache.get(key)
    if (!p) {
        const made = make()
        p = made
        cache.set(key, made)
        made.catch(() => {
            if (cache.get(key) === made) cache.delete(key)
        })
    }
    return p
}

async function ok(res: Response): Promise<Response> {
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res
}

export function makeCityIo(
    fetchFn: typeof fetch = (...a) => fetch(...a),
    delayMs = 600,
    decodePng: (blob: Blob) => Promise<Uint8ClampedArray> = decodePngDefault,
    timeoutMs = TIMEOUT_MS
): CityIo {
    const geocodes = new Map<string, Promise<{ lon: number; lat: number } | null>>()
    const tiles = new Map<string, Promise<CityTile>>()
    const heights = new Map<string, Promise<Float32Array>>()
    let template: Promise<string> | null = null
    const get = (url: string) => fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) }).then(ok)

    const getTemplate = () => {
        if (!template) {
            const p = get(TILEJSON_URL)
                .then((r) => r.json())
                .then((j: { tiles?: unknown[] }) => {
                    const t = j.tiles?.[0]
                    // the slash keeps out look-alike hosts such as `tiles.openfreemap.org.example`
                    if (typeof t !== 'string' || !t.startsWith(`${TILE_ORIGIN}/`)) {
                        throw new Error('Unexpected tile address')
                    }
                    return t
                })
            template = p
            p.catch(() => {
                if (template === p) template = null
            })
        }
        return template
    }

    return {
        geocode(address) {
            const q = address.trim().toLowerCase()
            return memo(geocodes, q, async () => {
                if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
                const res = await get(`${PHOTON_URL}?q=${encodeURIComponent(address.trim())}&limit=1`)
                const json = (await res.json()) as { features?: { geometry?: { coordinates?: unknown } }[] }
                const c = json.features?.[0]?.geometry?.coordinates
                const [lon, lat]: unknown[] = Array.isArray(c) ? c : []
                // the map ends at 85.05 degrees; a bad answer must not reach the tile loop
                const usable =
                    typeof lon === 'number' && typeof lat === 'number' && Math.abs(lon) <= 180 && Math.abs(lat) <= 85.05
                return usable ? { lon, lat } : null
            })
        },
        tile(x, y) {
            return memo(tiles, `${x}/${y}`, async () => {
                const url = (await getTemplate())
                    .replace('{z}', String(DATA_ZOOM))
                    .replace('{x}', String(x))
                    .replace('{y}', String(y))
                const res = await get(url)
                const buf = await res.arrayBuffer()
                return { buildings: decodeBuildings(buf, x, y), streets: decodeStreets(buf, x, y) }
            })
        },
        terrain(x, y) {
            return memo(heights, `${x}/${y}`, async () => {
                const res = await get(`${TERRAIN_URL}/${x}/${y}.png`)
                return decodeTerrarium(await decodePng(await res.blob()))
            })
        },
    }
}

export const cityIo: CityIo = makeCityIo()

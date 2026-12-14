import { isDot, type Geometry } from '@xpen/vector/geometry'
import { InvalidGeometryError, type Encoder, type EncodeOptions } from './types'

const MAX_PAIRS_PER_PD = 32

function formatSpeed(v: number): string {
    if (!(Number.isFinite(v) && v > 0)) throw new RangeError(`speed must be finite and > 0, got ${v}`)
    return String(Number(v.toFixed(2)))
}

function roundedPoints(points: number[]): number[] {
    const out: number[] = []
    for (let i = 0; i + 1 < points.length; i += 2) {
        const x = Math.round(points[i])
        const y = Math.round(points[i + 1])
        const n = out.length
        if (n >= 2 && out[n - 2] === x && out[n - 1] === y) continue
        out.push(x, y)
    }
    return out
}

function encode(device: Geometry, opts: EncodeOptions): string {
    device.forEach((poly, index) => {
        if (!(Number.isInteger(poly.pen) && poly.pen >= 1)) {
            throw new InvalidGeometryError(`polyline ${index} has pen ${poly.pen}; expected an integer >= 1`)
        }
        for (const v of poly.points) {
            if (!Number.isFinite(v)) throw new InvalidGeometryError(`polyline ${index} has a non-finite coordinate`)
        }
    })

    const { penSelect, speed } = opts.capabilities
    const vs = speed && opts.speed !== undefined ? `VS${formatSpeed(opts.speed)};` : ''
    let out = 'IN;'
    if (!penSelect) out += vs

    let currentPen: number | undefined
    for (const poly of device) {
        if (poly.points.length < 2) continue
        if (penSelect && poly.pen !== currentPen) {
            out += `SP${poly.pen};${vs}`
            currentPen = poly.pen
        }
        const pts = roundedPoints(poly.points)
        if (isDot(poly) || pts.length === 2) {
            out += `PU${pts[0]},${pts[1]};PD;PU;`
            continue
        }
        out += `PU${pts[0]},${pts[1]};`
        const rest = pts.slice(2)
        for (let i = 0; i < rest.length; i += MAX_PAIRS_PER_PD * 2) {
            out += `PD${rest.slice(i, i + MAX_PAIRS_PER_PD * 2).join(',')};`
        }
    }
    out += penSelect ? 'PU;SP0;' : 'PU;'
    return out
}

export const hpglEncoder: Encoder = { language: 'hpgl', encode }

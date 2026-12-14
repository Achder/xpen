import type { Size } from '@xpen/vector/types'

export const DATA_ZOOM = 14
export const MAX_TILES = 36

export interface View {
    cx: number
    cy: number
    w: number
    h: number
    rotation: number
}

export function lonLatToWorld(lon: number, lat: number): { x: number; y: number } {
    const s = Math.sin((lat * Math.PI) / 180)
    return {
        x: (lon + 180) / 360,
        y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI),
    }
}

export function metersPerWorld(lat: number): number {
    return 40075016.686 * Math.cos((lat * Math.PI) / 180)
}

export function makeView(
    center: { lon: number; lat: number },
    zoom: number,
    panX: number,
    panY: number,
    rotationDeg: number,
    frame: Size
): View {
    const rotation = (rotationDeg * Math.PI) / 180
    const c = lonLatToWorld(center.lon, center.lat)
    const k = 1 / metersPerWorld(center.lat)
    const cos = Math.cos(rotation)
    const sin = Math.sin(rotation)
    // page-right = R(1,0) = (cos, sin); page-up = R(0,-1) = (sin, -cos)
    const w = 2 / 2 ** zoom
    return {
        cx: c.x + (panX * cos + panY * sin) * k,
        cy: c.y + (panX * sin - panY * cos) * k,
        w,
        h: (w * frame.h) / frame.w,
        rotation,
    }
}

export function viewToWorld(v: View, u: number, t: number): { x: number; y: number } {
    const dx = (u - 0.5) * v.w
    const dy = (t - 0.5) * v.h
    const cos = Math.cos(v.rotation)
    const sin = Math.sin(v.rotation)
    return { x: v.cx + dx * cos - dy * sin, y: v.cy + dx * sin + dy * cos }
}

export function worldToView(v: View, x: number, y: number): { u: number; t: number } {
    const dx = x - v.cx
    const dy = y - v.cy
    const cos = Math.cos(v.rotation)
    const sin = Math.sin(v.rotation)
    return {
        u: (dx * cos + dy * sin) / v.w + 0.5,
        t: (-dx * sin + dy * cos) / v.h + 0.5,
    }
}

export function tilesFor(v: View, z = DATA_ZOOM): { x: number; y: number }[] {
    const n = 2 ** z
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (const [u, t] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
    ]) {
        const p = viewToWorld(v, u, t)
        x0 = Math.min(x0, p.x)
        x1 = Math.max(x1, p.x)
        y0 = Math.min(y0, p.y)
        y1 = Math.max(y1, p.y)
    }
    const out: { x: number; y: number }[] = []
    for (let y = Math.floor(y0 * n); y <= Math.floor(y1 * n); y++) {
        for (let x = Math.floor(x0 * n); x <= Math.floor(x1 * n); x++) out.push({ x, y })
    }
    return out
}

import { defaultParams, gridTool } from '@xpen/tools'
import { packGeometry } from '@xpen/vector/packed'
import { expect, test, vi } from 'vitest'
import type { ArtInput } from './draw-art'
import { ExportError, artSvg, pngSize, renderPng } from './export'
import type { AnyTool } from './prepare-runner'

const frame = { x: 10, y: 20, w: 100, h: 50 }
const input = (over: Partial<ArtInput> = {}): ArtInput => ({
    mode: 'lineArt',
    tool: gridTool as AnyTool,
    params: defaultParams(gridTool.params),
    frame,
    dataFrame: { w: 100, h: 50 },
    data: undefined,
    pens: [],
    paper: '#eeddcc',
    geometry: packGeometry([{ pen: 1, points: [0, 0, 10, 10] }]),
    ...over,
})

test('pngSize rounds the sheet at the dpi', () => {
    expect(pngSize({ w: 210, h: 297 }, 300)).toEqual({ w: 2480, h: 3508 })
    expect(pngSize({ w: 210, h: 297 }, 96)).toEqual({ w: 794, h: 1123 })
})

test('a PNG over the pixel budget is rejected before a canvas is made', async () => {
    const createCanvas = vi.fn()
    const err = await renderPng(input(), { w: 1000, h: 1000 }, 600, createCanvas).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ExportError)
    expect((err as Error).message).toBe('PNG would be 23622 × 23622 px — choose a lower resolution.')
    expect(createCanvas).not.toHaveBeenCalled()
})

test('a PNG with one side over the side cap is rejected before a canvas is made', async () => {
    const createCanvas = vi.fn()
    const err = await renderPng(input(), { w: 2000, h: 20 }, 300, createCanvas).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ExportError)
    expect((err as Error).message).toBe('PNG would be 23622 × 236 px — choose a lower resolution.')
    expect(createCanvas).not.toHaveBeenCalled()
})

test('artSvg in line-art mode has one layer per pen, in sheet mm', () => {
    const svg = artSvg(input(), { w: 210, h: 297 })
    expect(svg).toContain('inkscape:groupmode="layer"')
    expect(svg).toContain('<polyline points="10,20 20,30"/>')
})

test('artSvg in line-art mode draws each pen layer in its pen color and width', () => {
    const geometry = packGeometry([
        { pen: 1, points: [0, 0, 10, 10] },
        { pen: 2, points: [5, 5, 6, 6] },
    ])
    const svg = artSvg(
        input({
            geometry,
            pens: [
                { color: '#00ff00', widthMm: 0.2 },
                { color: '#ff0000', widthMm: 0.5 },
            ],
        }),
        {
            w: 210,
            h: 297,
        }
    )
    expect(svg).toContain(
        'id="pen-1" inkscape:groupmode="layer" inkscape:label="Pen 1" fill="none" stroke="#00ff00" stroke-width="0.2"'
    )
    expect(svg).toContain(
        'id="pen-2" inkscape:groupmode="layer" inkscape:label="Pen 2" fill="none" stroke="#ff0000" stroke-width="0.5"'
    )
    expect(svg).not.toContain('eeddcc')
})

test('artSvg in color mode clips to the frame in mm', () => {
    const tool = { ...gridTool, color: (t) => t.rect(0, 0, 5, 5, { fill: '#000' }) } as AnyTool
    const svg = artSvg(input({ mode: 'color', tool, data: {} }), { w: 210, h: 297 })
    expect(svg).toContain('<clipPath id="frame">')
    expect(svg).toContain('<rect x="0" y="0" width="5" height="5" fill="#000"/>')
    expect(svg).toContain('width="210mm"')
})

/** A canvas whose context records calls and style writes, and whose blob is `blob`. */
function pngCanvas(blob: Blob) {
    const calls: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
        get: (t, p: string) => (p in t ? t[p] : (...a: unknown[]) => void calls.push(`${p}(${a.join(',')})`)),
        set: (t, p: string, v) => ((t[p] = v), calls.push(`${p}=${v}`), true),
    })
    const canvas = {
        width: 0,
        height: 0,
        getContext: () => ctx,
        toBlob: (cb: (b: Blob | null) => void, type: string) => (calls.push(`toBlob ${type}`), cb(blob)),
    } as unknown as HTMLCanvasElement
    return { calls, canvas }
}

test('renderPng of line art paints the sheet in the paper color, then multiplies the pens over it', async () => {
    const blob = new Blob(['x'], { type: 'image/png' })
    const { calls, canvas } = pngCanvas(blob)
    const pens = [
        { color: '#ff0000', widthMm: 0.5 },
        { color: '#0000ff', widthMm: 0.5 },
    ]
    const geometry = packGeometry([
        { pen: 1, points: [0, 0, 10, 10] },
        { pen: 2, points: [0, 5, 10, 5] },
    ])
    expect(await renderPng(input({ pens, geometry }), { w: 100, h: 50 }, 96, () => canvas)).toBe(blob)
    const sheet = calls.indexOf('fillRect(0,0,378,189)')
    expect(calls[sheet - 1]).toBe('fillStyle=#eeddcc')
    expect(sheet).toBeGreaterThan(calls.findIndex((c) => c.startsWith('clearRect(')))
    expect(calls.indexOf('globalCompositeOperation=multiply')).toBeGreaterThan(sheet)
    expect(calls.indexOf('strokeStyle=#ff0000')).toBeGreaterThan(calls.indexOf('globalCompositeOperation=multiply'))
})

test('renderPng in color mode paints the sheet white then the art, and encodes a PNG', async () => {
    const blob = new Blob(['x'], { type: 'image/png' })
    const { calls, canvas } = pngCanvas(blob)
    const tool = { ...gridTool, color: (t) => t.rect(0, 0, 5, 5, { fill: '#000' }) } as AnyTool
    expect(await renderPng(input({ mode: 'color', tool, data: {} }), { w: 100, h: 50 }, 96, () => canvas)).toBe(blob)
    expect(canvas.width).toBe(378)
    const sheet = calls.indexOf('fillRect(0,0,378,189)')
    expect(calls[sheet - 1]).toBe('fillStyle=#ffffff')
    expect(sheet).toBeGreaterThan(calls.findIndex((c) => c.startsWith('clearRect(')))
    expect(calls.some((c) => c.includes('eeddcc') || c.includes('multiply'))).toBe(false)
    expect(calls).toContain('toBlob image/png')
})

test('a null blob is an ExportError', async () => {
    const canvas = {
        getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }),
        toBlob: (cb: (b: Blob | null) => void) => cb(null),
    } as unknown as HTMLCanvasElement
    await expect(renderPng(input(), { w: 10, h: 10 }, 96, () => canvas)).rejects.toThrow(
        'The PNG could not be encoded.'
    )
})

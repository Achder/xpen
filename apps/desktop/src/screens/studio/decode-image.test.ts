import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { decodeImage } from './decode-image'

const calls: string[] = []
const ctx = {
    fillStyle: '',
    fillRect: vi.fn((...a: number[]) => calls.push(`fillRect:${ctx.fillStyle}:${a.join(',')}`)),
    drawImage: vi.fn((_b: unknown, ...a: number[]) => calls.push(`drawImage:${a.join(',')}`)),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })),
}

beforeEach(() => {
    calls.length = 0
    vi.clearAllMocks()
    class FakeCanvas {
        constructor(
            public width: number,
            public height: number
        ) {}
        getContext() {
            return ctx
        }
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
})
afterEach(() => vi.unstubAllGlobals())

const file = new File(['x'], 'big.png', { type: 'image/png', lastModified: 7 })

test('a 3200x1600 bitmap is drawn at 1600x800 and closed', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 3200, height: 1600, close }))
    const img = await decodeImage(file)
    expect([img.width, img.height]).toEqual([1600, 800])
    expect(img.pixels.length).toBe(1600 * 800 * 4)
    expect(img.id).toBe(`big.png:${file.size}:7:1600x800`)
    expect(img.name).toBe('big.png')
    expect(calls).toContain('drawImage:0,0,1600,800')
    expect(close).toHaveBeenCalled()
})

test('a small image is not upscaled', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 40, height: 20, close: vi.fn() }))
    const img = await decodeImage(file)
    expect([img.width, img.height]).toEqual([40, 20])
})

test('the canvas is filled white before the image is drawn', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 10, height: 10, close: vi.fn() }))
    await decodeImage(file)
    expect(calls[0]).toBe('fillRect:#ffffff:0,0,10,10')
    expect(calls[1]).toMatch(/^drawImage/)
})

test('a decode failure throws a readable message', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad')))
    await expect(decodeImage(file)).rejects.toThrow('Could not read this image.')
})

test('falls back to a DOM canvas without OffscreenCanvas', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4, height: 4, close: vi.fn() }))
    const spy = vi.spyOn(document, 'createElement').mockReturnValue({ getContext: () => ctx } as never)
    const img = await decodeImage(file)
    expect(spy).toHaveBeenCalledWith('canvas')
    expect(img.width).toBe(4)
    spy.mockRestore()
})

import type { ImageValue } from '@xpen/tools'

/** Longest side, in pixels, an image is scaled down to. */
export const MAX_IMAGE_PX = 1600

const FAILURE = 'Could not read this image.'

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

function makeContext(w: number, h: number): Canvas2D {
    const canvas: OffscreenCanvas | HTMLCanvasElement =
        typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d') as Canvas2D | null
    if (!ctx) throw new Error('no 2d context')
    return ctx
}

/** Decodes an image file to RGBA pixels, scaled to at most MAX_IMAGE_PX on the long side, on a white background. */
export async function decodeImage(file: File): Promise<ImageValue> {
    try {
        const bitmap = await createImageBitmap(file)
        try {
            const scale = Math.min(1, MAX_IMAGE_PX / Math.max(bitmap.width, bitmap.height))
            const width = Math.max(1, Math.round(bitmap.width * scale))
            const height = Math.max(1, Math.round(bitmap.height * scale))
            const ctx = makeContext(width, height)
            // Transparency reads as paper.
            ctx.fillStyle = '#ffffff'
            ctx.fillRect(0, 0, width, height)
            ctx.drawImage(bitmap, 0, 0, width, height)
            const { data } = ctx.getImageData(0, 0, width, height)
            return {
                id: `${file.name}:${file.size}:${file.lastModified}:${width}x${height}`,
                name: file.name,
                width,
                height,
                pixels: data,
            }
        } finally {
            bitmap.close()
        }
    } catch {
        throw new Error(FAILURE)
    }
}

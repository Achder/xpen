import { createCanvasTarget, createSvgTarget } from '@xpen/vector'
import { lineArtSvg } from '@xpen/vector/line-art-svg'
import { unpackGeometry } from '@xpen/vector/packed'
import type { Size } from '@xpen/vector/types'
import { artPlacement } from './art-placement'
import { colorClip, drawArt, type ArtInput } from './draw-art'

export const PNG_DPI_OPTIONS = [96, 150, 300, 600] as const
export const DEFAULT_PNG_DPI = 300
export const MAX_PNG_PIXELS = 100_000_000
export const MAX_PNG_SIDE = 16384

const MM_PER_INCH = 25.4

export class ExportError extends Error {}

/** The sheet's size in pixels at `dpi`. */
export function pngSize(sheet: Size, dpi: number): { w: number; h: number } {
    return { w: Math.round((sheet.w / MM_PER_INCH) * dpi), h: Math.round((sheet.h / MM_PER_INCH) * dpi) }
}

/**
 * The artwork as an mm-sized SVG: Inkscape pen layers in line art (each in its pen's color and width; no paper), the
 * clipped color version in color.
 */
export function artSvg(input: ArtInput, sheet: Size): string {
    // Sheet mm for the file: the frame origin is added only here, when the user exports.
    if (input.mode === 'lineArt')
        return lineArtSvg(unpackGeometry(input.geometry, input.frame.x, input.frame.y), sheet, { pens: input.pens })
    const target = createSvgTarget(sheet, { unit: 'mm', frame: input.frame, clip: colorClip(input) ?? undefined })
    drawArt(target, input)
    return target.toString()
}

/** The whole sheet at `dpi`: line art on the paper color, color on white. Rejects with an ExportError when it is too large or cannot be encoded. */
export async function renderPng(
    input: ArtInput,
    sheet: Size,
    dpi: number,
    createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')
): Promise<Blob> {
    const { w, h } = pngSize(sheet, dpi)
    if (w * h > MAX_PNG_PIXELS || w > MAX_PNG_SIDE || h > MAX_PNG_SIDE)
        throw new ExportError(`PNG would be ${w} × ${h} px — choose a lower resolution.`)
    const canvas = createCanvas()
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new ExportError('The PNG could not be drawn.')
    const target = createCanvasTarget(canvas)
    // begin clears the canvas, so paint the paper after it.
    target.begin(1)
    ctx.fillStyle = input.mode === 'lineArt' ? input.paper : '#ffffff'
    ctx.fillRect(0, 0, w, h)
    const { clip, transform } = artPlacement(input.mode, input.frame, w / sheet.w, { x: 0, y: 0 }, colorClip(input))
    if (clip) {
        ctx.beginPath()
        ctx.rect(clip.x, clip.y, clip.w, clip.h)
        ctx.clip()
    }
    ctx.setTransform(...transform)
    drawArt(target, input)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new ExportError('The PNG could not be encoded.')
    return blob
}

import { isMulti } from '../border'
import type { ParamValue, ParamValues, ToolMessage } from '../define'
import { ellipseOutline } from '../ellipse'
import { defineNode, type ShapeLines, type ShapePaints } from '../graph/types'
import { kindPensNode } from '../nodes/kind-pens'
import { shapeGeometry } from '../nodes/ramp-colours'
import { occlude } from '../occlude'
import { OUTLINE_FONTS, getFont } from '../wordy/fonts'
import { HERSHEY_FONTS, hersheyBaseline, hersheySkipped, hersheyText } from '../wordy/hershey'
import { glyphOutlines, middleBaseline, missingChars, textWidth } from '../wordy/outline'
import { makeWarp, warpLines } from './warp'

const heading = 'Heading'
const style = 'Style'
const transform = 'Transform'
const body = 'Body'
const layout = 'Layout'
const decoration = 'Decoration'
const colors = 'Color'

const FONTS = [...OUTLINE_FONTS.map(({ value, label }) => ({ value, label })), ...HERSHEY_FONTS]
const isHershey = (font: string) => HERSHEY_FONTS.some((f) => f.value === font)
const outlineHeading = (p: Record<string, ParamValue>) => !isHershey(p.headingFont as string)

/** The params of the Text tool, in panel order: the template takes their order, defaults, resets, hints and rules. */
export const textSheet = {
    heading: {
        kind: 'text',
        label: 'Heading',
        hint: 'The big title text. Press Enter to start a new line.',
        section: heading,
        default: 'Plotted',
        maxLength: 200,
        multiline: true,
    },
    headingFont: {
        kind: 'select',
        label: 'Font',
        hint: 'The typeface of the heading.',
        section: heading,
        options: FONTS,
        default: 'abril-fatface',
    },
    headingSize: {
        kind: 'number',
        visual: 'size',
        label: 'Size',
        hint: 'How tall the heading letters are.',
        unit: 'mm',
        section: heading,
        min: 4,
        max: 150,
        default: 40,
        step: 0.5,
    },
    letterSpacing: {
        kind: 'number',
        visual: 'spacing',
        label: 'Letter Spacing',
        hint: 'How much space sits between the heading letters.',
        section: heading,
        min: -0.2,
        max: 1,
        default: 0,
        step: 0.01,
    },
    headingLeading: {
        kind: 'number',
        visual: 'spacing',
        label: 'Line Height',
        hint: 'How far apart the heading lines are, as a part of the letter size.',
        section: heading,
        min: 0.6,
        max: 2,
        default: 1,
        step: 0.01,
    },

    headingStyle: {
        kind: 'select',
        label: 'Style',
        hint: 'Draws the heading letters as outlines, hatched or both.',
        section: style,
        options: [
            { value: 'outline', label: 'Outline', glyph: 'outline' },
            { value: 'hatch', label: 'Outline + Hatch', glyph: 'hatch' },
            { value: 'cross', label: 'Outline + Cross-Hatch', glyph: 'cross' },
            { value: 'hatchOnly', label: 'Hatch Only', glyph: 'hatchOnly' },
        ],
        default: 'outline',
        visibleWhen: outlineHeading,
    },
    hatchSpacing: {
        kind: 'number',
        visual: 'spacing',
        label: 'Hatch Spacing',
        hint: 'How far apart the hatch lines inside the letters are.',
        unit: 'mm',
        section: style,
        min: 0.3,
        max: 5,
        default: 0.8,
        step: 0.05,
        visibleWhen: (p: Record<string, ParamValue>) => outlineHeading(p) && p.headingStyle !== 'outline',
    },
    hatchAngle: {
        kind: 'number',
        visual: 'hatch',
        label: 'Hatch Angle',
        hint: 'The direction of the hatch lines inside the letters.',
        unit: '°',
        control: 'dial',
        section: style,
        min: 0,
        max: 180,
        default: 45,
        step: 1,
        visibleWhen: (p: Record<string, ParamValue>) => outlineHeading(p) && p.headingStyle !== 'outline',
    },
    shadow: {
        kind: 'number',
        visual: 'offset',
        label: 'Shadow',
        hint: 'How far a drop shadow sits behind the heading.',
        unit: 'mm',
        section: style,
        min: 0,
        max: 8,
        default: 0,
        step: 0.1,
        reset: 0,
        visibleWhen: outlineHeading,
    },
    shadowAngle: {
        kind: 'number',
        label: 'Shadow Angle',
        hint: 'The direction in which the shadow falls.',
        unit: '°',
        control: 'dial',
        section: style,
        min: 0,
        max: 360,
        default: 45,
        step: 1,
        visibleWhen: (p: Record<string, ParamValue>) => outlineHeading(p) && (p.shadow as number) > 0,
    },

    width: {
        kind: 'number',
        visual: 'stretch',
        label: 'Width',
        hint: 'Stretches or squeezes the heading from side to side.',
        section: transform,
        min: 0.3,
        max: 3,
        default: 1,
        step: 0.01,
        reset: 1,
    },
    skew: {
        kind: 'number',
        label: 'Skew',
        hint: 'Leans the heading letters to the left or right.',
        unit: '°',
        control: 'dial',
        section: transform,
        min: -45,
        max: 45,
        default: 0,
        step: 0.5,
        reset: 0,
    },
    taper: {
        kind: 'number',
        visual: 'taper',
        label: 'Taper',
        hint: 'Makes the heading grow taller from one end to the other.',
        section: transform,
        min: -1,
        max: 1,
        default: 0,
        step: 0.01,
        reset: 0,
    },
    waveAmplitude: {
        kind: 'number',
        visual: 'amplitude',
        label: 'Wave',
        hint: 'How high the heading waves up and down.',
        unit: 'mm',
        section: transform,
        min: 0,
        max: 30,
        default: 0,
        step: 0.1,
        reset: 0,
    },
    waveLength: {
        kind: 'number',
        label: 'Wave Length',
        hint: 'How long one wave along the heading is.',
        unit: 'mm',
        section: transform,
        min: 5,
        max: 300,
        default: 80,
        step: 1,
        visibleWhen: (p: Record<string, ParamValue>) => (p.waveAmplitude as number) > 0,
    },
    bend: {
        kind: 'number',
        visual: 'bend',
        label: 'Bend',
        hint: 'Bends the heading into an arch or a smile.',
        section: transform,
        min: -1,
        max: 1,
        default: 0,
        step: 0.01,
        reset: 0,
    },
    rotation: {
        kind: 'number',
        label: 'Rotation',
        hint: 'Turns the heading around its center.',
        unit: '°',
        control: 'dial',
        section: transform,
        min: -180,
        max: 180,
        default: 0,
        step: 0.5,
        reset: 0,
    },

    body: {
        kind: 'text',
        label: 'Text',
        hint: 'The body text. Press Enter to start a new paragraph.',
        section: body,
        default:
            'Drawn line by line with a pen on paper. Each letter is a single stroke, so small text stays crisp.\n\nPress Enter for a new paragraph.',
        maxLength: 4000,
        multiline: true,
    },
    bodyFont: {
        kind: 'select',
        label: 'Font',
        hint: 'The typeface of the body text.',
        section: body,
        options: FONTS,
        default: 'futural',
    },
    bodySize: {
        kind: 'number',
        visual: 'size',
        label: 'Size',
        hint: 'How tall the body text letters are.',
        unit: 'mm',
        section: body,
        min: 2,
        max: 30,
        default: 5,
        step: 0.1,
    },
    bodyLeading: {
        kind: 'number',
        visual: 'spacing',
        label: 'Line Height',
        hint: 'How far apart the body text lines are, as a part of the letter size.',
        section: body,
        min: 0.8,
        max: 3,
        default: 1.5,
        step: 0.01,
    },
    bodyWidth: {
        kind: 'number',
        label: 'Text Width',
        hint: 'How wide the body text column is, as a part of the frame width.',
        section: body,
        min: 0.1,
        max: 1,
        default: 0.75,
        step: 0.01,
        reset: 0.75,
    },

    align: {
        kind: 'select',
        label: 'Align',
        hint: 'Lines up the heading and text on the left, center or right.',
        section: layout,
        options: [
            { value: 'left', label: 'Left', glyph: 'alignLeft' },
            { value: 'center', label: 'Center', glyph: 'alignCenter' },
            { value: 'right', label: 'Right', glyph: 'alignRight' },
        ],
        default: 'center',
    },
    headingPosition: {
        kind: 'point',
        label: 'Heading Position',
        hint: 'Where the heading sits. Drag the dot on the sheet.',
        section: layout,
        default: { x: 0.5, y: 0.3 },
    },
    bodyPosition: {
        kind: 'point',
        label: 'Text Position',
        hint: 'Where the body text starts. Drag the dot on the sheet.',
        section: layout,
        default: { x: 0.5, y: 0.5 },
    },

    underline: {
        kind: 'select',
        label: 'Underline',
        hint: 'Draws a line under each heading line.',
        section: decoration,
        options: [
            { value: 'none', label: 'None', glyph: 'none' },
            { value: 'line', label: 'Line', glyph: 'line' },
            { value: 'double', label: 'Double', glyph: 'double' },
            { value: 'wave', label: 'Wave', glyph: 'wave' },
        ],
        default: 'none',
    },
    frame: {
        kind: 'select',
        label: 'Frame',
        hint: 'Draws a box or brackets around the heading.',
        section: decoration,
        options: [
            { value: 'none', label: 'None', glyph: 'none' },
            { value: 'box', label: 'Box', glyph: 'box' },
            { value: 'double', label: 'Double Box', glyph: 'doubleBox' },
            { value: 'brackets', label: 'Brackets', glyph: 'brackets' },
        ],
        default: 'none',
    },
    framePadding: {
        kind: 'number',
        visual: 'margin',
        label: 'Frame Padding',
        hint: 'How much space sits between the heading and its frame.',
        unit: 'mm',
        section: decoration,
        min: 0,
        max: 30,
        default: 5,
        step: 0.5,
        visibleWhen: (p: Record<string, ParamValue>) => p.frame !== 'none',
    },
    divider: {
        kind: 'select',
        label: 'Divider',
        hint: 'A small ornament below the heading.',
        section: decoration,
        options: [
            { value: 'none', label: 'None', glyph: 'none' },
            { value: 'line', label: 'Line', glyph: 'line' },
            { value: 'double', label: 'Double Line', glyph: 'double' },
            { value: 'dots', label: 'Dots', glyph: 'dots' },
            { value: 'diamond', label: 'Diamond', glyph: 'diamond' },
            { value: 'wave', label: 'Wave', glyph: 'wave' },
        ],
        default: 'diamond',
    },
    dividerGap: {
        kind: 'number',
        visual: 'offset',
        label: 'Divider Gap',
        hint: 'How far below the heading the divider sits.',
        unit: 'mm',
        section: decoration,
        min: 0,
        max: 60,
        default: 10,
        step: 0.5,
        visibleWhen: (p: Record<string, ParamValue>) => p.divider !== 'none',
    },

    background: {
        kind: 'color',
        label: 'Background',
        hint: 'The paper color.',
        section: colors,
        only: 'color',
        default: '#f4efe4',
    },
    headingColor: {
        kind: 'color',
        label: 'Heading',
        hint: 'The ink color of the heading.',
        section: colors,
        only: 'color',
        default: '#1d2a5b',
    },
    shadowColor: {
        kind: 'color',
        label: 'Shadow',
        hint: 'The ink color of the shadow.',
        section: colors,
        only: 'color',
        default: '#e0643c',
    },
    bodyColor: {
        kind: 'color',
        label: 'Text',
        hint: 'The ink color of the body text.',
        section: colors,
        only: 'color',
        default: '#2b2b2b',
    },
    decorationColor: {
        kind: 'color',
        label: 'Decoration',
        hint: 'The ink color of underlines, frames and dividers.',
        section: colors,
        only: 'color',
        default: '#e0643c',
    },
    strokeWidth: {
        kind: 'number',
        visual: 'stroke',
        label: 'Stroke Width',
        hint: 'How thick the drawn lines look in the preview.',
        unit: 'mm',
        section: colors,
        only: 'color',
        min: 0.1,
        max: 2,
        default: 0.35,
        step: 0.05,
    },
    headingPen: {
        kind: 'pen',
        label: 'Heading Pen',
        hint: 'The pen that draws the heading outline.',
        section: 'Pens',
        default: 1,
        visibleWhen: (p: Record<string, ParamValue>) =>
            isMulti(p) && (!outlineHeading(p) || p.headingStyle !== 'hatchOnly'),
    },
    hatchPen: {
        kind: 'pen',
        label: 'Hatch Pen',
        hint: 'The pen that draws the hatch inside the letters.',
        section: 'Pens',
        default: 1,
        visibleWhen: (p: Record<string, ParamValue>) =>
            isMulti(p) && outlineHeading(p) && p.headingStyle !== undefined && p.headingStyle !== 'outline',
    },
    shadowPen: {
        kind: 'pen',
        label: 'Shadow Pen',
        hint: 'The pen that draws the shadow.',
        section: 'Pens',
        default: 1,
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && outlineHeading(p) && (p.shadow as number) > 0,
    },
    bodyPen: {
        kind: 'pen',
        label: 'Text Pen',
        hint: 'The pen that draws the body text.',
        section: 'Pens',
        default: 1,
        visibleWhen: isMulti,
    },
    decorationPen: {
        kind: 'pen',
        label: 'Decoration Pen',
        hint: 'The pen that draws the underline, frame and divider.',
        section: 'Pens',
        default: 1,
        visibleWhen: isMulti,
    },
} as const

/** The params of the text blocks: the keys of the sheet that shape the lines, with the same specs. */
const blocksParams = {
    heading: textSheet.heading,
    headingFont: textSheet.headingFont,
    headingSize: textSheet.headingSize,
    letterSpacing: textSheet.letterSpacing,
    headingLeading: textSheet.headingLeading,
    shadow: textSheet.shadow,
    shadowAngle: textSheet.shadowAngle,
    width: textSheet.width,
    skew: textSheet.skew,
    taper: textSheet.taper,
    waveAmplitude: textSheet.waveAmplitude,
    waveLength: textSheet.waveLength,
    bend: textSheet.bend,
    rotation: textSheet.rotation,
    body: textSheet.body,
    bodyFont: textSheet.bodyFont,
    bodySize: textSheet.bodySize,
    bodyLeading: textSheet.bodyLeading,
    bodyWidth: textSheet.bodyWidth,
    align: textSheet.align,
    headingPosition: textSheet.headingPosition,
    bodyPosition: textSheet.bodyPosition,
    underline: textSheet.underline,
    frame: textSheet.frame,
    framePadding: textSheet.framePadding,
    divider: textSheet.divider,
    dividerGap: textSheet.dividerGap,
}

type P = ParamValues<typeof blocksParams>

/** Everything the line art and the color preview draw, in frame mm. */
interface Data {
    /** Heading glyphs: closed contours for an outline font, strokes for a Hershey font. */
    heading: number[][]
    headingClosed: boolean
    /** Shadow lines not hidden by the heading. */
    shadow: number[][]
    /** Whole shadow contours, for the color preview. */
    shadowFill: number[][]
    body: number[][]
    bodyClosed: boolean
    decoration: number[][]
    /** Some text or decoration reaches outside the frame (clipped there). */
    overflow: boolean
}

type Lines = number[][]

const shift = (lines: Lines, dx: number, dy: number): Lines =>
    lines.map((l) => l.map((v, i) => (i % 2 === 0 ? v + dx : v + dy)))

function bounds(lines: readonly Lines[]): { x0: number; y0: number; x1: number; y1: number } | null {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const group of lines) {
        for (const l of group) {
            for (let i = 0; i + 1 < l.length; i += 2) {
                x0 = Math.min(x0, l[i])
                x1 = Math.max(x1, l[i])
                y0 = Math.min(y0, l[i + 1])
                y1 = Math.max(y1, l[i + 1])
            }
        }
    }
    return x0 <= x1 ? { x0, y0, x1, y1 } : null
}

/** True when some point lies outside the frame. */
function outside(lines: readonly Lines[], frame: { w: number; h: number }): boolean {
    const b = bounds(lines)
    const eps = 1e-6
    return b !== null && (b.x0 < -eps || b.y0 < -eps || b.x1 > frame.w + eps || b.y1 > frame.h + eps)
}

const rect = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]

/** A horizontal sine line from x0 to x1 about y. */
function waveLine(x0: number, x1: number, y: number, amplitude: number, length: number): number[] {
    const n = Math.max(2, Math.ceil((x1 - x0) / 0.5))
    const out: number[] = []
    for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / n
        out.push(x, y + amplitude * Math.sin((2 * Math.PI * (x - x0)) / length))
    }
    return out
}

/** One line of text centered on (cx, cy): its lines, its advance width and its baseline. */
function setLine(font: string, text: string, cx: number, cy: number, size: number, spacing = 0) {
    if (isHershey(font)) {
        const r = hersheyText(font, text, cx, cy, size, 0, spacing)
        return { lines: r.lines, width: r.width, baseline: hersheyBaseline(cy, size) }
    }
    const f = getFont(font)
    const width = textWidth(f, text, size, spacing)
    const baseline = middleBaseline(f, cy, size)
    return { lines: glyphOutlines(f, text, cx - width / 2, baseline, size, 0.05, spacing), width, baseline }
}

function measure(font: string, text: string, size: number): number {
    return isHershey(font) ? hersheyText(font, text, 0, 0, size, 0).width : textWidth(getFont(font), text, size)
}

/** Greedy word wrap of each paragraph to `maxWidth`; an empty paragraph is an empty line. */
export function wrap(text: string, maxWidth: number, width: (s: string) => number): string[] {
    const out: string[] = []
    for (const paragraph of text.split('\n')) {
        const words = paragraph.split(/\s+/).filter((w) => w !== '')
        let line = ''
        for (const word of words) {
            const next = line === '' ? word : `${line} ${word}`
            if (line !== '' && width(next) > maxWidth) {
                out.push(line)
                line = word
            } else line = next
        }
        out.push(line)
    }
    // trailing empty lines take room but draw nothing
    while (out.length > 0 && out[out.length - 1] === '') out.pop()
    return out
}

/** Heading, underline and frame about (0, 0), before the transforms. */
function headingBlock(p: P) {
    const rows = p.heading.split('\n')
    const size = p.headingSize
    const step = size * p.headingLeading
    const set = rows.map((t, i) => setLine(p.headingFont, t, 0, i * step, size, p.letterSpacing))
    const blockWidth = Math.max(0, ...set.map((s) => s.width))
    const dy = -((rows.length - 1) * step) / 2

    let glyphs: Lines = []
    const decoration: Lines = []
    set.forEach((s, i) => {
        const dx =
            p.align === 'left' ? (s.width - blockWidth) / 2 : p.align === 'right' ? (blockWidth - s.width) / 2 : 0
        glyphs = glyphs.concat(shift(s.lines, dx, dy))
        if (p.underline === 'none' || s.width === 0) return
        const [x0, x1] = [dx - s.width / 2, dx + s.width / 2]
        const y = s.baseline + dy + 0.12 * size
        if (p.underline === 'wave') decoration.push(waveLine(x0, x1, y, 0.035 * size, 0.3 * size))
        else {
            decoration.push([x0, y, x1, y])
            if (p.underline === 'double') decoration.push([x0, y + 0.07 * size, x1, y + 0.07 * size])
        }
    })

    const ink = bounds([glyphs, decoration])
    if (ink && p.frame !== 'none') {
        const pad = p.framePadding
        const [x0, y0, x1, y1] = [ink.x0 - pad, ink.y0 - pad, ink.x1 + pad, ink.y1 + pad]
        if (p.frame === 'box' || p.frame === 'double') decoration.push(rect(x0, y0, x1, y1))
        if (p.frame === 'double') {
            const g = Math.max(1, size * 0.04)
            decoration.push(rect(x0 - g, y0 - g, x1 + g, y1 + g))
        }
        if (p.frame === 'brackets') {
            const arm = Math.min((y1 - y0) / 4, (x1 - x0) / 4, size * 0.3)
            decoration.push([x0 + arm, y0, x0, y0, x0, y1, x0 + arm, y1])
            decoration.push([x1 - arm, y0, x1, y0, x1, y1, x1 - arm, y1])
        }
    }
    return { glyphs, decoration }
}

/** The divider lines centered on (cx, cy) and its height. */
function dividerLines(kind: string, cx: number, cy: number, width: number): { lines: Lines; height: number } {
    const [x0, x1] = [cx - width / 2, cx + width / 2]
    switch (kind) {
        case 'line':
            return { lines: [[x0, cy, x1, cy]], height: 1 }
        case 'double':
            return {
                lines: [
                    [x0, cy - 0.7, x1, cy - 0.7],
                    [x0, cy + 0.7, x1, cy + 0.7],
                ],
                height: 2.4,
            }
        case 'dots': {
            const lines: Lines = []
            for (const k of [-1, 0, 1]) {
                const ring = ellipseOutline(cx + k * 4, cy, 0.6, 0.6, 0)
                if (ring) lines.push(ring)
            }
            return { lines, height: 1.2 }
        }
        case 'diamond': {
            const d = 1.8
            return {
                lines: [
                    [x0, cy, cx - d - 1.5, cy],
                    [cx - d, cy, cx, cy - d, cx + d, cy, cx, cy + d, cx - d, cy],
                    [cx + d + 1.5, cy, x1, cy],
                ],
                height: 2 * d,
            }
        }
        case 'wave':
            return { lines: [waveLine(x0, x1, cy, 1, 6)], height: 2 }
        default:
            return { lines: [], height: 0 }
    }
}

/** x of a block's center when its aligned edge (or center) is at x. */
const alignedCenter = (align: string, x: number, width: number) =>
    align === 'left' ? x + width / 2 : align === 'right' ? x - width / 2 : x

export function layoutText(p: P, frame: { w: number; h: number }): Data {
    const hersheyHeading = isHershey(p.headingFont)

    // heading: laid out about (0, 0) and transformed; its aligned edge and vertical center go to the heading position
    let glyphs: Lines = []
    let decoration: Lines = []
    const hx = p.headingPosition.x * frame.w
    if (p.heading.trim() !== '') {
        const block = headingBlock(p)
        const b = bounds([block.glyphs, block.decoration])
        if (b) {
            const w = makeWarp({
                width: p.width,
                skew: p.skew,
                taper: p.taper,
                waveAmplitude: p.waveAmplitude,
                waveLength: p.waveLength,
                bend: p.bend,
                rotation: p.rotation,
                halfWidth: Math.max(Math.abs(b.x0), Math.abs(b.x1)),
            })
            glyphs = warpLines(block.glyphs, w)
            decoration = warpLines(block.decoration, w)
        }
    }
    const hb = bounds([glyphs, decoration])
    if (hb) {
        const dx = alignedCenter(p.align, hx, hb.x1 - hb.x0) - (hb.x0 + hb.x1) / 2
        const dy = p.headingPosition.y * frame.h - (hb.y0 + hb.y1) / 2
        glyphs = shift(glyphs, dx, dy)
        decoration = shift(decoration, dx, dy)
        // the divider hangs under the heading, aligned like it
        const width = Math.max(20, (hb.x1 - hb.x0) * 0.5)
        const divider = dividerLines(p.divider, 0, 0, width)
        if (divider.height > 0) {
            const y = hb.y1 + dy + p.dividerGap + divider.height / 2
            decoration.push(...shift(divider.lines, alignedCenter(p.align, hx, width), y))
        }
    }

    // body: wrapped to the text width, its first line's top at the text position
    const bodyRows =
        p.body.trim() === '' ? [] : wrap(p.body, p.bodyWidth * frame.w, (s) => measure(p.bodyFont, s, p.bodySize))
    const bodyStep = p.bodySize * p.bodyLeading
    const bx = p.bodyPosition.x * frame.w
    const top = p.bodyPosition.y * frame.h
    let bodyLines: Lines = []
    bodyRows.forEach((row, i) => {
        if (row === '') return
        const width = measure(p.bodyFont, row, p.bodySize)
        const cy = top + i * bodyStep + p.bodySize / 2
        bodyLines = bodyLines.concat(setLine(p.bodyFont, row, alignedCenter(p.align, bx, width), cy, p.bodySize).lines)
    })

    let shadow: Lines = []
    let shadowFill: Lines = []
    if (!hersheyHeading && glyphs.length > 0 && p.shadow > 0) {
        const rad = (p.shadowAngle * Math.PI) / 180
        shadowFill = shift(glyphs, p.shadow * Math.cos(rad), p.shadow * Math.sin(rad))
        shadow = occlude([{ lines: shadowFill }, { lines: [], fill: glyphs }], frame)
    }

    return {
        heading: glyphs,
        headingClosed: !hersheyHeading,
        shadow,
        shadowFill,
        body: bodyLines,
        bodyClosed: !isHershey(p.bodyFont),
        decoration,
        overflow: outside([glyphs, decoration, bodyLines, shadow], frame),
    }
}

/**
 * A heading (warped, with its shadow and decoration) and a wrapped body text, placed on the sheet. Parts and shapes:
 * 0 heading, 1 shadow, 2 body, 3 decoration.
 */
export const textBlocksNode = defineNode({
    type: 'text-blocks',
    name: 'Text',
    category: 'source',
    inputs: [],
    output: 'shapes',
    params: blocksParams,
    // The heading turns and grows about its position (its dot on the sheet).
    canvas: (p, frame) => {
        const center = { x: p.headingPosition.x * frame.w, y: p.headingPosition.y * frame.h }
        return p.heading.trim() === ''
            ? []
            : [
                  { kind: 'rotate', label: 'Heading rotation', key: 'rotation', sign: 1, center },
                  { kind: 'scale', label: 'Heading size', key: 'headingSize', center },
              ]
    },
    // the shadow removes hidden lines, so layout runs off the main thread
    worker: true,
    prepareDeps: [
        'heading',
        'headingFont',
        'headingSize',
        'letterSpacing',
        'headingLeading',
        'shadow',
        'shadowAngle',
        'width',
        'skew',
        'taper',
        'waveAmplitude',
        'waveLength',
        'bend',
        'rotation',
        'body',
        'bodyFont',
        'bodySize',
        'bodyLeading',
        'bodyWidth',
        'align',
        'headingPosition',
        'bodyPosition',
        'underline',
        'frame',
        'framePadding',
        'divider',
        'dividerGap',
    ],
    prepareUsesFrame: true,

    prepare: (p, { frame }) => layoutText(p, frame),

    // the lines are listed at the first read
    lineArt(_p, _ctx, _inputs, data): ShapeLines {
        const { heading, headingClosed, shadow, body, decoration } = data
        let lines: ShapeLines['lines'] | undefined
        const build = () =>
            [heading, shadow, body, decoration].flatMap((ls, part) =>
                ls.filter((points) => points.length >= 2).map((points) => ({ part, points }))
            )
        return {
            count: 4,
            get lines() {
                return (lines ??= build())
            },
            hides: false,
            // Hatch fills the heading only: with no area it must not take the closed lines of the other parts
            fills: headingClosed ? [heading] : [],
            prepared: true,
        }
    },

    // the whole shadow lies behind the heading; the stroke width of a colour node is in mm
    paints(_p, _ctx, _inputs, data): ShapePaints {
        const { shadowFill, heading, headingClosed, body, bodyClosed, decoration } = data
        const shape = (t: number, lines: Lines, closed: boolean): ShapePaints['shapes'][number] => ({
            t,
            paint(target, { fill, fillOpacity }, { stroke, strokeOpacity, strokeWidth }) {
                if (lines.length === 0) return
                if (closed) target.path(lines, true, fillOpacity < 1 ? { fill, fillOpacity } : { fill })
                else {
                    const style = strokeOpacity < 1 ? { stroke, strokeWidth, strokeOpacity } : { stroke, strokeWidth }
                    target.path(lines, false, style)
                }
            },
        })
        return {
            strokeUnit: 1,
            shapes: [
                shape(0, shadowFill, true),
                shape(1 / 3, heading, headingClosed),
                shape(2 / 3, body, bodyClosed),
                shape(1, decoration, false),
            ],
        }
    },

    messages(p, d) {
        if (p.heading.trim() === '' && p.body.trim() === '') return ['Type a heading or some text.']
        const out: ToolMessage[] = []
        const check = (font: string, text: string, what: string) => {
            if (text.trim() === '') return
            const missing = isHershey(font)
                ? hersheySkipped(font, text.replace(/\n/g, ' '))
                : missingChars(getFont(font), text)
            if (missing.length > 0) out.push(`Not in the ${what} font: ${missing.join('')}`)
        }
        check(p.headingFont, p.heading, 'heading')
        check(p.bodyFont, p.body, 'text')
        if (d?.overflow)
            out.push('Part of the text is outside the frame and is not plotted. Drag it in or make it smaller.')
        return out
    },
})

// the sheet carries the rules: they read the font, the style and the shadow, which are params of other nodes
const { visibleWhen: _headingRule, ...headingPen } = textSheet.headingPen
const { visibleWhen: _hatchRule, ...hatchPen } = textSheet.hatchPen
const { visibleWhen: _shadowRule, ...shadowPen } = textSheet.shadowPen
const { visibleWhen: _bodyRule, ...bodyPen } = textSheet.bodyPen
const { visibleWhen: _decorationRule, ...decorationPen } = textSheet.decorationPen

/** Gives each part of Text a pen, in part order; the hatch is the part that Hatch adds after them. */
export const textPensNode = kindPensNode(
    'text-pens',
    'Text Pens',
    ['headingPen', 'shadowPen', 'bodyPen', 'decorationPen', 'hatchPen'],
    { headingPen, hatchPen, shadowPen, bodyPen, decorationPen }
)

/** Draws a plain background, then each part of Text in its own color, as fill and as stroke. */
export const textColoursNode = defineNode({
    type: 'text-colours',
    name: 'Text Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    params: {
        background: textSheet.background,
        headingColor: textSheet.headingColor,
        shadowColor: textSheet.shadowColor,
        bodyColor: textSheet.bodyColor,
        decorationColor: textSheet.decorationColor,
        strokeWidth: textSheet.strokeWidth,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, { frame }, inputs) {
        const v = inputs.shapes
        target.rect(0, 0, frame.w, frame.h, { fill: p.background })
        // the paint order of Text
        const colors = [p.shadowColor, p.headingColor, p.bodyColor, p.decorationColor]
        const strokeWidth = p.strokeWidth * v.strokeUnit
        for (const s of v.shapes) {
            const color = colors[Math.round(s.t * 3)]
            s.paint(target, { fill: color, fillOpacity: 1 }, { stroke: color, strokeOpacity: 1, strokeWidth })
        }
    },
})

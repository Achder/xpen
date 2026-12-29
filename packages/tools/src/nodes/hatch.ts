import { defineNode, type ShapeLines } from '../graph/types'
import { packLines, unpackLines, type PackedLines } from '../occlude'
import { hatch, MAX_LINES, TOO_LARGE } from '../text/hatch'
import { linesByShape } from './shape-lines'

const section = 'Style'

/**
 * The hatch lines of all shapes, in shape order. `counts`: how many of them each shape has, -1 for a shape with no
 * area. null: no shape is hatched, the line art gives its input.
 */
type Data = { lines: PackedLines; counts: Int32Array } | null

/** At least a triangle whose last point is its first. */
const isClosed = (l: readonly number[]) => l.length >= 8 && l[0] === l[l.length - 2] && l[1] === l[l.length - 1]

/**
 * True when the contours close together: each point that starts one also ends one. A row and the edges that close it
 * below (Fill Below) do, an open row alone does not.
 */
function closeTogether(contours: readonly number[][]): boolean {
    const open = new Map<string, number>()
    const add = (x: number, y: number, n: number) => open.set(`${x},${y}`, (open.get(`${x},${y}`) ?? 0) + n)
    for (const c of contours) {
        add(c[0], c[1], 1)
        add(c[c.length - 2], c[c.length - 1], -1)
    }
    return [...open.values()].every((n) => n === 0)
}

/** The contours that hold the area of each shape; empty for a shape with no area. */
function areasOf(v: ShapeLines): number[][][] {
    const fills = v.fills
    if (!fills) return linesByShape(v).map((ls) => ls.filter(isClosed))
    return Array.from({ length: v.shapeCount ?? v.count }, (_, s) => {
        const area = fills[s] ?? []
        return closeTogether(area) ? area : []
    })
}

/**
 * Fills the closed areas of the shapes with parallel lines, on a grid from the sheet origin. The hatch lines are one
 * new last part and come after the lines of their shape.
 */
export const hatchNode = defineNode({
    type: 'hatch',
    name: 'Hatch',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'shapes',
    params: {
        headingStyle: {
            kind: 'select',
            label: 'Style',
            hint: 'Draws the shapes as outlines, hatched or both.',
            section,
            options: [
                { value: 'outline', label: 'Outline', glyph: 'outline' },
                { value: 'hatch', label: 'Outline + Hatch', glyph: 'hatch' },
                { value: 'cross', label: 'Outline + Cross-Hatch', glyph: 'cross' },
                { value: 'hatchOnly', label: 'Hatch Only', glyph: 'hatchOnly' },
            ],
            default: 'hatch',
        },
        hatchSpacing: {
            kind: 'number',
            visual: 'spacing',
            label: 'Hatch Spacing',
            hint: 'How far apart the hatch lines inside the shapes are.',
            unit: 'mm',
            section,
            min: 0.3,
            max: 5,
            default: 0.8,
            step: 0.05,
        },
        hatchAngle: {
            kind: 'number',
            visual: 'hatch',
            label: 'Hatch Angle',
            hint: 'The direction of the hatch lines inside the shapes.',
            unit: '°',
            control: 'dial',
            section,
            min: 0,
            max: 180,
            default: 45,
            step: 1,
        },
    },
    worker: true,
    prepareDeps: ['headingStyle', 'hatchSpacing', 'hatchAngle'],

    prepare(p, _ctx, inputs): Data {
        if (p.headingStyle === 'outline') return null
        const lines: number[][] = []
        const counts = areasOf(inputs.shapes).map((area) => {
            if (area.length === 0) return -1
            const before = lines.length
            for (const l of hatch(area, p.hatchSpacing, p.hatchAngle)) lines.push(l)
            if (p.headingStyle === 'cross')
                for (const l of hatch(area, p.hatchSpacing, p.hatchAngle + 90)) lines.push(l)
            if (lines.length > MAX_LINES) throw new RangeError(TOO_LARGE)
            return lines.length - before
        })
        return counts.some((n) => n >= 0) ? { lines: packLines(lines), counts: Int32Array.from(counts) } : null
    },

    lineArt(p, _ctx, inputs, data): ShapeLines {
        const v = inputs.shapes
        if (!data) return v
        // The hatch has a part of its own, so where shapes hide, every line must name its shape: without it Hidden
        // Lines takes the hatch as one more shape, in front of all.
        const named = v.hides || v.shapeCount !== undefined
        let lines: ShapeLines['lines'] | undefined
        let fills: ShapeLines['fills']
        const build = () => {
            const out: ShapeLines['lines'] = []
            const add = (part: number, points: number[], shape: number) =>
                out.push(named ? { part, points, shape } : { part, points })
            const hatchLines = unpackLines(data.lines)
            const parts: number[][] = []
            let at = 0
            linesByShape(v, parts).forEach((ls, s) => {
                const n = data.counts[s] ?? -1
                if (n < 0 || p.headingStyle !== 'hatchOnly') ls.forEach((l, i) => add(parts[s][i], l, s))
                for (const end = at + Math.max(0, n); at < end; at++) add(v.count, hatchLines[at].points, s)
            })
            return out
        }
        return {
            count: v.count + 1,
            shapeCount: named ? (v.shapeCount ?? v.count) : undefined,
            get lines() {
                return (lines ??= build())
            },
            hides: v.hides,
            below: v.below,
            // a shape that hides with its lines still hides with those alone, not with its hatch
            get fills() {
                return v.fills ?? (v.hides ? (fills ??= linesByShape(v)) : undefined)
            },
            // pen 1, so that no line is without a pen; a pens node with more pens than `count` gives the hatch the
            // next pen of its list
            pens: v.pens && [...v.pens, 1],
            cut: v.cut,
            // "Hatch Only" draws no lines of the hatched shapes, so a draft leaves out none of their points
            leftOut: v.leftOut && { ...v.leftOut, lines: p.headingStyle === 'hatchOnly' ? 0 : v.leftOut.lines },
        }
    },
})

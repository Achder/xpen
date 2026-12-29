import type { Geometry } from '@xpen/vector/geometry'
import { hatch, MAX_LINES, TOO_LARGE } from '../text/hatch'
import { isMulti } from '../border'
import type { ParamValue, ToolMessage } from '../define'
import { defineNode } from '../graph/types'
import { ImportError, type ImportedDrawing } from './drawing'
import { placeDrawing, readDrawing, type Align } from './place'

const file = 'File'
const placement = 'Placement'
const isSvg = (p: Record<string, ParamValue>) =>
    typeof p.file === 'object' && p.file !== null && 'name' in p.file && /\.svg$/i.test(String(p.file.name))
const hasHatch = (p: Record<string, ParamValue>) => isSvg(p) && p.fillStyle !== 'off'

const aligns: { value: Align; label: string }[] = [
    { value: 'top-left', label: 'Top left' },
    { value: 'top', label: 'Top' },
    { value: 'top-right', label: 'Top right' },
    { value: 'left', label: 'Left' },
    { value: 'center', label: 'Center' },
    { value: 'right', label: 'Right' },
    { value: 'bottom-left', label: 'Bottom left' },
    { value: 'bottom', label: 'Bottom' },
    { value: 'bottom-right', label: 'Bottom right' },
]

export const importSheet = {
    file: {
        kind: 'file',
        label: 'File',
        section: file,
        accept: ['.svg', '.hpgl', '.plt', '.hpg'],
        hint: 'The SVG or HPGL drawing to plot.',
    },
    fillStyle: {
        kind: 'select',
        label: 'Fill',
        section: 'SVG Fill',
        default: 'off',
        visibleWhen: isSvg,
        options: [
            { value: 'off', label: 'Outlines only' },
            { value: 'hatch', label: 'Hatch', glyph: 'hatch' },
            { value: 'cross', label: 'Cross-Hatch', glyph: 'cross' },
        ],
        hint: 'Fills solid SVG colors with plotter lines.',
    },
    hatchSpacing: {
        kind: 'number',
        label: 'Hatch Spacing',
        section: 'SVG Fill',
        unit: 'mm',
        visual: 'spacing',
        min: 0.3,
        max: 5,
        step: 0.05,
        default: 0.8,
        visibleWhen: hasHatch,
        hint: 'Distance between lines on the finished sheet, independent of drawing scale.',
    },
    hatchAngle: {
        kind: 'number',
        label: 'Hatch Angle',
        section: 'SVG Fill',
        unit: '°',
        visual: 'hatch',
        control: 'dial',
        min: 0,
        max: 180,
        step: 1,
        default: 45,
        visibleWhen: hasHatch,
        hint: 'Direction of the hatch lines on the sheet.',
    },
    drawOutlines: {
        kind: 'toggle',
        label: 'Draw Outlines',
        section: 'SVG Fill',
        default: true,
        visibleWhen: hasHatch,
        hint: 'Draws the original SVG contours as well as the fill lines.',
    },
    fit: {
        kind: 'select',
        label: 'Fit',
        section: placement,
        options: [
            { value: 'fit', label: 'Fit to frame', glyph: 'fit' },
            { value: 'actual', label: 'Actual size', glyph: 'actual' },
            { value: 'scale', label: 'Scale', glyph: 'scale' },
        ],
        default: 'fit',
        hint: 'How the drawing is sized to the frame.',
    },
    scalePct: {
        kind: 'number',
        label: 'Scale %',
        section: placement,
        min: 1,
        max: 1000,
        step: 1,
        default: 100,
        visibleWhen: (p: Record<string, ParamValue>) => p.fit === 'scale',
        hint: 'The drawing size, compared to its own size.',
        unit: '%',
        visual: 'size',
    },
    rotation: {
        kind: 'select',
        label: 'Rotation',
        section: placement,
        options: [
            { value: '0', label: '0°' },
            { value: '90', label: '90°' },
            { value: '180', label: '180°' },
            { value: '270', label: '270°' },
        ],
        default: '0',
        hint: 'Turns the drawing on the sheet in quarter turns.',
    },
    align: {
        kind: 'select',
        label: 'Align',
        section: placement,
        options: aligns,
        default: 'center',
        hint: 'Where the drawing sits in the frame.',
    },
    hiddenLayers: {
        kind: 'checklist',
        label: 'Layers',
        section: placement,
        default: [],
        hint: 'Untick a layer to leave it out of the plot.',
    },
    layerPens: {
        kind: 'penMap',
        label: 'Layer Pens',
        section: 'Pens',
        default: {},
        visibleWhen: isMulti,
        hint: 'The pen that draws each layer. HPGL layers start on their own pen; SVG layers start on pen 1.',
    },
} as const

// Crossings + rows of all hatches of one run (all fills, both cross passes): about 2 s at the limit on a fast machine.
// A line takes two crossings and its share of a row, so MAX_LINES lines need between half and three quarters of the
// budget.
const HATCH_BUDGET = 4_000_000

interface Data {
    drawing: ImportedDrawing | null
    error: string | null
}

function hiddenSet(hidden: readonly string[]) {
    return new Set(hidden)
}

export const importNode = defineNode({
    type: 'import',
    name: 'Import',
    category: 'source',
    inputs: [],
    output: 'art',
    params: importSheet,
    canvas: () => [{ kind: 'scale', label: 'Drawing scale', key: 'scalePct' }],
    // DOMParser does not exist in workers.
    worker: false,
    prepareDeps: ['file', 'fillStyle'],
    // Oversized art keeps its full extent so the plot confirm can state how much will be cut.
    clipToFrame: false,

    prepare({ file, fillStyle }): Data {
        if (!file) return { drawing: null, error: null }
        try {
            return { drawing: readDrawing(file, fillStyle !== 'off'), error: null }
        } catch (e) {
            if (e instanceof ImportError) return { drawing: null, error: e.message }
            return { drawing: null, error: `Could not read ${file.name}.` }
        }
    },

    lineArt(p, { frame, placement }, _inputs, { drawing }) {
        if (!drawing) return []
        const hidden = hiddenSet(p.hiddenLayers)
        const visibleLayers = drawing.layers.filter((l) => !hidden.has(l.id))
        const visible: Geometry = visibleLayers.flatMap((l) => {
            const pen = p.layerPens[l.id] ?? l.defaultPen
            return l.geometry.map((g) => ({ ...g, pen }))
        })
        const placed = placeDrawing(
            visible,
            { fit: p.fit as 'fit', scalePct: p.scalePct, rotation: Number(p.rotation) as 0, align: p.align as Align },
            frame
        )
        if (drawing.format !== 'svg' || p.fillStyle === 'off') return placed
        // The nodes after this one scale and turn the result. Compensate that, so these controls describe the
        // final sheet, not the geometry before the placement.
        const spacing = p.hatchSpacing / (placement?.scale ?? 1)
        const angle = p.hatchAngle - (placement?.rotation ?? 0)
        const result: Geometry = []
        let offset = 0
        let hatched = 0
        const budget = { left: HATCH_BUDGET }
        for (const layer of visibleLayers) {
            const geometry = placed.slice(offset, offset + layer.geometry.length)
            offset += layer.geometry.length
            if (!layer.fills) {
                if (p.drawOutlines) for (const g of geometry) result.push(g)
                continue
            }
            for (const fill of layer.fills) {
                const contours = geometry.slice(fill.start, fill.start + fill.count).map((g) => g.points)
                const lines = hatch(contours, spacing, angle, fill.rule, budget)
                if (p.fillStyle === 'cross')
                    for (const l of hatch(contours, spacing, angle + 90, fill.rule, budget)) lines.push(l)
                const pen = p.layerPens[layer.id] ?? layer.defaultPen
                for (const points of lines) result.push({ pen, points })
                hatched += lines.length
                if (hatched > MAX_LINES) throw new RangeError(TOO_LARGE)
            }
        }
        return result
    },

    dynamicOptions: ({ drawing }) => ({
        hiddenLayers: (drawing?.layers ?? []).map((l) => ({ value: l.id, label: `${l.name} (${l.geometry.length})` })),
        layerPens: (drawing?.layers ?? []).map((l) => ({
            value: l.id,
            label: `${l.name} (${l.geometry.length})`,
            defaultPen: l.defaultPen,
        })),
    }),

    messages(p, { drawing, error }) {
        const out: ToolMessage[] = []
        if (error) out.push({ text: error, tone: 'error' })
        if (drawing) out.push(...drawing.warnings)
        if (!p.file) out.push('Open an SVG or HPGL file to start.')
        if (drawing && drawing.layers.length > 0) {
            const hidden = hiddenSet(p.hiddenLayers)
            if (drawing.layers.every((l) => hidden.has(l.id))) out.push('All layers are hidden.')
        }
        return out
    },
})

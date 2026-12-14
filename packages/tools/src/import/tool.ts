import type { Geometry } from '@xpen/vector/geometry'
import { isMulti } from '../border'
import { defineTool, type ParamValue, type ToolMessage } from '../define'
import { ImportError, type ImportedDrawing } from './drawing'
import { placeDrawing, readDrawing, type Align } from './place'

const file = 'File'
const placement = 'Placement'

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

const params = {
    file: {
        kind: 'file',
        label: 'File',
        section: file,
        accept: ['.svg', '.hpgl', '.plt', '.hpg'],
        hint: 'The SVG or HPGL drawing to plot.',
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

interface Data {
    drawing: ImportedDrawing | null
    error: string | null
}

function hiddenSet(hidden: readonly string[]) {
    return new Set(hidden)
}

export const importTool = defineTool<typeof params, Data>({
    id: 'import',
    name: 'Import',
    params,
    canvas: () => [{ kind: 'scale', label: 'Drawing scale', key: 'scalePct' }],
    // DOMParser does not exist in workers.
    worker: false,
    prepareDeps: ['file'],
    // Oversized art keeps its full extent so the plot confirm can state how much will be cut.
    clipToFrame: false,

    prepare({ file }) {
        if (!file) return { drawing: null, error: null }
        try {
            return { drawing: readDrawing(file), error: null }
        } catch (e) {
            if (e instanceof ImportError) return { drawing: null, error: e.message }
            return { drawing: null, error: `Could not read ${file.name}.` }
        }
    },

    lineArt(p, { frame }, { drawing }) {
        if (!drawing) return []
        const hidden = hiddenSet(p.hiddenLayers)
        const visible: Geometry = drawing.layers
            .filter((l) => !hidden.has(l.id))
            .flatMap((l) => {
                const pen = p.layerPens[l.id] ?? l.defaultPen
                return l.geometry.map((g) => ({ ...g, pen }))
            })
        return placeDrawing(
            visible,
            { fit: p.fit as 'fit', scalePct: p.scalePct, rotation: Number(p.rotation) as 0, align: p.align as Align },
            frame
        )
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

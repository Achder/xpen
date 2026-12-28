import type { LinearGradient, Size } from '@xpen/vector/types'
import type { ParamValue } from '../define'
import { isMulti } from '../border'
import { defineNode, type StrokeStyle } from '../graph/types'
import { shapeGeometry } from '../nodes/ramp-colours'
import { gradientLine } from '../paint'

const noise = 'Noise'
const grid = 'Grid'
const stroke = 'Stroke'
const gridColor = 'Grid Color'
const background = 'Background'
const pens = 'Pens'

/** The params of the Grid tool, in panel order: the template takes their order, defaults, resets and hints. */
export const gridSheet = {
    noiseFreq: {
        kind: 'number',
        label: 'Noise Freq',
        section: noise,
        min: 0.1,
        max: 3,
        default: 0.78821,
        step: 0.00001,
        reset: 0.001,
        hint: 'How tight the bends are: high values give small, busy ripples.',
        visual: 'frequency',
    },
    time: {
        kind: 'number',
        label: 'Time',
        section: noise,
        min: 0.001,
        max: 2,
        default: 0.8924,
        step: 0.0001,
        reset: 0.001,
        hint: 'Slides through the noise: small steps change the bends a little.',
        visual: 'phase',
    },
    octaves: {
        kind: 'number',
        label: 'Octaves',
        section: noise,
        min: 1,
        max: 16,
        default: 13,
        step: 1,
        reset: 1,
        hint: 'How many layers of finer bends sit on top of the large ones.',
        visual: 'noise',
    },
    lacunarity: {
        kind: 'number',
        label: 'Lacunarity',
        section: noise,
        min: 0.1,
        max: 5,
        default: 2.231,
        step: 0.001,
        reset: 1,
        hint: 'How much finer each layer of bends is than the layer before.',
        visual: 'noise',
    },
    gain: {
        kind: 'number',
        label: 'Gain',
        section: noise,
        min: 0,
        max: 1,
        default: 0.357,
        step: 0.001,
        reset: 0.5,
        hint: 'How strong the fine layers are: high values make the lines rougher.',
        visual: 'noise',
    },
    seed: { kind: 'seed', label: 'Seed', section: noise, default: 0.4242, hint: 'Picks a different noise pattern.' },

    xShapes: {
        kind: 'number',
        label: 'x - Shapes',
        section: grid,
        min: 1,
        max: 500,
        default: 135,
        step: 1,
        reset: 20,
        hint: 'How many points each row has, and so how many columns cross the sheet.',
        visual: 'count',
    },
    yShapes: {
        kind: 'number',
        label: 'y - Shapes',
        section: grid,
        min: 1,
        max: 500,
        default: 371,
        step: 1,
        reset: 20,
        hint: 'How many rows cross the sheet.',
        visual: 'count',
    },
    xAmp: {
        kind: 'number',
        label: 'x - Amp',
        section: grid,
        min: -1,
        max: 1,
        default: 0.848,
        step: 0.001,
        reset: 1,
        hint: 'How far the noise pushes the points to the side.',
        visual: 'amplitude',
    },
    yAmp: {
        kind: 'number',
        label: 'y - Amp',
        section: grid,
        min: -1,
        max: 1,
        default: 0.698,
        step: 0.001,
        reset: 1,
        hint: 'How far the noise pushes the points up and down.',
        visual: 'amplitude',
    },
    xOffset: {
        kind: 'number',
        label: 'x - Offset',
        section: grid,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'Moves the grid left or right, as a part of the sheet width.',
        visual: 'offset',
    },
    yOffset: {
        kind: 'number',
        label: 'y - Offset',
        section: grid,
        min: -1,
        max: 1,
        default: 0,
        step: 0.001,
        reset: 0,
        hint: 'Moves the grid up or down, as a part of the sheet height.',
        visual: 'offset',
    },
    scale: {
        kind: 'number',
        label: 'Scale',
        section: grid,
        min: 0.1,
        max: 2,
        default: 0.59,
        step: 0.01,
        reset: 1,
        hint: 'Makes the whole grid larger or smaller around the sheet center.',
        visual: 'size',
    },
    fill: {
        kind: 'toggle',
        label: 'Fill',
        section: grid,
        only: 'lineArt',
        default: true,
        hint: 'Treats the grid as a solid surface: front parts hide the lines behind.',
    },

    xStrokeWidth: {
        kind: 'number',
        label: 'x - Stroke Width',
        section: stroke,
        min: 0,
        max: 1,
        default: 0.159,
        step: 0.001,
        hint: 'How thick the rows are; at 0 the rows are not drawn.',
        visual: 'stroke',
    },
    yStrokeWidth: {
        kind: 'number',
        label: 'y - Stroke Width',
        section: stroke,
        min: 0,
        max: 1,
        default: 0,
        step: 0.001,
        hint: 'How thick the columns are; at 0 the columns are not drawn.',
        visual: 'stroke',
    },

    gridAngle: {
        kind: 'number',
        label: 'Grid Angle',
        section: gridColor,
        only: 'color',
        min: 0,
        max: 360,
        default: 271,
        step: 1,
        hint: 'The direction the line color gradient runs across the sheet.',
        control: 'dial',
        unit: '°',
        tint: ['gridStart', 'gridEnd'],
    },
    gridStart: {
        kind: 'color',
        label: 'Grid Start',
        section: gridColor,
        only: 'color',
        default: '#a6ff00',
        hint: 'The line color where the gradient starts.',
    },
    gridEnd: {
        kind: 'color',
        label: 'Grid End',
        section: gridColor,
        only: 'color',
        default: '#00ffe1',
        hint: 'The line color where the gradient ends.',
    },
    bgAngle: {
        kind: 'number',
        label: 'Bg Angle',
        section: background,
        only: 'color',
        min: 0,
        max: 360,
        default: 132,
        step: 1,
        hint: 'The direction the background gradient runs across the sheet.',
        control: 'dial',
        unit: '°',
        tint: ['bgStart', 'bgEnd'],
    },
    bgStart: {
        kind: 'color',
        label: 'Background Start',
        section: background,
        only: 'color',
        default: '#3d0000',
        hint: 'The background color where the gradient starts.',
    },
    bgEnd: {
        kind: 'color',
        label: 'Background End',
        section: background,
        only: 'color',
        default: '#1b0029',
        hint: 'The background color where the gradient ends.',
    },
    rowPen: {
        kind: 'pen',
        label: 'Row Pen',
        section: pens,
        default: 1,
        hint: 'The pen that draws the rows.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && (p.xStrokeWidth as number) > 0,
    },
    columnPen: {
        kind: 'pen',
        label: 'Column Pen',
        section: pens,
        default: 1,
        hint: 'The pen that draws the columns.',
        visibleWhen: (p: Record<string, ParamValue>) => isMulti(p) && (p.yStrokeWidth as number) > 0,
    },
} as const

// two-color gradient across the frame, mixed in srgb
function gradient(size: Size, angle: number, start: string, end: string): LinearGradient {
    return {
        ...gradientLine(size, angle),
        stops: [
            { offset: 0, color: start },
            { offset: 1, color: end },
        ],
    }
}

/**
 * Draws a gradient background, then the lines of the shapes in one gradient across the frame, with no fill. A source
 * that ignores `fillOpacity` (Fabric Sheet) gets the background colour, so its faces hide and the lines show.
 */
export const gridColoursNode = defineNode({
    type: 'grid-colours',
    name: 'Grid Colours',
    category: 'modify',
    inputs: [{ key: 'shapes', label: 'Shapes', type: 'shapes' }],
    output: 'art',
    // the GL mesh preview cannot draw a gradient stroke
    gpuPreview: false,
    params: {
        gridAngle: gridSheet.gridAngle,
        gridStart: gridSheet.gridStart,
        gridEnd: gridSheet.gridEnd,
        bgAngle: gridSheet.bgAngle,
        bgStart: gridSheet.bgStart,
        bgEnd: gridSheet.bgEnd,
    },
    lineArt: (_p, _ctx, inputs) => shapeGeometry(inputs.shapes),
    color(target, p, { frame }, inputs) {
        const v = inputs.shapes
        const grid = gradient(frame, p.gridAngle, p.gridStart, p.gridEnd)
        const background = gradient(frame, p.bgAngle, p.bgStart, p.bgEnd)
        target.rect(0, 0, frame.w, frame.h, { fill: background })
        // Grid Lines has its own stroke widths; the shapes of another source get a thin line
        const stroke: StrokeStyle = { stroke: grid, strokeOpacity: 1, strokeWidth: 0.2 * v.strokeUnit }
        for (const s of v.shapes) s.paint(target, { fill: p.bgStart, fillOpacity: 0 }, stroke)
    },
})

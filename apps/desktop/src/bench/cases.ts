import { defaultParams, tools, type ParamSpec, type ParamValue } from '@xpen/tools'
import type { Rect } from '@xpen/vector/geometry'
import { DEFAULT_PEN } from '@xpen/vector/line-art-svg'
import type { AnyTool } from '../screens/studio/prepare-runner'
import { DEFAULT_PAPER_COLOR } from '../state/settings'

export type Variant = 'default' | 'dense'

export interface BenchCase {
    /** `<toolId> <variant>`, e.g. `fabric dense`. */
    id: string
    tool: AnyTool
    variant: Variant
    params: Record<string, ParamValue>
    /** A number param in `prepareDeps` that the dense rule leaves alone: the slider the scenarios drag. */
    dragParam: string
}

/** The A4 sheet minus the default 15 mm margin. */
export const FRAME: Rect = { x: 15, y: 15, w: 180, h: 267 }
export const SHEET = { w: 210, h: 297 }
/** What the line art draws in and on, as in the app with no plotter: the default pens on the default paper. */
export const INK = { pens: Array(8).fill(DEFAULT_PEN), paper: DEFAULT_PAPER_COLOR }

/** Number params whose key or label matches are set to their max in the dense variant. Same rule as the baseline. */
const DENSE = /count|lines|density|rows|cols|rings|layers|steps|detail|slices|amount|number/i

const DRAG_PARAMS: Record<string, string> = {
    grid: 'time',
    swirly: 'rotation',
    squaddle: 'rotation',
    wordy: 'rotation',
    text: 'rotation',
    waves: 'amplitude',
    knot: 'phase',
    displace: 'warp',
    city: 'rotation',
    fabric: 'flowAngle',
    orb: 'bend',
    blobs: 'softness',
    twist: 'twist',
    river: 'width',
}

/** The cases the scenarios run (the stage timings run every case). */
export const SCENARIO_CASES = ['fabric dense', 'waves dense', 'displace dense', 'grid default', 'squaddle default']

/** The dense params of a tool, or null when no param matches the dense rule. */
function denseParams(tool: AnyTool): Record<string, ParamValue> | null {
    const params = defaultParams(tool.params)
    let changed = false
    for (const [key, spec] of Object.entries<ParamSpec>(tool.params)) {
        if (spec.kind === 'number' && (DENSE.test(key) || DENSE.test(spec.label))) {
            params[key] = spec.max
            changed = true
        }
    }
    return changed ? params : null
}

function checkedDragParam(tool: AnyTool): string {
    const key = DRAG_PARAMS[tool.id]
    const spec = tool.params[key]
    const ok =
        spec?.kind === 'number' && (tool.prepareDeps ?? []).includes(key) && !DENSE.test(key) && !DENSE.test(spec.label)
    if (!ok) throw new Error(`No valid drag param for ${tool.id}: ${key}`)
    return key
}

/** Every tool except import, in the default and (where the rule applies) the dense variant. */
export function benchCases(): BenchCase[] {
    const cases: BenchCase[] = []
    for (const tool of tools) {
        if (tool.id === 'import') continue
        const dragParam = checkedDragParam(tool)
        cases.push({
            id: `${tool.id} default`,
            tool,
            variant: 'default',
            params: defaultParams(tool.params),
            dragParam,
        })
        const dense = denseParams(tool)
        if (dense) cases.push({ id: `${tool.id} dense`, tool, variant: 'dense', params: dense, dragParam })
    }
    return cases
}

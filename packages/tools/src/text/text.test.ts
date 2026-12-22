import type { Style, VectorTarget } from '@xpen/vector/types'
import { describe, expect, it } from 'vitest'
import type { ParamSchema, ParamValue, ParamValues, Tool } from '../define'
import { compileGraph } from '../graph/compile'
import { structureOf } from '../graph/graph'
import { textChain } from '../graph/splits'
import type { GraphStructure, ShapeLines, Wire } from '../graph/types'
import type { PackedLines } from '../occlude'
import { defaultParams, visibleParams } from '../params'
import { getTool, textTool, toolFor } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches } from '../test-variants'
import { layoutText, textBlocksNode, textColoursNode, textSheet, wrap } from './text'

type Params = ParamValues<typeof textSheet>

const frame = { w: 180, h: 267 }
const defaults = (over: Partial<Params> = {}): Params => ({ ...defaultParams(textTool.params), ...over }) as Params
const lineArt = (p: Params) => textTool.lineArt(p, { frame }, textTool.prepare!(p, { frame }))
/** The number of lines in the data of the Hatch node; null: it hatches nothing. */
function hatchCount(p: Params): number | null {
    const data = textTool.prepare!(p, { frame }) as Record<string, { lines: PackedLines } | null>
    return data['core-hatch'] && data['core-hatch'].lines.ends.length
}

function box(lines: number[][]) {
    const xs = lines.flatMap((l) => l.filter((_, i) => i % 2 === 0))
    const ys = lines.flatMap((l) => l.filter((_, i) => i % 2 === 1))
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

describe('wrap', () => {
    const chars = (s: string) => s.length

    it('breaks between words so no line is wider than the width', () => {
        expect(wrap('aa bb cc dd', 5, chars)).toEqual(['aa bb', 'cc dd'])
    })

    it('keeps paragraphs and blank lines, and drops trailing blank lines', () => {
        expect(wrap('aa\n\nbb\n\n', 10, chars)).toEqual(['aa', '', 'bb'])
    })

    it('puts a word longer than the width on its own line', () => {
        expect(wrap('a toolongword b', 4, chars)).toEqual(['a', 'toolongword', 'b'])
    })
})

describe('textTool', () => {
    it('is a registered studio tool with the shared border', () => {
        expect(getTool('text')?.params).toHaveProperty('borderInset')
    })

    it('lays out the defaults inside the frame', () => {
        for (const f of [frame, { w: 267, h: 180 }]) {
            const d = layoutText(defaults(), f)
            expect(d.heading.length).toBeGreaterThan(0)
            expect(d.body.length).toBeGreaterThan(0)
            expect(d.overflow).toBe(false)
            // the body starts below the heading and its divider
            expect(box(d.body).y0).toBeGreaterThan(box([...d.heading, ...d.decoration]).y1)
        }
    })

    it('centers the heading on its position', () => {
        const d = layoutText(defaults({ headingPosition: { x: 0.25, y: 0.6 } }), frame)
        const b = box(d.heading)
        expect((b.x0 + b.x1) / 2).toBeCloseTo(45)
        expect((b.y0 + b.y1) / 2).toBeCloseTo(160.2)
    })

    it('puts the aligned edge at the position for left and right align', () => {
        const left = layoutText(defaults({ align: 'left', headingPosition: { x: 0.1, y: 0.3 } }), frame)
        expect(box(left.heading).x0).toBeCloseTo(18)
        const right = layoutText(defaults({ align: 'right', bodyPosition: { x: 0.9, y: 0.5 } }), frame)
        expect(box(right.body).x1).toBeCloseTo(162, 0)
    })

    it('starts the body at its position and wraps it to the text width', () => {
        const p = defaults({ bodyPosition: { x: 0.5, y: 0.7 }, bodyWidth: 0.4 })
        const b = box(layoutText(p, frame).body)
        expect(b.y0).toBeGreaterThanOrEqual(0.7 * 267)
        expect(b.y0).toBeLessThan(0.7 * 267 + 5)
        expect(b.x1 - b.x0).toBeLessThanOrEqual(0.4 * 180)
    })

    it('hangs the divider under the heading at the divider gap', () => {
        const near = layoutText(defaults({ dividerGap: 2 }), frame)
        const far = layoutText(defaults({ dividerGap: 20 }), frame)
        expect(box(far.decoration).y0 - box(near.decoration).y0).toBeCloseTo(18)
    })

    it('hatches the heading and leaves out the outline for Hatch Only', () => {
        const outline = lineArt(defaults())
        const p = defaults({ headingStyle: 'hatchOnly' })
        const heading = layoutText(p, frame).heading
        const hatch = hatchCount(p)!
        expect(hatch).toBeGreaterThan(20)
        expect(lineArt(p)).toHaveLength(outline.length - heading.length + hatch)
        expect(hatchCount(defaults({ headingStyle: 'cross' }))).toBeGreaterThan(hatch)
    })

    it('draws a shadow only where the heading does not cover it', () => {
        const d = layoutText(defaults({ shadow: 2 }), frame)
        expect(d.shadow.length).toBeGreaterThan(0)
        const drawn = (lines: number[][]) => lines.reduce((s, l) => s + l.length, 0)
        expect(drawn(d.shadow)).toBeLessThan(drawn(d.shadowFill))
    })

    it('bends the heading into an arch', () => {
        const flat = box(layoutText(defaults({ body: '' }), frame).heading)
        const arch = box(layoutText(defaults({ body: '', bend: 0.8 }), frame).heading)
        expect(arch.y1 - arch.y0).toBeGreaterThan(flat.y1 - flat.y0 + 5)
    })

    it('draws a Hershey heading as open strokes with no hatch or shadow', () => {
        const p = defaults({ headingFont: 'futural', headingStyle: 'hatch', shadow: 2 })
        const d = layoutText(p, frame)
        expect(d.headingClosed).toBe(false)
        expect(hatchCount(p)).toBeNull()
        expect(d.shadow).toEqual([])
    })

    it('adds underline and frame lines to the decoration', () => {
        const none = layoutText(defaults({ divider: 'none' }), frame).decoration
        expect(none).toEqual([])
        const d = layoutText(defaults({ divider: 'none', underline: 'double', frame: 'box' }), frame).decoration
        expect(d).toHaveLength(3)
    })

    it('reports text outside the frame and characters a font lacks', () => {
        const big = defaults({ heading: 'WIDE HEADING', headingSize: 150 })
        expect(textTool.messages!(big, textTool.prepare!(big, { frame }))).toContain(
            'Part of the text is outside the frame and is not plotted. Drag it in or make it smaller.'
        )
        const low = defaults({ bodyPosition: { x: 0.5, y: 1 } })
        expect(layoutText(low, frame).overflow).toBe(true)
        const odd = defaults({ heading: 'Ω', body: '' })
        expect(textTool.messages!(odd, textTool.prepare!(odd, { frame }))).toEqual(['Not in the heading font: Ω'])
    })

    it('asks for text when both fields are empty', () => {
        const p = defaults({ heading: ' ', body: '' })
        expect(textTool.messages!(p, textTool.prepare!(p, { frame }))).toEqual(['Type a heading or some text.'])
    })
})

describe('textTool pens', () => {
    const multi = { penMode: 'multi', headingPen: 2, hatchPen: 3, shadowPen: 4, bodyPen: 5, decorationPen: 6 }
    const art = (over: Record<string, unknown>) => {
        const p = defaults({
            headingStyle: 'hatch',
            shadow: 3,
            body: 'Hello world',
            underline: 'single',
            ...over,
        } as never)
        return lineArt(p)
    }

    it('puts every part of the text on its own pen', () => {
        const g = art(multi)
        expect(new Set(g.map((l) => l.pen))).toEqual(new Set([2, 3, 4, 5, 6]))
    })

    it('defaults draw everything with pen 1', () => {
        expect(new Set(art({}).map((l) => l.pen))).toEqual(new Set([1]))
    })

    it('shows the part pens in multi mode only', () => {
        const spec = textTool.params.bodyPen as { visibleWhen?: (p: Record<string, unknown>) => boolean }
        expect(spec.visibleWhen?.({ penMode: 'multi' })).toBe(true)
        expect(spec.visibleWhen?.({ penMode: 'single' })).toBe(false)
    })
})

describe('textTool heading pen visibility', () => {
    const shown = (over: Partial<Params>) =>
        visibleParams(textTool.params, defaults({ penMode: 'multi', ...over } as never), 'lineArt')
    it('hides the heading pen when the heading style draws no outline', () => {
        expect(shown({ headingStyle: 'outline' })).toContain('headingPen')
        expect(shown({ headingStyle: 'hatchOnly' })).not.toContain('headingPen')
    })
})

describe('the Text chain', () => {
    const keys = Object.keys(textSheet)
    const styleKeys = ['headingStyle', 'hatchSpacing', 'hatchAngle']
    const colourKeys = ['background', 'headingColor', 'shadowColor', 'bodyColor', 'decorationColor', 'strokeWidth']
    const penKeys = ['headingPen', 'hatchPen', 'shadowPen', 'bodyPen', 'decorationPen']
    const sourceLines = (over: Partial<Params>): ShapeLines => {
        const p = defaults(over)
        return textBlocksNode.lineArt(p, { frame }, {}, layoutText(p, frame))
    }

    it('Text has the 27 geometry keys of the sheet, Text Colours the 6 colour keys, same specs', () => {
        const others = [...styleKeys, ...colourKeys, ...penKeys]
        const sourceKeys = keys.filter((k) => !others.includes(k))
        expect(keys).toHaveLength(41)
        expect(sourceKeys).toHaveLength(27)
        expect(Object.keys(textBlocksNode.params)).toEqual(sourceKeys)
        expect(Object.keys(textColoursNode.params)).toEqual(colourKeys)
        const sheet = textSheet as ParamSchema
        for (const [key, spec] of Object.entries(textBlocksNode.params)) expect(spec).toBe(sheet[key])
        for (const [key, spec] of Object.entries(textColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('the nodes after the source have the specs of the sheet, except default, hint and the rules', () => {
        expect(sharedSpecMismatches(textSheet, textChain)).toEqual({ checked: 14, mismatches: [] })
    })

    it('without prepared data the line art and the colour throw', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        expect(() => textTool.lineArt(defaults(), { frame }, undefined)).toThrow()
        expect(() => textTool.color!(target, defaults(), { frame }, undefined)).toThrow()
    })

    it('gives the parts heading, shadow, body and decoration in blocks, and the heading as the only area', () => {
        const over = { shadow: 3, underline: 'line' } as const
        const v = sourceLines(over)
        expect(v).toMatchObject({ count: 4, hides: false, prepared: true })
        const parts = v.lines.map((l) => l.part)
        expect(parts).toEqual([...parts].sort())
        expect(new Set(parts)).toEqual(new Set([0, 1, 2, 3]))
        expect(v.lines.every((l) => l.shape === undefined)).toBe(true)
        expect(v.fills).toEqual([layoutText(defaults(over), frame).heading])
        // one build behind the getter
        expect(v.lines).toBe(v.lines)
        // no area, but not absent: Hatch would take the closed lines of the other parts
        expect(sourceLines({ headingFont: 'futural', bodyFont: 'cal-sans' }).fills).toEqual([])
    })

    it('shows the style params and the pens as before, also with one added node', () => {
        const s = structureOf(getTemplate('text')!.graph)
        const added = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(added.id.startsWith('graph:')).toBe(true)
        for (const tool of [textTool, added]) {
            for (const penMode of ['single', 'multi']) {
                for (const headingFont of ['abril-fatface', 'futural']) {
                    for (const headingStyle of ['outline', 'hatch', 'cross', 'hatchOnly']) {
                        for (const shadow of [0, 2]) {
                            const over = { penMode, headingFont, headingStyle, shadow }
                            const visible = visibleParams(
                                tool.params,
                                { ...defaultParams(tool.params), ...over },
                                'lineArt'
                            )
                            const multi = penMode === 'multi'
                            const outline = headingFont === 'abril-fatface'
                            const hatched = outline && headingStyle !== 'outline'
                            const want = {
                                headingStyle: outline,
                                hatchSpacing: hatched,
                                hatchAngle: hatched,
                                headingPen: multi && !(outline && headingStyle === 'hatchOnly'),
                                hatchPen: multi && hatched,
                                shadowPen: multi && outline && shadow > 0,
                                bodyPen: multi,
                                decorationPen: multi,
                            }
                            const got = Object.keys(want).map((key) => [key, visible.includes(key)])
                            expect(Object.fromEntries(got), JSON.stringify(over)).toEqual(want)
                        }
                    }
                }
            }
        }
    })
})

describe('the Text nodes in odd graphs', () => {
    const ctx = { frame }
    const parts = { headingStyle: 'hatch', shadow: 3, underline: 'line', body: 'Hello world' }
    const pens = { headingPen: 2, hatchPen: 3, shadowPen: 4, bodyPen: 5, decorationPen: 6, pens: [7, 8] }
    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const arts: { pen: number; points: number[] }[][] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, ...pens, ...over }
            arts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)))
        }
        for (const l of arts.flat()) expect(l.points.every(Number.isFinite)).toBe(true)
        const p = { ...defaultParams(tool.params), ...over }
        const calls: { kind: string; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) =>
                    void calls.push({ kind, style: args.at(-1) as Style }),
        })
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return { arts, pens: arts.map((a) => new Set(a.map((l) => l.pen))), calls }
    }
    /** Nodes (id = type) wired in a line, in order, then Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'border', 'plot']
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }
    /** The Text template with the node `id` and its wires removed and `wires` added. */
    function without(id: string, wires: Wire[]): GraphStructure {
        const s = structureOf(getTemplate('text')!.graph)
        return {
            nodes: s.nodes.filter((n) => n.id !== id),
            wires: [...s.wires.filter((w) => w.from !== id && w.to !== id), ...wires],
        }
    }
    const points = (art: { points: number[] }[]) => art.map((l) => l.points)

    it('Review Focus 2: with both texts blank draws the background and no lines', async () => {
        const { arts, calls } = await run(textTool, { ...parts, heading: ' \n', body: '' })
        expect(arts).toEqual([[], []])
        expect(calls).toEqual([{ kind: 'rect', style: { fill: '#f4efe4' } }])
    })

    it('Review Focus 2: a Hershey heading keeps its lines and has no hatch, with every style', async () => {
        // an outline body, whose closed letters must not be hatched
        const over = { ...parts, headingFont: 'futural', bodyFont: 'cal-sans' }
        const outline = await run(textTool, { ...over, headingStyle: 'outline' })
        expect(outline.pens[1]).toEqual(new Set([2, 5, 6]))
        for (const headingStyle of ['hatch', 'cross', 'hatchOnly'])
            expect(await run(textTool, { ...over, headingStyle })).toEqual(outline)
    })

    it('Review Focus 3: runs Text straight into Text Colours: no hatch, every line on pen 1', async () => {
        const got = await run(chain('text-blocks', 'text-colours'), parts)
        const template = await run(textTool, { ...parts, headingStyle: 'outline' })
        expect(got.arts.map(points)).toEqual(template.arts.map(points))
        expect(got.pens).toEqual([new Set([1]), new Set([1])])
        expect(got.calls).toEqual(template.calls)
    })

    it('Review Focus 3: without Hatch the parts keep their pens', async () => {
        const tool = toolFor(without('core-hatch', [{ from: 'core', to: 'core-pens', input: 'shapes' }]))
        expect(await run(tool, parts)).toEqual(await run(textTool, { ...parts, headingStyle: 'outline' }))
    })

    it('without Hatch there is no Hatch Pen', () => {
        const tool = toolFor(without('core-hatch', [{ from: 'core', to: 'core-pens', input: 'shapes' }]))
        const visible = visibleParams(tool.params, { ...defaultParams(tool.params), penMode: 'multi' }, 'lineArt')
        expect(visible).toContain('headingPen')
        expect(visible).not.toContain('hatchPen')
    })

    it('Review Focus 3: without Text Pens the same lines are all on pen 1', async () => {
        const tool = toolFor(without('core-pens', [{ from: 'core-hatch', to: 'core-colours', input: 'shapes' }]))
        const got = await run(tool, parts)
        const template = await run(textTool, parts)
        expect(got.arts.map(points)).toEqual(template.arts.map(points))
        expect(got.pens).toEqual([new Set([1]), new Set([1])])
        expect(got.calls).toEqual(template.calls)
    })

    it('Review Focus 3: runs with Spread Pens in place of Text Pens: the pens of the list', async () => {
        const s = structureOf(getTemplate('text')!.graph)
        const nodes = s.nodes.map((n) => (n.id === 'core-pens' ? { id: n.id, type: 'spread-pens' } : n))
        const got = await run(toolFor({ nodes, wires: s.wires }), parts)
        const template = await run(textTool, parts)
        expect(got.arts.map(points)).toEqual(template.arts.map(points))
        expect(got.pens).toEqual([new Set([1]), new Set([7, 8])])
    })

    it('Review Focus 3: Hidden Lines after Hatch changes nothing', async () => {
        const tool = chain('text-blocks', 'hatch', 'hidden-lines', 'text-pens', 'text-colours')
        expect(await run(tool, parts)).toEqual(await run(textTool, parts))
    })

    it('Review Focus 3: Text Pens after a source with more parts than keys starts again at the first pen', async () => {
        const tool = chain('swirly-rings', 'text-pens', 'text-colours')
        const { arts, pens: used } = await run(tool)
        expect(arts[1].length).toBeGreaterThan(5)
        expect(arts[1].slice(0, 6).map((l) => l.pen)).toEqual([2, 4, 5, 6, 3, 2])
        expect(used).toEqual([new Set([1]), new Set([2, 3, 4, 5, 6])])
    })

    it('Review Focus 4: Text into Hatch, Spread Pens and Ramp Colours draws fills and strokes, see-through', async () => {
        const tool = chain('text-blocks', 'hatch', 'spread-pens', 'ramp-colours')
        const { arts, calls } = await run(tool, parts)
        expect(arts.map(points)).toEqual((await run(textTool, parts)).arts.map(points))
        // shadow and heading as fills, the Hershey body and the decoration as strokes
        expect(calls.map((c) => [c.kind, Object.keys(c.style)])).toEqual([
            ['path', ['fill', 'fillOpacity']],
            ['path', ['fill', 'fillOpacity']],
            ['path', ['stroke', 'strokeWidth', 'strokeOpacity']],
            ['path', ['stroke', 'strokeWidth', 'strokeOpacity']],
        ])
    })

    it('Review Focus 4: runs Swirly Rings into Text Colours: each ring in one of the four colours', async () => {
        const tool = chain('swirly-rings', 'hidden-lines', 'spread-pens', 'text-colours')
        const { arts, calls } = await run(tool)
        expect(arts[0].length).toBeGreaterThan(0)
        expect(calls[0].kind).toBe('rect')
        const colours = [textSheet.shadowColor, textSheet.headingColor, textSheet.bodyColor, textSheet.decorationColor]
        expect(new Set(calls.slice(1).map((c) => c.style.fill))).toEqual(new Set(colours.map((c) => c.default)))
    })
})

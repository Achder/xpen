import { describe, expect, it } from 'vitest'
import { defaultParams, visibleParams } from '../params'
import { getTool } from '../registry'
import { layoutText, textTool, wrap } from './text'

type Params = Parameters<typeof textTool.lineArt>[0]

const frame = { w: 180, h: 267 }
const defaults = (over: Partial<Params> = {}): Params => ({ ...defaultParams(textTool.params), ...over }) as Params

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
        const outline = textTool.lineArt(defaults(), { frame }, layoutText(defaults(), frame))
        const p = defaults({ headingStyle: 'hatchOnly' })
        const d = layoutText(p, frame)
        expect(d.hatch.length).toBeGreaterThan(20)
        expect(textTool.lineArt(p, { frame }, d)).toHaveLength(outline.length - d.heading.length + d.hatch.length)
        const cross = layoutText(defaults({ headingStyle: 'cross' }), frame)
        expect(cross.hatch.length).toBeGreaterThan(d.hatch.length)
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
        const d = layoutText(defaults({ headingFont: 'futural', headingStyle: 'hatch', shadow: 2 }), frame)
        expect(d.headingClosed).toBe(false)
        expect(d.hatch).toEqual([])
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
        expect(textTool.messages!(big, layoutText(big, frame))).toContain(
            'Part of the text is outside the frame and is not plotted. Drag it in or make it smaller.'
        )
        const low = defaults({ bodyPosition: { x: 0.5, y: 1 } })
        expect(layoutText(low, frame).overflow).toBe(true)
        const odd = defaults({ heading: 'Ω', body: '' })
        expect(textTool.messages!(odd, layoutText(odd, frame))).toEqual(['Not in the heading font: Ω'])
    })

    it('asks for text when both fields are empty', () => {
        const p = defaults({ heading: ' ', body: '' })
        expect(textTool.messages!(p, layoutText(p, frame))).toEqual(['Type a heading or some text.'])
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
        return textTool.lineArt(p, { frame }, layoutText(p, frame))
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

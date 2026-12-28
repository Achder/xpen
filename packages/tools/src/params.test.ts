import { describe, expect, it, test } from 'vitest'
import { defineTool, modesOf, type NumberSpec, type ParamSchema, type ParamSpec } from './define'
import { defaultParams, prepareKey, sanitizeParams, sliderRange, visibleParams } from './params'
import { tools } from './registry'

const schema = {
    n: { kind: 'number', label: 'N', min: 1, max: 10, step: 1, default: 5 },
    c: { kind: 'color', label: 'C', default: '#112233', only: 'color' },
    s: {
        kind: 'select',
        label: 'S',
        options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
        ],
        default: 'a',
    },
    t: { kind: 'text', label: 'T', default: 'hi', maxLength: 4 },
    g: { kind: 'toggle', label: 'G', default: true },
    seed: { kind: 'seed', label: 'Seed', default: 0.25 },
    f: { kind: 'file', label: 'F', accept: ['.svg'] },
    l: { kind: 'checklist', label: 'L', default: ['x'] },
} as const satisfies ParamSchema

it('an exact number keeps all its digits in its range; the step is only for the controls', () => {
    const exact = { n: { ...schema.n, exact: true } } as const
    for (const [raw, want] of [
        [2.123456789, 2.123456789],
        [99, 10],
        [-1, 1],
        [NaN, 5],
    ])
        expect(sanitizeParams(exact, { n: raw }).n).toBe(want)
    expect(sanitizeParams(schema, { n: 2.123456789 }).n).toBe(2)
})

describe('defaultParams', () => {
    it('returns each default, null for file', () => {
        expect(defaultParams(schema)).toEqual({
            n: 5,
            c: '#112233',
            s: 'a',
            t: 'hi',
            g: true,
            seed: 0.25,
            f: null,
            l: ['x'],
        })
    })
})

describe('sanitizeParams', () => {
    it('clamps, falls back and drops unknown keys', () => {
        const out = sanitizeParams(schema, { n: 999, c: 'red', s: 'nope', t: 5, extra: 1 })
        expect(out).toEqual({ ...defaultParams(schema), n: 10 })
        expect('extra' in out).toBe(false)
    })
    it('clamps below min', () => {
        expect(sanitizeParams(schema, { n: -5 }).n).toBe(1)
    })
    it('accepts valid values', () => {
        const raw = { n: 3, c: '#AABBCC', s: 'b', t: 'abcdef', g: false, seed: 0.5, l: ['q', 'r'] }
        expect(sanitizeParams(schema, raw)).toEqual({ ...raw, t: 'abcd', f: null })
    })
    it('replaces NaN and non-finite numbers with the default', () => {
        expect(sanitizeParams(schema, { n: NaN }).n).toBe(5)
        expect(sanitizeParams(schema, { n: Infinity }).n).toBe(5)
    })
    it('rejects seeds outside [0, 1)', () => {
        expect(sanitizeParams(schema, { seed: 1 }).seed).toBe(0.25)
        expect(sanitizeParams(schema, { seed: -0.1 }).seed).toBe(0.25)
        expect(sanitizeParams(schema, { seed: 0 }).seed).toBe(0)
    })
    it('never restores files', () => {
        expect(sanitizeParams(schema, { f: { name: 'a', text: 'b' } }).f).toBeNull()
    })
    it('handles checklists', () => {
        expect(sanitizeParams(schema, { l: 'x' }).l).toEqual(['x'])
        expect(sanitizeParams(schema, { l: ['a', 1, null, 'b'] }).l).toEqual(['a', 'b'])
    })
    it('returns defaults for non-object input', () => {
        const d = defaultParams(schema)
        expect(sanitizeParams(schema, null)).toEqual(d)
        expect(sanitizeParams(schema, 'x')).toEqual(d)
        expect(sanitizeParams(schema, [])).toEqual(d)
    })
    it('snaps numbers to an integer step', () => {
        expect(sanitizeParams(schema, { n: 3.4 }).n).toBe(3)
        expect(sanitizeParams(schema, { n: 3.6 }).n).toBe(4)
        expect(sanitizeParams(schema, { n: 9.5 }).n).toBe(10)
        expect(sanitizeParams(schema, { n: 10.5 }).n).toBe(10)
    })
    it('snaps numbers to a step counted from min', () => {
        const odd = { o: { kind: 'number', label: 'O', min: 1, max: 9, step: 2, default: 1 } } as const
        expect(sanitizeParams(odd, { o: 4.2 }).o).toBe(5)
        expect(sanitizeParams(odd, { o: 9 }).o).toBe(9)
        // Snapping never leaves the range, even when max is not on the step grid.
        const ragged = { r: { kind: 'number', label: 'R', min: 0, max: 1, step: 0.4, default: 0 } } as const
        expect(sanitizeParams(ragged, { r: 1 }).r).toBe(0.8)
    })
    it('snaps numbers to a fractional step without float noise', () => {
        const fine = { f: { kind: 'number', label: 'F', min: 0.05, max: 1, step: 0.05, default: 0.5 } } as const
        expect(sanitizeParams(fine, { f: 0.123 }).f).toBe(0.1)
        expect(sanitizeParams(fine, { f: 0.33 }).f).toBe(0.35)
        expect(sanitizeParams(fine, { f: 0.3 }).f).toBe(0.3)
        const tiny = { t: { kind: 'number', label: 'T', min: 0.1, max: 3, step: 0.00001, default: 1 } } as const
        expect(sanitizeParams(tiny, { t: 0.788214 }).t).toBe(0.78821)
    })
    it('does not share the default checklist array', () => {
        const a = sanitizeParams(schema, {}).l as string[]
        a.push('mutated')
        expect(defaultParams(schema).l).toEqual(['x'])
    })
})

describe('visibleParams', () => {
    it('hides mode-specific keys', () => {
        expect(visibleParams(schema, defaultParams(schema), 'lineArt')).not.toContain('c')
        expect(visibleParams(schema, defaultParams(schema), 'color')).toContain('c')
    })
    it('respects visibleWhen, keeping schema order', () => {
        const s = {
            a: { kind: 'toggle', label: 'A', default: false },
            b: { kind: 'toggle', label: 'B', default: false, visibleWhen: (p) => p.a === true },
            c: { kind: 'toggle', label: 'C', default: false },
        } as const satisfies ParamSchema
        expect(visibleParams(s, { a: false, b: false, c: false }, 'color')).toEqual(['a', 'c'])
        expect(visibleParams(s, { a: true, b: false, c: false }, 'color')).toEqual(['a', 'b', 'c'])
    })
})

describe('prepareKey', () => {
    const frame = { w: 100, h: 50 }
    const mk = (usesFrame: boolean) =>
        defineTool({
            id: 'k',
            name: 'K',
            params: schema,
            prepareDeps: ['n', 's'],
            prepareUsesFrame: usesFrame,
            prepare: () => 1,
            lineArt: () => [],
        })
    const base = defaultParams(schema)
    it('changes with a dep, not with a non-dep', () => {
        const t = mk(false)
        expect(prepareKey(t, { ...base, n: 7 }, frame)).not.toBe(prepareKey(t, base, frame))
        expect(prepareKey(t, { ...base, t: 'zz' }, frame)).toBe(prepareKey(t, base, frame))
    })
    it('includes the frame only when prepareUsesFrame', () => {
        const big = { w: 200, h: 50 }
        expect(prepareKey(mk(false), base, big)).toBe(prepareKey(mk(false), base, frame))
        expect(prepareKey(mk(true), base, big)).not.toBe(prepareKey(mk(true), base, frame))
    })
})

describe('modesOf', () => {
    it('lists color only when the tool has it', () => {
        const lineArt = () => []
        expect(modesOf(defineTool({ id: 'a', name: 'A', params: {}, lineArt }))).toEqual(['lineArt'])
        expect(modesOf(defineTool({ id: 'b', name: 'B', params: {}, lineArt, color: () => {} }))).toEqual([
            'color',
            'lineArt',
        ])
    })
})

describe('handles params', () => {
    const hs = {
        b: { kind: 'handles', label: 'Balls', maxCount: 3, default: [{ x: 0.5, y: 0.5, radius: 0.3 }] },
    } as const satisfies ParamSchema
    const dflt = [{ x: 0.5, y: 0.5, radius: 0.3 }]
    it('clamps each field', () => {
        expect(sanitizeParams(hs, { b: [{ x: 5, y: -4, radius: 9 }] }).b).toEqual([{ x: 2, y: -1, radius: 2 }])
    })
    it('falls back to the default when nothing valid remains', () => {
        expect(sanitizeParams(hs, { b: [{ x: 'a' }] }).b).toEqual(dflt)
    })
    it('truncates to maxCount', () => {
        const five = Array.from({ length: 5 }, (_, i) => ({ x: i / 10, y: 0, radius: 0.1 }))
        expect(sanitizeParams(hs, { b: five }).b).toHaveLength(3)
    })
    it('returns a fresh default copy', () => {
        const out = sanitizeParams(hs, { b: null }).b
        expect(out).toEqual(dflt)
        expect(out).not.toBe(hs.b.default)
        expect(defaultParams(hs).b).not.toBe(hs.b.default)
    })
})

describe('point params', () => {
    const ps = { at: { kind: 'point', label: 'At', default: { x: 0.5, y: 0.3 } } } as const satisfies ParamSchema
    it('clamps to the frame', () => {
        expect(sanitizeParams(ps, { at: { x: 1.5, y: -2 } }).at).toEqual({ x: 1, y: 0 })
    })
    it('falls back to a fresh default copy for invalid values', () => {
        for (const raw of [null, 'a', { x: 'a', y: 0 }, { x: NaN, y: 0 }]) {
            const out = sanitizeParams(ps, { at: raw }).at
            expect(out).toEqual({ x: 0.5, y: 0.3 })
            expect(out).not.toBe(ps.at.default)
        }
    })
})

describe('image params', () => {
    const imgSchema = { img: { kind: 'image', label: 'Image' } } as const
    it('is never restored from untrusted values', () => {
        expect(sanitizeParams(imgSchema, { img: { id: 'x' } })).toEqual({ img: null })
        expect(defaultParams(imgSchema)).toEqual({ img: null })
    })
    it('prepareKey names an image by id and never stringifies its pixels', () => {
        const t = defineTool({
            id: 'im',
            name: 'Im',
            params: imgSchema,
            prepareDeps: ['img'],
            prepare: () => 1,
            lineArt: () => [],
        })
        const img = { id: 'abc', name: 'a.png', width: 1000, height: 1000, pixels: new Uint8ClampedArray(4_000_000) }
        const key = prepareKey(t, { img }, { w: 1, h: 1 })
        expect(key).toContain('"image:abc"')
        expect(key.length).toBeLessThan(200)
    })
})

describe('panel metadata of the studio tools', () => {
    for (const tool of tools) {
        test(`${tool.id}: every param has a hint; pair and tint keys name params of the right kind`, () => {
            for (const [key, spec] of Object.entries(tool.params as ParamSchema)) {
                expect(spec.hint, `${tool.id}.${key} hint`).toMatch(/\S/)
                if (spec.kind !== 'number') continue
                if (spec.pair) {
                    const y = tool.params[spec.pair.y]
                    expect(y?.kind, `${tool.id}.${key} pair.y`).toBe('number')
                    expect(y?.section, `${tool.id}.${key} pair.y section`).toBe(spec.section)
                    expect(y?.only, `${tool.id}.${key} pair.y only`).toBe(spec.only)
                }
                for (const c of spec.tint ?? [])
                    expect(tool.params[c]?.kind, `${tool.id}.${key} tint ${c}`).toBe('color')
            }
        })
    }
})

describe('canvas gestures', () => {
    const frame = { w: 200, h: 280 }
    for (const tool of tools.filter((t) => t.canvas)) {
        test(`${tool.id}: every gesture sets a number param of the tool`, () => {
            const keys = tool.canvas!(defaultParams(tool.params), frame, undefined).flatMap((g) =>
                g.kind === 'drag' ? [g.x, g.y].flatMap((a) => (a ? [a.key] : [])) : [g.key]
            )
            for (const key of keys) expect(tool.params[key]?.kind, `${tool.id}.${key}`).toBe('number')
        })
    }
})

describe('sanitize pen kinds', () => {
    const pens: ParamSchema = {
        p: { kind: 'pen', label: 'P', hint: 'h', default: 2 },
        l: { kind: 'penList', label: 'L', hint: 'h', default: [1, 4] },
        m: { kind: 'penMap', label: 'M', hint: 'h' },
    }
    it('defaults', () => {
        const d = defaultParams(pens)
        expect(d).toEqual({ p: 2, l: [1, 4], m: {} })
        expect(d.l).not.toBe((pens.l as Extract<ParamSpec, { kind: 'penList' }>).default)
    })
    it('pen needs an integer slot 1..8', () => {
        for (const raw of [0, 9, 2.5, '3']) expect(sanitizeParams(pens, { p: raw }).p).toBe(2)
        expect(sanitizeParams(pens, { p: 8 }).p).toBe(8)
    })
    it('penList needs a non-empty list of slots', () => {
        for (const raw of [[], [0, 3], 'x']) expect(sanitizeParams(pens, { l: raw }).l).toEqual([1, 4])
        expect(sanitizeParams(pens, { l: [2, 2, 5] }).l).toEqual([2, 2, 5])
    })
    it('penMap keeps valid slots only', () => {
        expect(sanitizeParams(pens, { m: { a: 3, b: 0, c: 'x' } }).m).toEqual({ a: 3 })
        for (const raw of [null, 5, 'x', [1]]) expect(sanitizeParams(pens, { m: raw }).m).toEqual({})
    })
})

describe('sliderRange', () => {
    it('Review Focus 5: slider ends', () => {
        const ends = (slider?: NumberSpec['slider'], values = {}) =>
            sliderRange({ kind: 'number', label: 'N', min: -10, max: 10, step: 1, default: 0, slider }, values)
        const own = { min: -10, max: 10 }
        expect(ends()).toEqual(own)
        expect(ends({ min: 0, max: 3 })).toEqual({ min: 0, max: 3 })
        const keys = { min: 'lo', max: 'hi' }
        expect(ends(keys, { lo: 1, hi: 4 })).toEqual({ min: 1, max: 4 })
        expect(ends({ min: 0, max: 'hi' }, { hi: 4 })).toEqual({ min: 0, max: 4 })
        expect(ends(keys, { lo: 4, hi: 1 })).toEqual({ min: 1, max: 4 })
        expect(ends(keys, { lo: 2, hi: 2 })).toEqual(own)
        expect(ends(keys, { lo: -50, hi: 5 })).toEqual({ min: -10, max: 5 })
        // both on one side of the range: nothing is left between them
        expect(ends(keys, { lo: 20, hi: 50 })).toEqual(own)
    })
})

import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { ParamValue, Tool } from '../define'
import { draftPrepare } from '../draft'
import { compileGraph } from '../graph/compile'
import { workBudget, ZERO_FIELD, type Field } from '../graph/field'
import { structureOf } from '../graph/graph'
import { subGraphs, wavesChain } from '../graph/splits'
import type { GraphStructure, Wire } from '../graph/types'
import { gradientNode, octavesNode, rowNoiseNode } from '../nodes/patterns'
import { defaultParams, visibleParams } from '../params'
import { toolFor, tools, wavesTool } from '../registry'
import { getTemplate } from '../templates'
import { sharedSpecMismatches, variantsOf } from '../test-variants'
import { waveColoursNode, waveLinesNode, waveRows, wavesSheet } from './waves'

type Params = Parameters<typeof wavesTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(wavesTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 150 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)
/** The rows of the Wave Lines node for the flat values of the tool, with no wire into Pattern. */
const rowsOf = (p: Params, pattern: Field = ZERO_FIELD) =>
    waveRows(p as Parameters<typeof waveRows>[0], frame, pattern, workBudget())
/** The prepared data of a node of the Waves template. */
const dataOf = (data: unknown, id: string) => (data as Record<string, unknown>)[id]

describe('wavesTool', () => {
    it('is registered after Wordy, then the depth tools, then Import', () => {
        const ids = tools.map((t) => t.id)
        expect(ids.slice(ids.indexOf('wordy'))).toEqual([
            'wordy',
            'text',
            'waves',
            'knot',
            'displace',
            'city',
            'fabric',
            'orb',
            'twist',
            'river',
            'import',
        ])
    })

    it('one row per Rows, spanning the margins, top to bottom', () => {
        const rows = rowsOf(defaults({ rows: 10, detail: 50 }))
        expect(rows).toHaveLength(10)
        for (const r of rows) {
            expect(r.points).toHaveLength(51 * 2)
            expect(r.points[0]).toBeCloseTo(8, 9)
            expect(r.points.at(-2)).toBeCloseTo(92, 9)
        }
        expect(rows.map((r) => r.t)).toEqual(Array.from({ length: 10 }, (_, i) => i / 9))
    })

    it('flat waves sit on evenly spaced baselines', () => {
        const flat = defaults({ rows: 5, amplitude: 0, noiseAmp: 0 })
        const ys = rowsOf(flat).map((r) => r.points[1])
        // y margin 0.1 of 150: rows from 15 to 135
        ;[15, 45, 75, 105, 135].forEach((y, i) => expect(ys[i]).toBeCloseTo(y, 9))
        expect(rowsOf(defaults({ rows: 1, amplitude: 0, noiseAmp: 0 }))[0].points[1]).toBeCloseTo(75, 9)
    })

    it('each row morphs: Phase Drift shifts the wave from row to row', () => {
        const p = defaults({
            rows: 3,
            noiseAmp: 0,
            harmonicAmp: 0,
            swell: 0,
            taper: 0,
            focus: 0,
            freqMorph: 0,
            phaseStep: 90,
        })
        const [a, b] = rowsOf(p)
        // spacing 60, amplitude 3 spacings: row 0 starts at phase 0 (on its baseline), row 1 a quarter period on (a crest)
        expect(a.points[1]).toBeCloseTo(15, 9)
        expect(b.points[1]).toBeCloseTo(75 - 3 * 60, 9)
        expect(rowsOf({ ...p, phaseStep: 0 })[1].points[1]).toBeCloseTo(75, 9)
    })

    it('line art: Fill (default on) hides the lines that rows in front cover', async () => {
        expect(defaults().fill).toBe(true)
        // strong morph: rows cross the rows behind them
        const p = defaults({ amplitude: 5, frequency: 2, noiseAmp: 2.5, noiseMorph: 0.12, harmonicPhaseStep: -9 })
        const data = (await wavesTool.prepare!(p, { frame })) as Record<string, unknown>
        const filled = wavesTool.lineArt(p, { frame }, data)
        const plain = wavesTool.lineArt(p, { frame }, { ...data, 'core-hidden': null })
        expect(length(filled)).toBeGreaterThan(0)
        expect(length(filled)).toBeLessThan(length(plain) - 1)
        expect(dataOf(await wavesTool.prepare!(defaults({ fill: false }), { frame }), 'core-hidden')).toBeNull()
    })

    it('line art: Connect Rows draws one serpentine line', async () => {
        const p = defaults({ fill: false, connect: true, rows: 4, detail: 20 })
        const art = wavesTool.lineArt(p, { frame }, await wavesTool.prepare!(p, { frame }))
        expect(art).toHaveLength(1)
        expect(art[0].points).toHaveLength(4 * 21 * 2)
        // the second row starts at the right edge
        expect(art[0].points[21 * 2]).toBeCloseTo(92, 9)
    })

    it('color: background, then a fill and a stroke per row', async () => {
        const calls: { kind: string; args: unknown[]; style: Style }[] = []
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, kind: string) =>
                (...args: unknown[]) => {
                    calls.push({ kind, args: args.slice(0, -1), style: args.at(-1) as Style })
                },
        })
        const p = defaults({ rows: 7 })
        wavesTool.color!(target, p, { frame }, await wavesTool.prepare!(p, { frame }))
        expect(calls[0].kind).toBe('rect')
        const paths = calls.slice(1)
        expect(paths).toHaveLength(14)
        expect(paths.every((c) => c.kind === 'path')).toBe(true)
        expect(paths[0].args[1]).toBe(true)
        expect(paths[1].args[1]).toBe(false)
        expect(paths[1].style.strokeWidth).toBeCloseTo(0.25, 9)
    })

    it('color draws the same calls as before it used the prepared rows', async () => {
        // sha256 (first 16 hex characters) of every call with its exact arguments, recorded from the code that ran
        // waveRows inside color
        const golden: Record<string, string> = {
            'default 180x267': '8e928288c5851c15',
            'default 267x180': '94b8e940e7502446',
            'dense 180x267': '9a91701425a7d155',
            'dense 267x180': 'fdddda2a48ef8bff',
            'no fill 180x267': '20c3a3bd5d93458a',
            'harmonic 180x267': '96a33a94722eb742',
        }
        const variants = [
            ...variantsOf(wavesTool),
            { name: 'no fill', params: defaults({ fill: false, rows: 31, noiseAmp: 0.4 }) },
            { name: 'harmonic', params: defaults({ rows: 23, harmonicAmp: 0.5, shape: 'saw', fillAlpha: 0.5 }) },
        ]
        const got: Record<string, string> = {}
        for (const v of variants) {
            for (const f of [
                { w: 180, h: 267 },
                { w: 267, h: 180 },
            ]) {
                const name = `${v.name} ${f.w}x${f.h}`
                if (!(name in golden)) continue
                const calls: unknown[] = []
                const target = new Proxy({} as VectorTarget, {
                    get:
                        (_, kind: string) =>
                        (...args: unknown[]) => {
                            const plain = args.map((a) =>
                                Array.isArray(a) ? a.map((l: ArrayLike<number>) => Array.from(l)) : a
                            )
                            calls.push([kind, ...plain])
                        },
                })
                const params = v.params as Params
                const data = await wavesTool.prepare!(params, { frame: f })
                wavesTool.color!(target, params, { frame: f }, data)
                got[name] = createHash('sha256').update(JSON.stringify(calls)).digest('hex').slice(0, 16)
            }
        }
        expect(got).toEqual(golden)
    })

    it('extremes give finite line art', async () => {
        const cases: Partial<Params>[] = [
            { rows: 1 },
            { rows: 400, detail: 20 },
            { amplitude: 20, frequency: 40, freqMorph: 3, ampMorph: 3 },
            { freqMorph: -1, ampMorph: -1 },
            { marginX: 0.4, marginY: 0.4, tilt: 1, fan: -1 },
            { taper: 1, focus: 1, focusCenter: 0 },
            ...['triangle', 'square', 'saw', 'hills'].map((shape) => ({ shape })),
        ]
        for (const over of cases) {
            const p = defaults({ fill: false, ...over })
            const art = wavesTool.lineArt(p, { frame }, await wavesTool.prepare!(p, { frame }))
            expect(art.length).toBeGreaterThan(0)
            for (const { points } of art) expect(points.every(Number.isFinite)).toBe(true)
        }
    })

    it('every shape starts on the baseline', () => {
        for (const shape of ['sine', 'triangle', 'square', 'saw', 'hills']) {
            const p = defaults({ shape, rows: 1, harmonicAmp: 0, noiseAmp: 0, taper: 0, focus: 0, swell: 0 })
            const y = rowsOf(p)[0].points[1]
            // one row: the spacing is a tenth of the height (12); hills is |sin| shifted down and starts at the trough
            expect(y).toBeCloseTo(shape === 'hills' ? 75 + 3 * 12 : 75, 9)
        }
    })

    it('multi pens: the first half of the rows is pen 2, the second pen 5', async () => {
        for (const fill of [true, false]) {
            const p = defaults({ fill, rows: 6, detail: 20, ...({ penMode: 'multi', pens: [2, 5] } as any) })
            const art = wavesTool.lineArt(p, { frame }, await wavesTool.prepare!(p, { frame }))
            expect(new Set(art.map((l) => l.pen))).toEqual(new Set([2, 5]))
            // pens come in two blocks (with Fill the hidden-line pass lists the front rows first)
            const pens = art.map((l) => l.pen)
            expect(pens).toEqual(fill ? [...pens].sort().reverse() : [...pens].sort())
        }
    })

    it('multi pens: Connect Rows draws one serpentine per pen block', async () => {
        const p = defaults({
            fill: false,
            connect: true,
            rows: 6,
            detail: 20,
            ...({ penMode: 'multi', pens: [2, 5] } as any),
        })
        const art = wavesTool.lineArt(p, { frame }, await wavesTool.prepare!(p, { frame }))
        expect(art.map((l) => l.pen)).toEqual([2, 5])
        expect(art[0].points).toHaveLength(3 * 21 * 2)
        expect(art[1].points).toHaveLength(3 * 21 * 2)
        // each block starts on the left edge again
        expect(art[1].points[0]).toBeCloseTo(art[0].points[0], 9)
    })
})

describe('the pattern of Wave Lines', () => {
    /** 5 straight rows: only the pattern moves them. */
    const flat = defaults({ rows: 5, detail: 20, amplitude: 0, noiseAmp: 1, taper: 0, focus: 0 })
    const spacing = 30
    /** How far each point is above its row. */
    const moves = (p: Params, pattern: Field) => {
        const still = rowsOf({ ...p, noiseAmp: 0 })
        return rowsOf(p, pattern).map((r, i) =>
            r.points.filter((_, k) => k % 2 === 1).map((y, k) => still[i].points[2 * k + 1] - y)
        )
    }
    const gradient = (angle: number) => gradientNode.lineArt({ shape: 'linear', angle }, { frame }, {}, undefined)

    it('Review Focus 1: a gradient bends the rows from the first to the last', () => {
        moves(flat, gradient(90)).forEach((row, i) => {
            for (const move of row) expect(move).toBeCloseTo(spacing * 2 * (i / 5 - 0.5), 9)
        })
        for (const row of moves(flat, gradient(0))) {
            expect(row[0]).toBeCloseTo(-spacing, 9)
            expect(row.at(-1)).toBeCloseTo(spacing, 9)
        }
    })

    it('without a pattern the rows are those of Noise Amp 0', () => {
        const p = defaults({ rows: 7, detail: 50 })
        expect(rowsOf(p)).toEqual(rowsOf({ ...p, noiseAmp: 0 }))
    })

    it('Noise Amp 0 reads no pattern', () => {
        const heavy: Field = {
            cost: () => Infinity,
            sample: () => {
                throw new Error('sampled')
            },
        }
        expect(rowsOf({ ...flat, noiseAmp: 0 }, heavy)).toHaveLength(5)
        expect(() => rowsOf(flat, heavy)).toThrow('too much calculation')
    })

    it('Review Focus 2: octaves over row noise', () => {
        const p = defaults({ rows: 400, detail: 2000 })
        const octaves = (field: Field) =>
            octavesNode.lineArt({ octaves: 16, lacunarity: 2, gain: 1 }, { frame }, { field }, undefined)
        const one = octaves(rowNoiseNode.lineArt(p, { frame }, {}, undefined))
        // the cost only: the values are not calculated
        const free = (field: Field): Field => ({ ...field, sample: ZERO_FIELD.sample })
        for (const run of [draftPrepare, (fn: () => unknown) => fn()]) {
            expect(() => run(() => rowsOf(p, free(one)))).not.toThrow()
            expect(() => run(() => rowsOf(p, free(octaves(octaves(one)))))).toThrow('too much calculation')
        }
    })

    it('a draft and a full result are refused together', () => {
        const p = defaults({ rows: 400, detail: 2000 })
        const octaves = (field: Field, count: number, gain: number) =>
            octavesNode.lineArt({ octaves: count, lacunarity: 2, gain }, { frame }, { field }, undefined)
        const rowNoise = rowNoiseNode.lineArt(p, { frame }, {}, undefined)
        // the cost only: the values are not calculated
        const free = (field: Field): Field => ({ ...field, sample: ZERO_FIELD.sample })
        // so small that a draft leaves out every octave
        const small = { ...p, noiseAmp: 0.1 }
        for (const run of [draftPrepare, (fn: () => unknown) => fn()]) {
            const twice = (count: number, gain: number) => free(octaves(octaves(rowNoise, count, gain), count, gain))
            expect(() => run(() => rowsOf(p, twice(8, 1)))).toThrow('too much calculation')
            expect(() => run(() => rowsOf(small, twice(16, 0.5)))).toThrow('too much calculation')
            expect(() => run(() => rowsOf(small, free(octaves(rowNoise, 16, 0.5))))).not.toThrow()
        }
    })

    it('Review Focus 3: values that are not finite, and 1e300', () => {
        const values = [NaN, Infinity, -Infinity, 1e300, -1e300]
        const pattern: Field = {
            cost: () => 1,
            sample: (at, _ctx, out) => at.x.forEach((_, k) => void (out[k] = values[k % 5])),
        }
        for (const row of moves({ ...flat, noiseAmp: 10 }, pattern)) {
            row.slice(0, 5).forEach((move, k) => expect(move).toBeCloseTo([0, 0, 0, 1e6, -1e6][k], 6))
        }
    })
})

describe('the Waves chain', () => {
    const rowKeys = Object.keys(wavesSheet)
        .slice(0, 26)
        .filter((key) => key !== 'connect')
    const colourKeys = [
        'strokeStart',
        'strokeMid',
        'strokeEnd',
        'strokeAlpha',
        'strokeWidth',
        'fillStart',
        'fillEnd',
        'fillAlpha',
        'colorSpace',
    ]

    it('the two row nodes have the 25 row keys of the sheet, Wave Colours the 9 colour keys, same spec objects', () => {
        expect(rowKeys).toHaveLength(25)
        expect(rowKeys.at(-1)).toBe('focusCenter')
        expect(Object.keys(subGraphs.get('wave-rows')!.keys)).toEqual(rowKeys)
        const noiseKeys = Object.keys(rowNoiseNode.params)
        expect(noiseKeys).toHaveLength(3)
        expect(Object.keys(waveLinesNode.params)).toEqual(rowKeys.filter((key) => !noiseKeys.includes(key)))
        expect(Object.keys(waveColoursNode.params)).toEqual(colourKeys)
        const sheet = wavesSheet as Record<string, unknown>
        for (const { params } of [waveLinesNode, rowNoiseNode]) {
            for (const [key, spec] of Object.entries(params)) expect(spec).toBe(sheet[key])
        }
        for (const [key, spec] of Object.entries(waveColoursNode.params)) expect(spec).toBe(sheet[key])
    })

    it('a shared node of the chain has the spec of the sheet, except default, reset, hint and the rule of connect', () => {
        expect(sharedSpecMismatches(wavesSheet, wavesChain)).toEqual({ checked: 14, mismatches: [] })
    })

    it('prepares the rows in the Wave Lines node; with Fill off Hidden Lines keeps no second copy', async () => {
        const p = defaults({ fill: false, rows: 5 })
        const data = await wavesTool.prepare!(p, { frame })
        expect(Object.keys(data as object)).toEqual(['core', 'core-hidden'])
        const rows = dataOf(data, 'core') as { rows: { ends: ArrayLike<number> }; t: Float64Array }
        expect(rows.rows.ends).toHaveLength(5)
        expect(Array.from(rows.t)).toEqual([0, 0.25, 0.5, 0.75, 1])
        expect(dataOf(data, 'core-hidden')).toBeNull()
        expect(dataOf(await wavesTool.prepare!(defaults(), { frame }), 'core-hidden')).toMatchObject({ cut: true })
    })

    it('without prepared data the line art and the colour throw, as before', () => {
        const target = new Proxy({} as VectorTarget, { get: () => () => {} })
        for (const fill of [true, false]) {
            const p = defaults({ fill })
            expect(() => wavesTool.lineArt(p, { frame }, undefined)).toThrow()
            expect(() => wavesTool.color!(target, p, { frame }, undefined)).toThrow()
        }
    })

    it('shows Connect Rows only with Fill off, in the built-in tool and in the tool with one added node', () => {
        const s = structureOf(getTemplate('waves')!.graph)
        const added = toolFor({ nodes: [...s.nodes, { id: 'm', type: 'merge' }], wires: s.wires })
        expect(added.id.startsWith('graph:')).toBe(true)
        for (const tool of [wavesTool, added]) {
            const values = (fill: boolean) => ({ ...defaultParams(tool.params), fill })
            expect(visibleParams(tool.params, values(false), 'lineArt')).toContain('connect')
            expect(visibleParams(tool.params, values(true), 'lineArt')).not.toContain('connect')
            expect(visibleParams(tool.params, values(false), 'color')).not.toContain('connect')
        }
    })
})

describe('the Waves nodes in odd graphs', () => {
    const ctx = { frame }
    /** The line art in both pen modes and the colour calls of a tool; each must run. */
    async function run(tool: Tool<any, any>, over: Record<string, ParamValue> = {}) {
        const counts: number[] = []
        for (const penMode of ['single', 'multi']) {
            const p = { ...defaultParams(tool.params), penMode, pens: [1, 2], ...over }
            counts.push(tool.lineArt(p, ctx, await tool.prepare?.(p, ctx)).length)
        }
        const p = { ...defaultParams(tool.params), ...over }
        const calls: string[] = []
        const target = new Proxy({} as VectorTarget, { get: (_, kind: string) => () => void calls.push(kind) })
        tool.color!(target, p, ctx, await tool.prepare?.(p, ctx))
        return { counts, calls }
    }
    /** Nodes (id = type) wired in a line, in order, then Position, Border and Plot. */
    function chain(...types: string[]) {
        const all = [...types, 'position', 'border', 'plot']
        return compileGraph({
            nodes: all.map((t) => ({ id: t, type: t })),
            wires: all.slice(1).map((to, i) => ({ from: all[i], to, input: i + 1 < types.length ? 'shapes' : 'art' })),
        })
    }
    /** The Waves template with the node `id` and its wires removed and `wires` added. */
    function without(id: string, wires: Wire[]): GraphStructure {
        const s = structureOf(getTemplate('waves')!.graph)
        return {
            nodes: s.nodes.filter((n) => n.id !== id),
            wires: [...s.wires.filter((w) => w.from !== id && w.to !== id), ...wires],
        }
    }
    const paths = (n: number) => Array<string>(n).fill('path')

    it('runs Wave Lines straight into Ramp Colours: every row, a fill and a stroke each', async () => {
        const { counts, calls } = await run(chain('wave-lines', 'ramp-colours'))
        expect(counts).toEqual([60, 60])
        expect(calls).toEqual(paths(120))
    })

    it('runs Swirly Rings into Wave Colours: one shape per ring, as with Ramp Colours', async () => {
        const ramp = await run(chain('swirly-rings', 'ramp-colours'), { fill: false })
        const { counts, calls } = await run(chain('swirly-rings', 'wave-colours'), { fill: false })
        expect(counts[0]).toBeGreaterThan(1)
        expect(counts).toEqual(ramp.counts)
        expect(calls).toEqual(ramp.calls)
        expect(calls.every((c) => c === 'ellipse')).toBe(true)
    })

    it('runs Wave Lines into Join Lines: the lines are whole, nothing joins', async () => {
        const { counts, calls } = await run(chain('wave-lines', 'join-lines', 'wave-colours'))
        expect(counts).toEqual([60, 60])
        expect(calls).toEqual(paths(120))
    })

    it('runs the chain with Fill on and no Fill Below: Hidden Lines cuts, Connect Rows passes', async () => {
        const tool = toolFor(without('core-fill', [{ from: 'core', to: 'core-hidden', input: 'shapes' }]))
        const { counts, calls } = await run(tool, { connect: true })
        expect(counts[0]).toBeGreaterThan(0)
        expect(counts).toEqual((await run(tool)).counts)
        expect(calls).toEqual(['rect', ...paths(120)])
    })

    it('runs the chain with Fill on and no Hidden Lines: every row, nothing connected', async () => {
        const tool = toolFor(without('core-hidden', [{ from: 'core-fill', to: 'core-pens', input: 'shapes' }]))
        const { counts, calls } = await run(tool, { connect: true })
        expect(counts).toEqual([60, 60])
        expect(calls).toEqual(['rect', ...paths(120)])
    })
})

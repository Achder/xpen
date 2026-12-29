import type { Style, VectorTarget } from '@xpen/vector/types'
import { polylineLength } from '@xpen/vector/geometry'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { tools } from '../registry'
import { variantsOf } from '../test-variants'
import { waveRows, wavesTool } from './waves'

type Params = Parameters<typeof wavesTool.lineArt>[0]

function defaults(over: Partial<Params> = {}): Params {
    const base = Object.fromEntries(Object.entries(wavesTool.params).map(([k, spec]) => [k, (spec as any).default]))
    return { ...base, ...over } as Params
}

const frame = { w: 100, h: 150 }
const length = (g: { points: number[] }[]) => g.reduce((n, l) => n + polylineLength(l.points), 0)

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
            'blobs',
            'twist',
            'river',
            'import',
        ])
    })

    it('one row per Rows, spanning the margins, top to bottom', () => {
        const rows = waveRows(defaults({ rows: 10, detail: 50 }), frame)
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
        const ys = waveRows(flat, frame).map((r) => r.points[1])
        // y margin 0.1 of 150: rows from 15 to 135
        ;[15, 45, 75, 105, 135].forEach((y, i) => expect(ys[i]).toBeCloseTo(y, 9))
        expect(waveRows(defaults({ rows: 1, amplitude: 0, noiseAmp: 0 }), frame)[0].points[1]).toBeCloseTo(75, 9)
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
        const [a, b] = waveRows(p, frame)
        // spacing 60, amplitude 3 spacings: row 0 starts at phase 0 (on its baseline), row 1 a quarter period on (a crest)
        expect(a.points[1]).toBeCloseTo(15, 9)
        expect(b.points[1]).toBeCloseTo(75 - 3 * 60, 9)
        expect(waveRows({ ...p, phaseStep: 0 }, frame)[1].points[1]).toBeCloseTo(75, 9)
    })

    it('line art: Fill (default on) hides the lines that rows in front cover', async () => {
        expect(defaults().fill).toBe(true)
        // strong morph: rows cross the rows behind them
        const p = defaults({ amplitude: 5, frequency: 2, noiseAmp: 2.5, noiseMorph: 0.12, harmonicPhaseStep: -9 })
        const data = await wavesTool.prepare!(p, { frame })
        const filled = wavesTool.lineArt(p, { frame }, data)
        const plain = wavesTool.lineArt(p, { frame }, { ...data, visible: null })
        expect(length(filled)).toBeGreaterThan(0)
        expect(length(filled)).toBeLessThan(length(plain) - 1)
        expect((await wavesTool.prepare!(defaults({ fill: false }), { frame })).visible).toBeNull()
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
            const y = waveRows(p, frame)[0].points[1]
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

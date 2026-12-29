import { expect, it } from 'vitest'
import type { ToolContext } from '../define'
import { sheetSize, type Field, type Places } from '../graph/field'
import { bumpsNode } from './bumps'
import { driftNode } from './drift'
import { bendNode } from './folds'
import { warpNode } from './hills'
import { frequencyNode, noiseNode, shiftNode } from './patterns'

const ctx = {} as ToolContext
const shift = (field: Field, x: number, y: number) => shiftNode.lineArt({ x, y }, ctx, { field }, undefined)
const frequency = (field: Field, f: number) => frequencyNode.lineArt({ frequency: f }, ctx, { field }, undefined)
const warp = (field: Field, amount: number) => warpNode.lineArt({ warp: amount }, ctx, { field }, undefined)
const bend = (field: Field, amount: number) =>
    bendNode.lineArt({ warp: amount, warpScale: 0.6 }, ctx, { field }, undefined)

const COUNT = 100
const values = (value: (i: number) => number) => Float64Array.from({ length: COUNT }, (_, i) => value(i))

function flat(): Places {
    const frame = { w: 180, h: 267 }
    return {
        x: values((i) => (i * 0.618034) % 1),
        y: values((i) => (i * 0.754878) % 1),
        z: new Float64Array(COUNT),
        rows: 60,
        ...sheetSize(frame),
        frame,
    }
}
function round(): Places {
    const height = (i: number) => -1 + (2 * (i + 0.5)) / COUNT
    const across = (i: number) => Math.sqrt(1 - height(i) ** 2)
    const ball = {
        x: values(height),
        y: values((i) => across(i) * Math.cos(i * 2.399963)),
        z: values((i) => across(i) * Math.sin(i * 2.399963)),
    }
    return {
        x: ball.x.map((v) => (v + 1) / 2),
        y: ball.y.map((v) => (v + 1) / 2),
        z: ball.z.map((v) => v / 2),
        rows: 60,
        sizeX: 1,
        sizeY: 1,
        frame: { w: 180, h: 180 },
        ball,
    }
}
function strand(ribbon: number): Places {
    return {
        x: values((i) => (i - 50) * 0.137),
        y: values(() => 31.7 + ribbon * 7.3),
        z: values(() => 0.05),
        rows: 1,
        sizeX: 1,
        sizeY: 1,
        frame: { w: 180, h: 180 },
        strand: { lane: values(() => 31.7), seed: ribbon * 0.1234567 },
    }
}
function read(field: Field, at: Places) {
    const out = new Float64Array(COUNT)
    field.sample(at, { scale: 1, shiftX: 0, shiftY: 0, variant: 0, tolerance: 1e-4 }, out)
    return Array.from(out)
}

const sources: [string, Places][] = [
    ['a flat sheet', flat()],
    ['a ball', round()],
    ['the first ribbon', strand(0)],
    ['the third ribbon', strand(2)],
]
const patterns: [string, Field][] = [
    ['Bumps', bumpsNode.lineArt({ seed: 0.37 }, ctx, {}, undefined)],
    ['Drift', driftNode.lineArt({ seed: 0.3141 }, ctx, {}, undefined)],
    ['Noise', noiseNode.lineArt({ seed: 0.3, time: 0.2 }, ctx, {}, undefined)],
]
const cases = sources.flatMap(([source, at]) => patterns.map(([name, field]) => ({ source, at, name, field })))

it.each(cases)('$name on $source does not jump when Warp or Bend leaves 0', ({ at, field }) => {
    const both = (f: Field, amount: number) => warp(bend(f, amount), amount)
    for (const push of [warp, bend, both]) {
        const pushed = (amount: number) =>
            read(shift(frequency(push(shift(field, 0.05, 0.1), amount), 3), 0.1, 0.2), at)
        const still = pushed(0)
        const wrong = pushed(1e-9).filter((v, i) => !(Math.abs(v - still[i]) < 1e-6))
        expect(wrong).toEqual([])
        // the push is read
        expect(pushed(0.5).filter((v, i) => Math.abs(v - still[i]) < 1e-6).length).toBeLessThan(5)
    }
})

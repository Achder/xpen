import {
    addNode,
    connect,
    defaultParams,
    getTemplate,
    gridTool,
    toolOf,
    tools,
    visibleParams,
    type ParamSpec,
    type Point,
} from '@xpen/tools'
import { describe, expect, it } from 'vitest'
import { packGeometry } from '@xpen/vector/packed'
import { canOffset, copyPenMap, defaultCopyPen, joinGeometry, offsetParams, remapPens } from './offset-copy'

describe('offsetParams', () => {
    for (const tool of tools) {
        const params = defaultParams(tool.params)
        if (!canOffset(tool, params)) continue

        it(`${tool.id}: changes only visible line-art numbers and points, within their ranges`, () => {
            const visible = new Set(visibleParams(tool.params, params, 'lineArt'))
            for (const seed of [0, 0.25, 0.5, 0.75, 0.999]) {
                const copy = offsetParams(tool, params, seed)
                for (const [key, spec] of Object.entries<ParamSpec>(tool.params)) {
                    const v = copy[key]
                    const nudged = visible.has(key) && (spec.kind === 'number' || spec.kind === 'point')
                    if (!nudged) {
                        expect(v, key).toBe(params[key])
                    } else if (spec.kind === 'number') {
                        expect(v as number, key).toBeGreaterThanOrEqual(spec.min)
                        expect(v as number, key).toBeLessThanOrEqual(spec.max)
                    } else if (spec.kind === 'point') {
                        const p = v as Point
                        expect(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1, key).toBe(true)
                    }
                }
            }
        })
    }

    it('gives the same copy for the same seed, and other copies for other seeds', () => {
        const tool = tools.find((t) => canOffset(t, defaultParams(t.params)))!
        const params = defaultParams(tool.params)
        expect(offsetParams(tool, params, 0.3)).toEqual(offsetParams(tool, params, 0.3))
        const copies = new Set([0.1, 0.2, 0.3, 0.4, 0.5].map((s) => JSON.stringify(offsetParams(tool, params, s))))
        expect(copies.size).toBeGreaterThan(1)
        expect(copies.has(JSON.stringify(params))).toBe(false)
    })

    it('never changes the Position params: the copy stays where the original is', () => {
        const params = defaultParams(gridTool.params)
        const place = Object.keys(params).filter((k) => k.startsWith('place'))
        expect(place).toHaveLength(4)
        for (let i = 0; i < 20; i++) {
            const copy = offsetParams(gridTool, params, i / 20)
            for (const k of place) expect(copy[k], k).toBe(params[k])
        }
    })
})

it('an offset copy of Grid is unchanged', () => {
    const params = defaultParams(gridTool.params)
    // recorded on 7b7b71b, where these were params of one node
    expect(offsetParams(gridTool, params, 0.42)).toEqual({
        ...params,
        noiseFreq: 0.78746,
        gain: 0.334,
        xShapes: 126,
        yShapes: 389,
        xAmp: 0.891,
        yAmp: 0.693,
        xStrokeWidth: 0.185,
        yStrokeWidth: 0.026,
    })
})

it('an offset copy moves the frequency of a node with no sheet as little as the one of Grid', () => {
    const tool = toolOf(addNode(getTemplate('swirly')!.graph, 'frequency', { x: 0, y: 0 }))
    const params = { ...defaultParams(tool.params), frequency: 0.78821 }
    const spec = tool.params.frequency as { step: number }
    // the largest move on 7b7b71b, where the range was 0.1 to 3
    const most = Math.max(0.08 * params.frequency, 0.03 * 2.9) + spec.step
    const moves = Array.from({ length: 200 }, (_, i) =>
        Math.abs((offsetParams(tool, params, i / 200).frequency as number) - params.frequency)
    )
    expect(Math.max(...moves)).toBeLessThanOrEqual(most)
    expect(moves.filter((m) => m > 0).length).toBeGreaterThan(50)
})

it('an offset copy skips a wired param and slider ends, and is unchanged for Frequency', () => {
    const wire = { from: 'n1', to: 'core-points', input: 'columns' }
    const tool = toolOf(connect(addNode(getTemplate('grid')!.graph, 'number', { x: 0, y: 0 }), wire))
    const [columns, value, min, max] = [
        tool.flatKey('core-points', 'columns'),
        ...['value', 'min', 'max'].map((key) => tool.flatKey('n1', key)),
    ]
    const params = { ...defaultParams(tool.params), [value]: 100, [max]: 500 }
    const copies = Array.from({ length: 200 }, (_, i) => offsetParams(tool, params, i / 200))
    for (const key of [columns, min, max])
        expect(new Set(copies.map((c) => c[key])), key).toEqual(new Set([params[key]]))
    // by a part of the slider, not of the 200,000 numbers that the node takes
    const moves = copies.map((c) => Math.abs((c[value] as number) - 100))
    expect(Math.max(...moves)).toBeGreaterThan(8)
    expect(Math.max(...moves)).toBeLessThanOrEqual(0.03 * 500 + 0.001)
})

it('an offset copy moves a Number with equal slider ends by a part of its value only', () => {
    const tool = toolOf(addNode(getTemplate('grid')!.graph, 'number', { x: 0, y: 0 }))
    const [value, min, max] = ['value', 'min', 'max'].map((key) => tool.flatKey('n1', key))
    const params = { ...defaultParams(tool.params), [value]: 100, [min]: 5, [max]: 5 }
    const moves = Array.from({ length: 200 }, (_, i) =>
        Math.abs((offsetParams(tool, params, i / 200)[value] as number) - 100)
    )
    expect(Math.max(...moves)).toBeGreaterThan(1)
    expect(Math.max(...moves)).toBeLessThanOrEqual(0.08 * 100 + 0.001)
})

describe('offset strength', () => {
    const tool = tools.find((t) => canOffset(t, defaultParams(t.params)))!
    const params = defaultParams(tool.params)
    /** Summed distance of the copy's numbers from the original, as range fractions. */
    const distance = (strength: number) =>
        Object.entries<ParamSpec>(tool.params).reduce((sum, [key, spec]) => {
            if (spec.kind !== 'number') return sum
            const moved = offsetParams(tool, params, 0.42, strength)[key] as number
            return sum + Math.abs(moved - (params[key] as number)) / (spec.max - spec.min)
        }, 0)

    it('0% keeps the params; more strength moves them further', () => {
        expect(offsetParams(tool, params, 0.42, 0)).toEqual(params)
        expect(distance(100)).toBeGreaterThan(distance(25))
        expect(distance(25)).toBeGreaterThan(distance(5))
    })
})

describe('copy pens', () => {
    it('defaultCopyPen takes the lowest free slot above the pen, wrapping 8 to 1', () => {
        expect(defaultCopyPen(1, new Set([1, 2]))).toBe(3)
        expect(defaultCopyPen(8, new Set([8]))).toBe(1)
        expect(defaultCopyPen(7, new Set([7, 8, 1]))).toBe(2)
    })

    it('defaultCopyPen with every slot used is the next slot', () => {
        const all = new Set([1, 2, 3, 4, 5, 6, 7, 8])
        expect(defaultCopyPen(3, all)).toBe(4)
        expect(defaultCopyPen(8, all)).toBe(1)
    })

    it('copyPenMap keeps chosen pens, defaults new ones and drops unused ones', () => {
        expect(copyPenMap(new Set([1, 2]), { 1: 5, 4: 6 })).toEqual({ 1: 5, 2: 3 })
        expect(copyPenMap(new Set(), { 1: 5 })).toEqual({})
    })

    it('copyPenMap also maps pens only the copy uses; defaults still avoid the original pens', () => {
        expect(copyPenMap(new Set([1, 2]), {}, [2, 3])).toEqual({ 1: 3, 2: 3, 3: 4 })
        expect(copyPenMap(new Set([1]), { 4: 7 }, [4])).toEqual({ 1: 2, 4: 7 })
    })

    it('a second copy defaults to pens that neither the original nor the first copy uses', () => {
        // Original on 1 and 2, first copy on 3 and 4: the second copy goes to 5 and 6.
        expect(copyPenMap(new Set([1, 2]), {}, [], new Set([1, 2, 3, 4]))).toEqual({ 1: 5, 2: 5 })
        expect(copyPenMap(new Set([1, 2]), { 2: 4 }, [], new Set([1, 2, 3]))).toEqual({ 1: 4, 2: 4 })
    })

    it('joinGeometry puts the lines of all parts in one geometry, in order', () => {
        const a = packGeometry([{ pen: 1, points: [0, 0, 1, 1] }])
        const b = packGeometry([
            { pen: 3, points: [2, 2, 3, 3, 4, 4] },
            { pen: 5, points: [5, 5, 6, 6] },
        ])
        expect(joinGeometry([])).toBeNull()
        expect(joinGeometry([a])).toBe(a)
        const joined = joinGeometry([a, b])!
        expect(joined.pens).toEqual(new Uint8Array([1, 3, 5]))
        expect(joined.ends).toEqual(new Uint32Array([4, 10, 14]))
        expect(Array.from(joined.points)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6])
    })

    it('remapPens maps every line pen, shares the points and leaves the source alone', () => {
        const g = packGeometry([
            { pen: 1, points: [0, 0, 1, 1] },
            { pen: 2, points: [2, 2, 3, 3] },
        ])
        const out = remapPens(g, { 1: 4, 2: 1 })
        expect(Array.from(out.pens)).toEqual([4, 1])
        expect(out.points).toBe(g.points)
        expect(out.ends).toBe(g.ends)
        expect(Array.from(g.pens)).toEqual([1, 2])
    })
})

import { describe, expect, it } from 'vitest'
import { defaultParams } from '../params'
import { swirlyTool, getTool } from '../registry'
import { getTemplate, templates } from '../templates'
import { graphFromValues, toolOf, valuesOf, withValue } from './values'

const G = getTemplate('swirly')!.graph

describe('valuesOf', () => {
    it('is the default values of the tool, in its key order, and the same object for the same graph', () => {
        expect(valuesOf(G)).toEqual(defaultParams(swirlyTool.params))
        expect(Object.keys(valuesOf(G))).toEqual(Object.keys(swirlyTool.params))
        expect(valuesOf(G)).toBe(valuesOf(G))
    })

    it('is the default values of the tool for every built-in template', () => {
        for (const t of templates) {
            const tool = getTool(t.id)!
            expect(defaultParams(tool.params), t.id).toEqual(valuesOf(t.graph))
        }
    })
})

describe('withValue', () => {
    it('sets a value in a new graph that reuses the other nodes and the tool', () => {
        const next = withValue(G, 'stride', 2)
        expect(valuesOf(next).stride).toBe(2)
        expect(next).not.toBe(G)
        expect(next.nodes[1]).toBe(G.nodes[1])
        expect(next.nodes[0]).not.toBe(G.nodes[0])
        expect(G.nodes[0].params.stride).not.toBe(2)
        expect(toolOf(next)).toBe(toolOf(G))
    })

    it('returns the graph for an unknown key or the same value', () => {
        expect(withValue(G, 'stride', valuesOf(G).stride)).toBe(G)
        expect(withValue(G, 'nope', 1)).toBe(G)
        expect(withValue(G, '__proto__', 1)).toBe(G)
        expect(withValue(G, 'constructor', 1)).toBe(G)
    })
})

describe('graphFromValues', () => {
    it('sanitizes flat values onto the owner nodes', () => {
        const next = graphFromValues(G, { stride: 999, borderInset: 7.5, nope: 1 })
        const spec = swirlyTool.params.stride as { max: number }
        const values = valuesOf(next)
        expect(values.stride).toBe(spec.max)
        expect(values.borderInset).toBe(7.5)
        expect(values).toEqual({ ...valuesOf(G), stride: spec.max, borderInset: 7.5 })
        expect(Object.keys(values)).not.toContain('nope')
    })

    it('never throws for untrusted values', () => {
        const hostile = JSON.parse('{"__proto__": {"stride": 2}, "constructor": 1}')
        for (const raw of [null, undefined, 'x', 5, [], [1], hostile]) {
            expect(valuesOf(graphFromValues(G, raw))).toEqual(valuesOf(G))
        }
    })
})

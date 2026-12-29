import type { PenStyle } from '@xpen/vector/line-art-svg'
import { describe, expect, it } from 'vitest'
import { layerPensForFile, matchLayerPens, nearestPen, samePenMap } from './match-pens'

const pens: PenStyle[] = [
    { color: '#111111', widthMm: 0.3 },
    { color: '#ff0000', widthMm: 0.3 },
    { color: '#0000ff', widthMm: 0.3 },
]

describe('nearestPen', () => {
    it('picks the closest color', () => {
        expect(nearestPen('#d00000', pens)).toBe(2)
        expect(nearestPen('#3030ff', pens)).toBe(3)
        expect(nearestPen('#000', pens)).toBe(1)
        expect(nearestPen('rgb(250, 10, 10)', pens)).toBe(2)
    })
    it('falls back to slot 1 for an unreadable color', () => {
        expect(nearestPen('teal', pens)).toBe(1)
    })
})

describe('matchLayerPens', () => {
    it('matches stroke layers only', () => {
        const layers = [
            { id: 'layer-1', key: 'stroke:#e00000' },
            { id: 'layer-2', key: 'pen:3' },
            { id: 'layer-3', key: 'inkscape:1' },
            { id: 'layer-4', key: 'stroke:#0000f0' },
            { id: 'layer-5', key: 'stroke:teal' },
        ]
        expect(matchLayerPens(layers, pens)).toEqual({ 'layer-1': 2, 'layer-4': 3 })
    })
})

describe('layerPensForFile', () => {
    const file = { name: 'a.svg', text: '' }
    const layers = [{ id: 'layer-1', key: 'stroke:#ff0000' }]

    it('matches once the new file data has arrived', () => {
        expect(layerPensForFile(null, file, null, undefined, pens)).toBeNull()
        expect(layerPensForFile(null, file, { name: 'old.svg', text: '' }, layers, pens)).toBeNull()
        expect(layerPensForFile(null, file, file, layers, pens)).toEqual({ handled: file, layerPens: { 'layer-1': 2 } })
    })
    it('does nothing again for the same file', () => {
        expect(layerPensForFile(file, file, file, layers, pens)).toBeNull()
    })
    it('clears the map when the file is removed', () => {
        expect(layerPensForFile(file, null, file, layers, pens)).toEqual({ handled: null, layerPens: {} })
    })
    it('resets for another file', () => {
        const next = { name: 'b.svg', text: '' }
        expect(layerPensForFile(file, next, next, [{ id: 'layer-1', key: 'pen:2' }], pens)).toEqual({
            handled: next,
            layerPens: {},
        })
    })
})

describe('samePenMap', () => {
    it('is true for the same pens in a different object', () => {
        expect(samePenMap({}, {})).toBe(true)
        expect(samePenMap({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true)
    })
    it('is false for another pen, a missing layer or an extra layer', () => {
        expect(samePenMap({ a: 1 }, { a: 2 })).toBe(false)
        expect(samePenMap({ a: 1 }, { a: 1, b: 1 })).toBe(false)
        expect(samePenMap({ a: 1, b: 1 }, { a: 1 })).toBe(false)
        expect(samePenMap({ b: 1 }, { a: 1 })).toBe(false)
        expect(samePenMap(null, {})).toBe(false)
    })
})

import { describe, expect, it } from 'vitest'
import { addNode, setExposed } from './edit'
import { exposedKey, missingNodeTypes, nodeName, panelSchema } from './panel'
import { toolOf } from './values'
import { getTemplate, templates } from '../templates'

const swirly = () => getTemplate('swirly')!.graph
/** Swirly plus a second Swirly node `n1`, both with `stride` exposed. */
const two = () => setExposed(addNode(swirly(), 'swirly', { x: 0, y: 0 }), ['core.stride', 'n1.stride'], true)

describe('nodeName', () => {
    it('is the type name, numbered from the second node of a type', () => {
        const g = addNode(swirly(), 'swirly', { x: 0, y: 0 })
        expect(nodeName(swirly(), 'core')).toBe('Swirly')
        expect(nodeName(g, 'core')).toBe('Swirly')
        expect(nodeName(g, 'n1')).toBe('Swirly 2')
    })
    it('prefers the label, counts labelled nodes of the type, and returns an unknown id', () => {
        const g = addNode(swirly(), 'swirly', { x: 0, y: 0 })
        const labelled = { ...g, nodes: g.nodes.map((n) => (n.id === 'core' ? { ...n, label: 'Rings' } : n)) }
        expect(nodeName(labelled, 'core')).toBe('Rings')
        expect(nodeName(labelled, 'n1')).toBe('Swirly 2')
        expect(nodeName(g, 'nope')).toBe('nope')
    })
})

describe('panelSchema', () => {
    it('shows the exposed params of each built-in template in the order of the tool, as the tool specs', () => {
        for (const { graph: g } of templates) {
            const schema = panelSchema(g, null)
            const { params } = toolOf(g)
            expect(Object.keys(schema)).toEqual(Object.keys(params))
            for (const key of Object.keys(schema)) expect(schema[key]).toBe(params[key])
        }
    })
    it('leaves out a param that is not exposed', () => {
        const g = setExposed(swirly(), ['core.stride'], false)
        expect(Object.keys(panelSchema(g, null))).not.toContain('stride')
    })
    it('shows all params of the selected node, exposed or not', () => {
        const g = setExposed(swirly(), swirly().exposed, false)
        expect(Object.keys(panelSchema(g, null))).toEqual([])
        const keys = Object.keys(panelSchema(g, 'place'))
        expect(keys).toHaveLength(4)
        expect(keys.every((k) => toolOf(g).owners[k].node === 'place')).toBe(true)
    })
    it('ignores an unknown selection', () => {
        expect(panelSchema(swirly(), 'nope')).toEqual(panelSchema(swirly(), null))
    })
    it('adds the node name to the section when two nodes of one type show params', () => {
        const g = two()
        const schema = panelSchema(g, null)
        const { params } = toolOf(g)
        const section = (params.stride as { section?: string }).section ?? 'Parameters'
        expect((schema.stride as { section?: string }).section).toBe(`${section} · Swirly`)
        expect((schema['n1.stride'] as { section?: string }).section).toBe(`${section} · Swirly 2`)
        expect(schema.stride).toEqual({ ...params.stride, section: `${section} · Swirly` })
        expect(schema.stride).not.toBe(params.stride)
    })
    it('adds the node name to the sections of two source nodes of different types that show params', () => {
        const g = setExposed(addNode(getTemplate('grid')!.graph, 'swirly', { x: 0, y: 0 }), ['n1.stride'], true)
        const schema = panelSchema(g, null)
        const { params, owners } = toolOf(g)
        const names: Record<string, string> = { core: 'Grid', n1: 'Swirly' }
        for (const key of Object.keys(schema)) {
            const section = (params[key] as { section?: string }).section ?? 'Parameters'
            const name = names[owners[key].node]
            expect((schema[key] as { section?: string }).section).toBe(name ? `${section} · ${name}` : section)
        }
        expect(Object.values(owners).some((o) => o.node === 'n1' && o.key === 'stride')).toBe(true)
        // The position node is no source: its sections stay.
        const place = Object.keys(schema).find((k) => owners[k].node === 'place')!
        expect(schema[place]).toBe(params[place])
    })
    it('keeps the sections when only one of two nodes of a type shows params', () => {
        const g = setExposed(two(), ['n1.stride'], false)
        expect(panelSchema(g, null).stride).toBe(toolOf(g).params.stride)
    })
})

describe('exposedKey', () => {
    it('is <node>.<param> of a flat key', () => {
        const g = two()
        expect(exposedKey(g, 'stride')).toBe('core.stride')
        expect(exposedKey(g, 'n1.stride')).toBe('n1.stride')
        expect(exposedKey(g, 'nope')).toBeNull()
        expect(exposedKey(g, 'constructor')).toBeNull()
    })
})

describe('missingNodeTypes', () => {
    const raw = (...types: unknown[]) => ({ nodes: types.map((type, i) => ({ id: `n${i}`, type })) })
    it('is empty for a valid graph and for a non-record', () => {
        expect(missingNodeTypes(swirly())).toEqual([])
        expect(missingNodeTypes(null)).toEqual([])
        expect(missingNodeTypes('x')).toEqual([])
        expect(missingNodeTypes({ nodes: 3 })).toEqual([])
    })
    it('lists unknown types once, cut to 40 characters, at most 5, strings only', () => {
        expect(missingNodeTypes(raw('plot', 'future', 'future'))).toEqual(['future'])
        expect(missingNodeTypes(raw('x'.repeat(100)))).toEqual(['x'.repeat(40)])
        expect(missingNodeTypes(raw(...'abcdefghi'.split('')))).toHaveLength(5)
        expect(missingNodeTypes(raw(7, null, 'future', undefined))).toEqual(['future'])
        expect(missingNodeTypes({ nodes: [null, 'x', 4, { type: 'toString' }] })).toEqual(['toString'])
    })
})

describe('panelSchema sections of shared labels', () => {
    const grid = () => getTemplate('grid')!.graph
    const sectionOf = (spec: unknown) => (spec as { section?: string }).section
    it('names only the section where two nodes show a param with the same section and label', () => {
        const g = setExposed(addNode(grid(), 'background', { x: 0, y: 0 }), ['n1.bgAngle'], true)
        const schema = panelSchema(g, null)
        const { params, owners } = toolOf(g)
        for (const key of Object.keys(schema)) {
            const own = owners[key]
            const section = sectionOf(params[key]) ?? 'Parameters'
            if (own.node === 'n1') expect(sectionOf(schema[key])).toBe('Background · Background')
            else if (section === 'Background') expect(sectionOf(schema[key])).toBe('Background · Grid')
            else expect(schema[key]).toBe(params[key])
        }
        expect(Object.values(schema).some((s) => sectionOf(s) === 'Background · Grid')).toBe(true)
    })
    it('names no section of Grid for nodes with a shapes input', () => {
        let g = addNode(addNode(grid(), 'ramp-colours', { x: 0, y: 0 }), 'spread-pens', { x: 0, y: 0 })
        g = setExposed(g, ['n1.fillStart', 'n2.pens'], true)
        const schema = panelSchema(g, null)
        const { params, owners } = toolOf(g)
        for (const key of Object.keys(schema)) {
            if (owners[key].node === 'core') expect(schema[key]).toBe(params[key])
        }
        expect(Object.keys(schema).some((k) => owners[k].node === 'n1')).toBe(true)
    })
})

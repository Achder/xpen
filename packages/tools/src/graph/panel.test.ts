import { describe, expect, it } from 'vitest'
import type { ParamSchema } from '../define'
import { addNode, addSubGraph, connect, removeNodes, removeWires, setExposed, showSocket } from './edit'
import { getNodeType } from './nodes'
import { partId, subGraphs } from './splits'
import type { Graph } from './types'
import { editorLevel, exposedKey, missingNodeTypes, nodeName, panelSchema } from './panel'
import { duplicateItems, groupItems, renameGroup, ungroup } from './groups'
import { toolOf, valuesOf } from './values'
import { getTemplate, templates } from '../templates'
import { visibleParams } from '../params'
import { hiddenParams, sha, specRow } from '../test-variants'

const swirly = () => getTemplate('swirly')!.graph
const grid = () => getTemplate('grid')!.graph
/** Swirly plus a second Swirly Rings node `n1`, both with `stride` exposed. */
const two = () => setExposed(addNode(swirly(), 'swirly-rings', { x: 0, y: 0 }), ['core.stride', 'n1.stride'], true)

describe('nodeName', () => {
    it('is the type name, numbered from the second node of a type', () => {
        const g = addNode(swirly(), 'swirly-rings', { x: 0, y: 0 })
        expect(nodeName(swirly(), 'core')).toBe('Swirly Rings')
        expect(nodeName(g, 'core')).toBe('Swirly Rings')
        expect(nodeName(g, 'n1')).toBe('Swirly Rings 2')
    })
    it('prefers the label, counts labelled nodes of the type, and returns an unknown id', () => {
        const g = addNode(swirly(), 'swirly-rings', { x: 0, y: 0 })
        const labelled = { ...g, nodes: g.nodes.map((n) => (n.id === 'core' ? { ...n, label: 'Rings' } : n)) }
        expect(nodeName(labelled, 'core')).toBe('Rings')
        expect(nodeName(labelled, 'n1')).toBe('Swirly Rings 2')
        expect(nodeName(g, 'nope')).toBe('nope')
    })
    it('is the name of a group', () => {
        expect(nodeName(grid(), 'core-group')).toBe('Warped Grid')
    })
})

describe('panelSchema', () => {
    it('shows the exposed params of each built-in template in the order of the tool, as the tool specs', () => {
        for (const { id, graph: g } of templates) {
            const schema = panelSchema(g, null)
            const { params, owners } = toolOf(g)
            const hidden = hiddenParams[id] ?? []
            const keys = Object.keys(params)
            expect(keys.filter((k) => !g.exposed.includes(`${owners[k].node}.${owners[k].key}`))).toEqual(hidden)
            expect(Object.keys(schema)).toEqual(keys.filter((k) => !hidden.includes(k)))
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
        expect((schema.stride as { section?: string }).section).toBe(`${section} · Swirly Rings`)
        expect((schema['n1.stride'] as { section?: string }).section).toBe(`${section} · Swirly Rings 2`)
        expect(schema.stride).toEqual({ ...params.stride, section: `${section} · Swirly Rings` })
        expect(schema.stride).not.toBe(params.stride)
    })
    it('adds the node name to the sections of two source nodes of different types that show params', () => {
        const g = setExposed(addNode(getTemplate('waves')!.graph, 'swirly-rings', { x: 0, y: 0 }), ['n1.stride'], true)
        const schema = panelSchema(g, null)
        const { params, owners } = toolOf(g)
        const names: Record<string, string> = { 'core-noise': 'Wave Rows', core: 'Wave Rows', n1: 'Swirly Rings' }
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

describe('the panel of Grid', () => {
    // Recorded on 7b7b71b, where one Warped Grid node had the params down to y - Stroke Width: section, flat key, label.
    const source = [
        ['Noise', 'noiseFreq', 'Noise Freq'],
        ['Noise', 'time', 'Time'],
        ['Noise', 'octaves', 'Octaves'],
        ['Noise', 'lacunarity', 'Lacunarity'],
        ['Noise', 'gain', 'Gain'],
        ['Noise', 'seed', 'Seed'],
        ['Grid', 'xShapes', 'x - Shapes'],
        ['Grid', 'yShapes', 'y - Shapes'],
        ['Grid', 'xAmp', 'x - Amp'],
        ['Grid', 'yAmp', 'y - Amp'],
        ['Grid', 'xOffset', 'x - Offset'],
        ['Grid', 'yOffset', 'y - Offset'],
        ['Grid', 'scale', 'Scale'],
        ['Grid', 'fill', 'Fill'],
        ['Stroke', 'xStrokeWidth', 'x - Stroke Width'],
        ['Stroke', 'yStrokeWidth', 'y - Stroke Width'],
    ]
    const rest = [
        ['Grid Color', 'gridAngle', 'Grid Angle'],
        ['Grid Color', 'gridStart', 'Grid Start'],
        ['Grid Color', 'gridEnd', 'Grid End'],
        ['Background', 'bgAngle', 'Bg Angle'],
        ['Background', 'bgStart', 'Background Start'],
        ['Background', 'bgEnd', 'Background End'],
        ['Pens', 'rowPen', 'Row Pen'],
        ['Pens', 'columnPen', 'Column Pen'],
        ['Position', 'placeRotation', 'Rotate'],
        ['Position', 'placeScale', 'Overall Scale'],
        ['Position', 'placeX', 'Move Right'],
        ['Position', 'placeY', 'Move Down'],
        ['Pens', 'penMode', 'Pen Mode'],
        ['Pens', 'pen', 'Pen'],
        ['Pens', 'borderPen', 'Border Pen'],
        ['Border', 'border', 'Draw Border'],
        ['Border', 'borderInset', 'Inset (mm)'],
        ['Border', 'borderColor', 'Border Color'],
    ]
    const rows = (schema: ParamSchema) =>
        Object.entries(schema).map(([key, spec]) => [(spec as { section?: string }).section, key, spec.label])
    const named = (name: string) => source.map(([section, ...row]) => [`${section} · ${name}`, ...row])
    const withRings = () => setExposed(addNode(grid(), 'swirly-rings', { x: 0, y: 0 }), ['n1.stride'], true)

    it('the Grid panel is unchanged', () => {
        const schema = panelSchema(grid(), null)
        expect(rows(schema)).toEqual([...source, ...rest])
        // every field of the specs, recorded in the same place
        expect(sha(JSON.stringify(Object.entries(schema).map(([key, spec]) => specRow(key, spec))))).toBe(
            '08750531bb6e2ee4'
        )
        const rings = [['Shape · Swirly Rings', 'stride', 'Stride']]
        expect(rows(panelSchema(withRings(), null))).toEqual([...named('Warped Grid'), ...rest, ...rings])
    })

    it('keeps the reset of the old tool; a Frequency node of its own resets to 1', () => {
        expect(getTemplate('grid')!.specs!['core-freq.frequency'].reset).toBe(0.001)
        expect(getNodeType('frequency')!.params.frequency).toMatchObject({ reset: 1 })
    })

    it('names the sections by the outermost group', () => {
        const outer = renameGroup(groupItems(withRings(), ['core-group', 'core-hidden']), 'g1', 'Hills')
        expect(rows(panelSchema(outer, null)).slice(0, 16)).toEqual(named('Hills'))
    })

    it('names two nodes of one type in one group by the nodes', () => {
        const more = setExposed(addNode(grid(), 'noise', { x: 0, y: 0 }, undefined, 'core-group'), ['n1.time'], true)
        const sections = new Map(rows(panelSchema(more, null)).map(([section, key]) => [key, section]))
        expect(sections.get('time')).toBe('Noise · Noise')
        expect(sections.get('n1.time')).toBe('Noise · Noise 2')
        expect(sections.get('octaves')).toBe('Noise')
    })

    it('a group with no source in it is no source', () => {
        const g = groupItems(withRings(), ['core-pens', 'core-join'])
        expect(rows(panelSchema(g, null)).slice(16, 34)).toEqual(rest)
    })

    it('a pinned Number node names no other section', () => {
        const { owners } = toolOf(grid())
        let g = addNode(grid(), 'number', { x: 0, y: 0 })
        for (const { node, key } of [owners.xAmp, owners.yAmp]) g = connect(g, { from: 'n1', to: node, input: key })
        expect(g.wires.filter((w) => w.from === 'n1')).toHaveLength(2)
        g = setExposed(g, ['n1.value'], true)
        const number = (key: string, section: string) => [section, key, 'Value']
        expect(rows(panelSchema(g, null))).toEqual([...source, ...rest, number('value', 'Number')])
        // two of them are told apart by their names
        const two = setExposed(addNode(g, 'number', { x: 0, y: 0 }), ['n2.value'], true)
        expect(rows(panelSchema(two, null))).toEqual([
            ...source,
            ...rest,
            number('value', 'Number · Number'),
            number('n2.value', 'Number · Number 2'),
        ])
    })

    it('a selected group shows its pinned params', () => {
        const g = setExposed(withRings(), ['core-freq.frequency', 'core.fill'], false)
        const pinned = source.filter(([, key]) => key !== 'noiseFreq' && key !== 'fill')
        expect(rows(panelSchema(g, 'core-group'))).toEqual(pinned)
        // also the ones of a group in it
        const outer = groupItems(g, ['core-group', 'n1'])
        expect(rows(panelSchema(outer, 'g1')).map(([, key]) => key)).toEqual([
            ...pinned.map(([, key]) => key),
            'stride',
        ])
    })
})

describe('the panel of a sub graph in another graph', () => {
    const at = { x: 0, y: 300 }
    /** `<node>.<param>` of the shown params of the nodes `id`, `id-…`. */
    const shown = (g: Graph, id = 'n1') =>
        Object.keys(panelSchema(g, null))
            .map((flat) => exposedKey(g, flat)!)
            .filter((ref) => /^[^.-]+/.exec(ref)![0] === id)
    const sheetOrder = (type: string, id = 'n1') =>
        Object.values(subGraphs.get(type)!.keys).map((to) => `${partId(id, to.suffix)}.${to.key}`)

    it.each([...subGraphs.keys()])('%s has the params in the order of the old node', (type) => {
        const g = addSubGraph(addSubGraph(swirly(), type, at), type, at)
        const before = Object.keys(panelSchema(swirly(), null))
        expect(Object.keys(panelSchema(g, null)).slice(0, before.length)).toEqual(before)
        for (const id of ['n1', 'n2']) expect(shown(g, id)).toEqual(sheetOrder(type, id))
        // a hidden param leaves no gap
        const [first, second, ...rest] = sheetOrder(type)
        expect(shown(setExposed(g, [second], false))).toEqual([first, ...rest])
    })

    it('shows the sections of Displaced Rows as the old node did', () => {
        const schema = panelSchema(addSubGraph(swirly(), 'displaced-rows', at), 'n1-group')
        expect([...new Set(Object.values(schema).map((spec) => spec.section))]).toEqual(['Lines', 'Noise', 'Areas'])
    })

    it.each([...subGraphs.keys()])('a copied %s group has the order of the original', (type) => {
        const g = addSubGraph(swirly(), type, at)
        const copied = duplicateItems(g, ['n1-group'])
        // the copies come last, in the order of the originals
        const inner = g.nodes.filter((n) => n.group === 'n1-group')
        const copyOf = new Map(inner.map((n, i) => [n.id, copied.nodes[g.nodes.length + i].id]))
        const want = sheetOrder(type).map((ref) => {
            const [id, key] = ref.split('.')
            return `${copyOf.get(id)}.${key}`
        })
        const ids = new Set(copyOf.values())
        const got = Object.keys(panelSchema(copied, null)).map((flat) => exposedKey(copied, flat)!)
        expect(got.filter((ref) => ids.has(ref.split('.')[0]))).toEqual(want)
        expect(shown(copied)).toEqual(sheetOrder(type))
    })

    /** The order of the old node, without the params of the nodes `gone`. */
    const orderWithout = (type: string, gone: readonly string[], id = 'n1') =>
        sheetOrder(type, id).filter((ref) => !gone.includes(ref.split('.')[0]))
    const unwired = (g: Graph) =>
        removeWires(
            g,
            g.wires.filter((w) => /^n\d/.test(w.from))
        )

    it.each(
        [...subGraphs].flatMap(([type, { nodes }]) =>
            nodes.filter((n) => n.suffix !== '').map((n) => [type, partId('n1', n.suffix)])
        )
    )('%s without %s keeps the order, with the other nodes wired or not', (type, gone) => {
        const less = removeNodes(addSubGraph(swirly(), type, at), [gone])
        expect(shown(less)).toEqual(orderWithout(type, [gone]))
        expect(shown(unwired(less))).toEqual(orderWithout(type, [gone]))
    })

    it('finds the nodes behind a Warp that is wired straight into Lifted Rows', () => {
        const g = addSubGraph(swirly(), 'displaced-rows', at)
        const warp = { from: 'n1-warp', to: 'n1', input: 'pattern' }
        expect(shown(connect(g, warp))).toEqual(sheetOrder('displaced-rows'))
        const less = connect(removeNodes(g, ['n1-freq']), warp)
        expect(shown(less)).toEqual(orderWithout('displaced-rows', ['n1-freq']))
        // the wire says which of two Hills it is
        const more = setExposed(addNode(less, 'hills', at, getNodeType, 'n1-group'), ['n2.seed'], true)
        expect(shown(more)).toEqual(orderWithout('displaced-rows', ['n1-freq']))
        expect(shown(more, 'n2')).toEqual(['n2.seed'])
    })

    it('never takes a node of another group or copy', () => {
        const type = 'displaced-rows'
        const both = addSubGraph(addSubGraph(swirly(), type, at), type, at)
        /** All refs in panel order, without the params of the template. */
        const refs = (g: Graph) => {
            const own = new Set([...sheetOrder(type), ...sheetOrder(type, 'n2')])
            return Object.keys(panelSchema(g, null))
                .map((flat) => exposedKey(g, flat)!)
                .filter((ref) => own.has(ref))
        }
        // n1 has no Hills, n2 has no wire to its own: a node alone in its group is not for the other group
        const apart = unwired(removeNodes(both, ['n1-hills']))
        expect(refs(apart)).toEqual([...orderWithout(type, ['n1-hills']), ...sheetOrder(type, 'n2')])
        // on one level the place in the list of nodes says whose Hills it is
        const flat = ungroup(ungroup(apart, 'n1-group'), 'n2-group')
        expect(refs(flat)).toEqual(refs(apart))
        // the wires of all come first: n1 lacks its Hills, but the ones of n2 are not free
        const wired = ungroup(ungroup(removeNodes(both, ['n1-hills']), 'n1-group'), 'n2-group')
        expect(refs(wired)).toEqual([...orderWithout(type, ['n1-hills']), ...sheetOrder(type, 'n2')])
        // a new Hills that feeds the Octaves of a Warped Grid on the same level is not the one that n2 lacks
        let mixed = addSubGraph(addSubGraph(swirly(), 'warped-grid', at), type, at)
        mixed = ungroup(ungroup(removeNodes(mixed, ['n1-noise', 'n2-hills']), 'n1-group'), 'n2-group')
        mixed = setExposed(addNode(mixed, 'hills', at), ['n3.style', 'n3.octaves', 'n3.seed'], true)
        mixed = connect(mixed, { from: 'n3', to: 'n1-octaves', input: 'field' })
        const last = Object.keys(panelSchema(mixed, null)).map((flat) => exposedKey(mixed, flat)!)
        expect(last.slice(-3)).toEqual(['n3.style', 'n3.octaves', 'n3.seed'])
        expect(shown(mixed, 'n2')).toEqual(orderWithout(type, ['n2-hills'], 'n2'))
    })

    /** Two sub graphs of a type with all nodes on one level. */
    const pairOf = (type: string) =>
        ungroup(ungroup(addSubGraph(addSubGraph(swirly(), type, at), type, at), 'n1-group'), 'n2-group')
    /** The refs of the sub graphs `n1` and `n2` as the panel has them: a mix of the two shows. */
    const both = (g: Graph) =>
        Object.keys(panelSchema(g, null))
            .map((flat) => exposedKey(g, flat)!)
            .filter((ref) => /^n[12][-.]/.test(ref))
    const inTurn = (type: string, gone: readonly string[] = []) => [
        ...orderWithout(type, gone),
        ...orderWithout(type, gone, 'n2'),
    ]
    /** `g` with a new node of `type` in the wire between two nodes. */
    const between = (g: Graph, type: string, from: string, to: string) => {
        const { input } = g.wires.find((w) => w.from === from && w.to === to)!
        const more = addNode(g, type, at)
        const id = more.nodes.at(-1)!.id
        const key = getNodeType(type)!.inputs[0].key
        return connect(connect(more, { from, to: id, input: key }), { from: id, to, input })
    }

    it.each(
        [...subGraphs].flatMap(([type, { wires }]) =>
            wires.map(({ from, to }) => [type, partId('', from), partId('', to)] as const)
        )
    )('finds the nodes of two %s through a node between %s and %s', (type, from, to) => {
        const { input } = subGraphs.get(type)!.wires.find((w) => partId('', w.from) === from)!
        // of another type than the parts that are looked for behind it
        const pointsNode = from === '-scale' ? 'displace-points' : 'scale-points'
        const more = input === 'points' ? pointsNode : 'shift'
        let g = pairOf(type)
        for (const id of ['n1', 'n2']) {
            g = between(g, more, id + from, id + to)
            g = between(g, more, id + from, g.nodes.at(-1)!.id)
        }
        expect(both(g)).toEqual(inTurn(type))
    })

    it('a sub graph that is wired to the pattern of another one leaves it there', () => {
        for (const [type, last, input] of [
            ['displaced-rows', '-freq', 'pattern'],
            ['wave-rows', '-noise', 'pattern'],
            ['warped-grid', '-noise', 'field'],
        ]) {
            const pair = pairOf(type)
            const toId = type === 'warped-grid' ? '-octaves' : ''
            for (const [own, other] of [
                ['n1', 'n2'],
                ['n2', 'n1'],
            ]) {
                const g = connect(pair, { from: other + last, to: own + toId, input })
                expect(both(g)).toEqual(inTurn(type))
            }
        }
    })

    /** The refs of the nodes `ids` in panel order. */
    const refsOf = (g: Graph, ids: string[]) =>
        Object.keys(panelSchema(g, null))
            .map((flat) => exposedKey(g, flat)!)
            .filter((ref) => ids.includes(ref.split('.')[0]))
    const withPins = (g: Graph, id: string) => {
        const node = g.nodes.find((n) => n.id === id)!
        return setExposed(
            g,
            Object.keys(node.params).map((key) => `${id}.${key}`),
            true
        )
    }

    it.each(
        ['wave-rows', 'orb-slices', 'displaced-rows', 'ribbon-bands'].flatMap((type) =>
            [true, false].map((grouped) => ({ type, grouped }))
        )
    )('$type: a new pattern goes with the sub graph that it is wired to, grouped: $grouped', ({ type, grouped }) => {
        const { nodes, wires } = subGraphs.get(type)!
        const { from: suffix, input } = wires.find((w) => w.to === '')!
        const pattern = nodes.find((n) => n.suffix === suffix)!.type
        const others = nodes.filter((n) => n.suffix !== '')
        const pair = grouped ? addSubGraph(addSubGraph(swirly(), type, at), type, at) : pairOf(type)
        const bare = removeNodes(
            pair,
            ['n1', 'n2'].flatMap((id) => others.map((n) => partId(id, n.suffix)))
        )
        const add = (g: Graph, id: string, to: string) => {
            const more = addNode(g, pattern, at, getNodeType, grouped ? `${to}-group` : undefined)
            expect(more.nodes.at(-1)!.id).toBe(id)
            return withPins(connect(more, { from: id, to, input }), id)
        }
        const want = (root: string, id: string) =>
            Object.values(subGraphs.get(type)!.keys)
                .filter((to) => to.suffix === '' || to.suffix === suffix)
                .map((to) => `${to.suffix === '' ? root : id}.${to.key}`)
        const one = add(bare, 'n3', 'n1')
        expect(refsOf(one, ['n1', 'n3'])).toEqual(want('n1', 'n3'))
        const two = add(one, 'n4', 'n2')
        expect(refsOf(two, ['n1', 'n3'])).toEqual(want('n1', 'n3'))
        expect(refsOf(two, ['n2', 'n4'])).toEqual(want('n2', 'n4'))
    })

    it('Wave Lines and Row Noise nodes added by hand go in the pairs of their wires', () => {
        let g = swirly()
        for (const type of ['wave-lines', 'wave-lines', 'row-noise', 'row-noise']) g = addNode(g, type, at)
        for (const id of ['n1', 'n2', 'n3', 'n4']) g = withPins(g, id)
        for (const [line, noise] of [
            ['n1', 'n3'],
            ['n2', 'n4'],
        ]) {
            g = connect(g, { from: noise, to: line, input: 'pattern' })
        }
        for (const [line, noise] of [
            ['n1', 'n3'],
            ['n2', 'n4'],
        ]) {
            const want = Object.values(subGraphs.get('wave-rows')!.keys).map(
                (to) => `${to.suffix === '' ? line : noise}.${to.key}`
            )
            expect(refsOf(g, [line, noise])).toEqual(want)
        }
    })

    it('two sub graphs do not mix when one has the pattern of the other and that one has none', () => {
        for (const [type, last] of [
            ['wave-rows', '-noise'],
            ['orb-slices', '-freq'],
        ]) {
            const crossed = connect(pairOf(type), { from: `n2${last}`, to: 'n1', input: 'pattern' })
            const g = removeWires(crossed, [{ from: `n2${last}`, to: 'n2', input: 'pattern' }])
            const ids = both(g).map((ref) => ref.slice(0, 2))
            expect(ids).toEqual([...ids].sort())
            expect(new Set(both(g))).toEqual(new Set(inTurn(type)))
        }
    })

    it('finds the nodes behind a missing one by their way to the output', () => {
        const type = 'displaced-rows'
        let g = removeNodes(pairOf(type), ['n1-freq', 'n2-freq'])
        for (const id of ['n1', 'n2']) g = connect(g, { from: `${id}-warp`, to: id, input: 'pattern' })
        expect(both(g)).toEqual(inTurn(type, ['n1-freq', 'n2-freq']))
    })

    it('a new pattern that feeds another sub graph through a node is not free', () => {
        const type = 'displaced-rows'
        let g = addSubGraph(addSubGraph(swirly(), 'warped-grid', at), type, at)
        g = ungroup(ungroup(removeNodes(g, ['n1-noise', 'n2-hills']), 'n1-group'), 'n2-group')
        g = setExposed(addNode(addNode(g, 'hills', at), 'shift', at), ['n3.seed'], true)
        g = connect(connect(g, { from: 'n3', to: 'n4', input: 'field' }), {
            from: 'n4',
            to: 'n1-octaves',
            input: 'field',
        })
        expect(shown(g, 'n2')).toEqual(orderWithout(type, ['n2-hills'], 'n2'))
        expect(
            Object.keys(panelSchema(g, null))
                .map((flat) => exposedKey(g, flat))
                .at(-1)
        ).toBe('n3.seed')
    })

    it('a wire past a loose part of the own run does not take the node of another sub graph', () => {
        const g = connect(removeNodes(pairOf('fabric-sheet'), ['n1-ripples', 'n2-folds']), {
            from: 'n1-folds',
            to: 'n2',
            input: 'pattern',
        })
        const ids = both(g).map((ref) => ref.slice(0, 2))
        expect(ids).toEqual([...ids].sort())
    })

    it('two sub graphs on one level without their wires do not mix', () => {
        expect(both(unwired(pairOf('displaced-rows')))).toEqual(inTurn('displaced-rows'))
    })

    it('a pattern node that two sources share is ordered one time, and no param is lost', () => {
        let g = addSubGraph(addSubGraph(swirly(), 'wave-rows', at), 'wave-rows', at)
        g = connect(removeNodes(g, ['n2-noise']), { from: 'n1-noise', to: 'n2', input: 'pattern' })
        expect(shown(g)).toEqual(sheetOrder('wave-rows'))
        expect(shown(g, 'n2')).toEqual(sheetOrder('wave-rows', 'n2').filter((ref) => ref.startsWith('n2.')))
    })

    it('other params keep their places', () => {
        const g = addSubGraph(swirly(), 'displaced-rows', at)
        const more = setExposed(addNode(g, 'noise', at), ['n2.time'], true)
        expect(Object.keys(panelSchema(more, null)).at(-1)).toBe(toolOf(more).flatKey('n2', 'time'))
    })
})

describe('the params of a node whose output is not used', () => {
    const at = { x: 0, y: 300 }
    const orb = () => getTemplate('orb')!.graph
    const withParam = (g: Graph, id: string, key: string, value: number): Graph => ({
        ...g,
        nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, [key]: value } } : n)),
    })
    /** `<node>.<param>` of what the panel shows of the nodes `ids`, with the values of the graph. */
    const visible = (g: Graph, ids: string[], selected: string | null = null) =>
        visibleParams(panelSchema(g, selected), valuesOf(g), 'lineArt')
            .map((flat) => exposedKey(g, flat)!)
            .filter((ref) => ids.includes(ref.split('.')[0]))
    const pattern = ['core-bumps', 'core-freq']

    it('Orb shows Grain and Seed only with Dents', () => {
        expect(visible(withParam(orb(), 'core', 'dents', 0), pattern)).toEqual([])
        expect(visible(withParam(orb(), 'core', 'dents', 0.01), pattern)).toEqual([
            'core-freq.frequency',
            'core-bumps.seed',
        ])
    })

    it('shows them with Dents 0 when they feed another node too', () => {
        const flat = withParam(orb(), 'core', 'dents', 0)
        const more = addNode(flat, 'wave-lines', at)
        const wire = (from: string) => connect(more, { from, to: 'n1', input: 'pattern' })
        expect(visible(wire('core-bumps'), pattern)).toEqual(['core-bumps.seed'])
        expect(visible(wire('core-freq'), pattern)).toEqual(['core-freq.frequency', 'core-bumps.seed'])
        // a second Ball Slices reads the pattern by its own Dents
        const two = connect(addNode(flat, 'ball-slices', at), { from: 'core-freq', to: 'n1', input: 'pattern' })
        expect(visible(withParam(two, 'n1', 'dents', 0), pattern)).toEqual([])
        expect(visible(withParam(two, 'n1', 'dents', 0.01), pattern)).toHaveLength(2)
    })

    it('a group from the menu follows its Dents, also in the open group', () => {
        const g = addSubGraph(swirly(), 'orb-slices', at)
        const ids = ['n1-bumps', 'n1-freq']
        for (const selected of [null, 'n1-group']) {
            expect(visible(withParam(g, 'n1', 'dents', 0), ids, selected)).toEqual([])
            expect(visible(withParam(g, 'n1', 'dents', 0.01), ids, selected)).toHaveLength(2)
        }
    })

    it('a Wave wired by hand hides with the pins and shows when it is selected alone', () => {
        let g = setExposed(addNode(withParam(orb(), 'core', 'dents', 0), 'wave', at), ['n1.shape'], true)
        // it feeds nothing yet
        expect(visible(g, ['n1'])).toEqual(['n1.shape'])
        const alone = visible(g, ['n1'], 'n1')
        g = connect(g, { from: 'n1', to: 'core', input: 'pattern' })
        expect(visible(g, ['n1'])).toEqual([])
        expect(visible(g, ['n1'], 'n1')).toEqual(alone)
        expect(alone).toContain('n1.shape')
        // now Frequency feeds nothing
        expect(visible(g, pattern)).toHaveLength(2)
    })

    it('finishes with very many ways from a node to the input', () => {
        let g = withParam(orb(), 'core', 'dents', 0)
        g = setExposed(addNode(g, 'noise', at), ['n1.seed'], true)
        for (let i = 2; i <= 100; i++) {
            g = addNode(g, 'combine', at)
            for (const input of ['a', 'b']) g = connect(g, { from: `n${i - 1}`, to: `n${i}`, input })
        }
        g = connect(g, { from: 'n100', to: 'core', input: 'pattern' })
        expect(visible(g, ['n1'])).toEqual([])
        expect(visible(withParam(g, 'core', 'dents', 0.01), ['n1'])).toEqual(['n1.seed'])
    })

    it('reads a wired Dents, and hides the number that drives a hidden param', () => {
        const number = (g: Graph, value: number) =>
            setExposed(withParam(addNode(g, 'number', at), 'n1', 'value', value), ['n1.value'], true)
        const dents = (value: number) => connect(number(orb(), value), { from: 'n1', to: 'core', input: 'dents' })
        expect(visible(dents(0), ['n1', ...pattern])).toEqual(['n1.value'])
        expect(visible(withParam(dents(0.05), 'core', 'dents', 0), ['n1', ...pattern])).toHaveLength(3)
        const grain = connect(number(orb(), 3), { from: 'n1', to: 'core-freq', input: 'frequency' })
        expect(visible(grain, ['n1'])).toEqual(['n1.value'])
        expect(visible(withParam(grain, 'core', 'dents', 0), ['n1'])).toEqual([])
    })
})

describe('exposedKey', () => {
    it('is <node>.<param> of a flat key', () => {
        const g = two()
        expect(exposedKey(g, 'stride')).toBe('core.stride')
        expect(exposedKey(g, 'n1.stride')).toBe('n1.stride')
        expect(exposedKey(grid(), 'xShapes')).toBe('core-points.columns')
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
    const sectionOf = (spec: unknown) => (spec as { section?: string }).section
    it('names only the section where two nodes show a param with the same section and label', () => {
        const g = setExposed(addNode(grid(), 'background', { x: 0, y: 0 }), ['n1.bgAngle'], true)
        const schema = panelSchema(g, null)
        const { params, owners } = toolOf(g)
        for (const key of Object.keys(schema)) {
            const own = owners[key]
            const section = sectionOf(params[key]) ?? 'Parameters'
            if (own.node === 'n1') expect(sectionOf(schema[key])).toBe('Background · Background')
            else if (section === 'Background') expect(sectionOf(schema[key])).toBe('Background · Grid Colours')
            else expect(schema[key]).toBe(params[key])
        }
        expect(Object.values(schema).some((s) => sectionOf(s) === 'Background · Grid Colours')).toBe(true)
    })
    it('names no section of Grid for nodes with a shapes input', () => {
        let g = addNode(addNode(grid(), 'ramp-colours', { x: 0, y: 0 }), 'spread-pens', { x: 0, y: 0 })
        g = setExposed(g, ['n1.fillStart', 'n2.pens'], true)
        const schema = panelSchema(g, null)
        const { params, owners } = toolOf(g)
        for (const key of Object.keys(schema)) {
            const { node } = owners[key]
            if (node === 'core' || node.startsWith('core-')) expect(schema[key]).toBe(params[key])
        }
        expect(Object.keys(schema).some((k) => owners[k].node === 'n1')).toBe(true)
    })
})

it('a socket has the label that the panel shows, also when a wire is connected and on a group', () => {
    const g = showSocket(addNode(grid(), 'number', { x: 0, y: 0 }), 'core-displace', 'xAmount', true)
    const wired = connect(g, { from: 'n1', to: 'core-displace', input: 'xAmount' })
    for (const graph of [g, wired]) {
        const { label } = panelSchema(graph, 'core-displace')[toolOf(graph).flatKey('core-displace', 'xAmount')]
        expect(label).toBe('x - Amp')
        const inside = editorLevel(graph, 'core-group').items.find((i) => i.id === 'core-displace')!
        expect(inside.inputs.find((i) => i.handle === 'xAmount')!.label).toBe(label)
    }
    const group = editorLevel(wired, null).items.find((i) => i.id === 'core-group')!
    expect(group.inputs.map((i) => i.label)).toEqual([`x - Amp · ${nodeName(wired, 'core-displace')}`])
})

import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
    addNode,
    cityTool,
    connect,
    defaultParams,
    defineTool,
    getTemplate,
    gridTool,
    importTool,
    textTool,
    toolOf,
    type ImageValue,
    type Mode,
    type ParamValue,
} from '@xpen/tools'
import { expect, test, vi } from 'vitest'
import { numberControl, ParamPanel, sectionItems } from './ParamPanel'
import type { AnyTool } from './prepare-runner'

type Values = Record<string, ParamValue>

function renderPanel(tool: AnyTool, values: Values, mode: Mode, data: unknown = undefined) {
    const onChange = vi.fn()
    const onEditStart = vi.fn()
    const utils = render(
        <ParamPanel tool={tool} values={values} mode={mode} data={data} onChange={onChange} onEditStart={onEditStart} />
    )
    return { ...utils, onChange, onEditStart }
}

const grid = gridTool as AnyTool
const imp = importTool as AnyTool

test('grid in line art shows noise params but not color-only ones', () => {
    renderPanel(grid, defaultParams(grid.params), 'lineArt')
    expect(screen.getByLabelText('Noise Freq')).toBeInTheDocument()
    expect(screen.queryByLabelText('Grid Start')).toBeNull()
})

test('grid in color shows both', () => {
    renderPanel(grid, defaultParams(grid.params), 'color')
    expect(screen.getByLabelText('Noise Freq')).toBeInTheDocument()
    expect(screen.getByLabelText('Grid Start')).toBeInTheDocument()
})

test('sections are titled in first-seen order', () => {
    renderPanel(grid, defaultParams(grid.params), 'lineArt')
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(titles).toEqual(['Noise', 'Grid', 'Stroke', 'Position', 'Pens', 'Border'])
})

test('moving a slider calls onChange with the key and value', () => {
    const { onChange } = renderPanel(grid, defaultParams(grid.params), 'lineArt')
    fireEvent.change(screen.getByLabelText('Noise Freq'), { target: { value: '1.5' } })
    expect(onChange).toHaveBeenCalledWith('noiseFreq', 1.5)
})

test('New seed sets a random seed in [0, 1)', async () => {
    const { onChange } = renderPanel(grid, defaultParams(grid.params), 'lineArt')
    await userEvent.click(screen.getByRole('button', { name: 'New seed' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    const [key, n] = onChange.mock.calls[0]
    expect(key).toBe('seed')
    expect(n).toBeGreaterThanOrEqual(0)
    expect(n).toBeLessThan(1)
})

test('Reset parameters is offered', () => {
    renderPanel(grid, defaultParams(grid.params), 'lineArt')
    expect(screen.getByRole('button', { name: 'Reset parameters' })).toBeInTheDocument()
})

test('import hides Scale % unless fit is scale', () => {
    const { rerender } = renderPanel(imp, { ...defaultParams(imp.params), fit: 'fit' }, 'lineArt')
    expect(screen.queryByLabelText('Scale %')).toBeNull()
    rerender(
        <ParamPanel
            tool={imp}
            values={{ ...defaultParams(imp.params), fit: 'scale' }}
            mode="lineArt"
            data={undefined}
            onChange={vi.fn()}
        />
    )
    expect(screen.getByLabelText('Scale %')).toBeInTheDocument()
})

test('uploading a file reads it into name and text', async () => {
    const { container, onChange } = renderPanel(imp, defaultParams(imp.params), 'lineArt')
    expect(screen.getByRole('button', { name: 'Open file…' })).toBeInTheDocument()
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(input.accept).toBe('.svg,.hpgl,.plt,.hpg')
    await userEvent.upload(input, new File(['<svg/>'], 'a.svg'))
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('file', { name: 'a.svg', text: '<svg/>' }))
})

test('a file above the size limit is not read', async () => {
    const { container, onChange } = renderPanel(imp, defaultParams(imp.params), 'lineArt')
    const file = new File(['<svg/>'], 'big.svg')
    Object.defineProperty(file, 'size', { value: 10_000_001 })
    const text = vi.spyOn(file, 'text')
    await userEvent.upload(container.querySelector<HTMLInputElement>('input[type="file"]')!, file)
    expect(await screen.findByText('big.svg is too large (more than 10 MB).')).toBeInTheDocument()
    expect(text).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
})

test('the current file name is shown', () => {
    renderPanel(imp, { ...defaultParams(imp.params), file: { name: 'drawing.svg', text: '<svg/>' } }, 'lineArt')
    expect(screen.getByText('drawing.svg')).toBeInTheDocument()
})

const layers = {
    drawing: {
        format: 'svg',
        warnings: [],
        layers: [
            { id: 'layer-1', name: 'Outline', geometry: [] },
            { id: 'layer-2', name: 'Fill', geometry: [] },
        ],
    },
    error: null,
}

test('checklist: checked means visible, clicking toggles membership in the hidden list', async () => {
    const { onChange } = renderPanel(imp, { ...defaultParams(imp.params), hiddenLayers: ['layer-1'] }, 'lineArt', {
        core: layers,
    })
    const first = screen.getByRole('checkbox', { name: 'Outline (0)' })
    const second = screen.getByRole('checkbox', { name: 'Fill (0)' })
    expect(first).not.toBeChecked()
    expect(second).toBeChecked()
    await userEvent.click(first)
    expect(onChange).toHaveBeenLastCalledWith('hiddenLayers', [])
    await userEvent.click(second)
    expect(onChange).toHaveBeenLastCalledWith('hiddenLayers', ['layer-1', 'layer-2'])
})

test('checklist with no options renders nothing', () => {
    renderPanel(imp, defaultParams(imp.params), 'lineArt', { core: { drawing: null, error: null } })
    expect(screen.queryByText('Layers')).toBeNull()
    // Only the shared Border toggle: no layer checkboxes.
    expect(screen.getAllByRole('checkbox')).toEqual([screen.getByRole('checkbox', { name: 'Draw Border' })])
})

const city = cityTool as AnyTool

const renderCity = (values: Values = {}) =>
    renderPanel(city, { ...defaultParams(city.params), ...values }, 'lineArt', {})

test('city street classes: checked means drawn, clicking adds or removes the class', async () => {
    const { onChange } = renderCity()
    const shown = defaultParams(city.params).streetClasses as string[]
    const motorway = screen.getByRole('checkbox', { name: 'Motorway' })
    const rail = screen.getByRole('checkbox', { name: 'Rail' })
    expect(motorway).toBeChecked()
    expect(rail).not.toBeChecked()
    await userEvent.click(rail)
    expect(onChange).toHaveBeenLastCalledWith('streetClasses', [...shown, 'rail'])
    await userEvent.click(motorway)
    expect(onChange).toHaveBeenLastCalledWith(
        'streetClasses',
        shown.filter((c) => c !== 'motorway')
    )
})

test('city address is sent on Enter, not per key', async () => {
    const { onChange } = renderCity()
    const field = screen.getByLabelText('Address')
    await userEvent.type(field, 'Main Street 1')
    expect(field).toHaveValue('Main Street 1')
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    expect(onChange.mock.calls).toEqual([['address', 'Main Street 1']])
})

test('city address is sent when the field loses focus, and only when it differs', async () => {
    const { onChange } = renderCity({ address: 'Old Town' })
    const field = screen.getByLabelText('Address')
    await userEvent.click(field)
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.clear(field)
    await userEvent.type(field, 'Main Street 1')
    await userEvent.tab()
    expect(onChange.mock.calls).toEqual([['address', 'Main Street 1']])
})

test('city address shows a value changed from outside, such as by undo', async () => {
    const onChange = vi.fn()
    const panel = (address: string) => (
        <ParamPanel
            tool={city}
            values={{ ...defaultParams(city.params), address }}
            mode="lineArt"
            data={undefined}
            onChange={onChange}
        />
    )
    const { rerender } = render(panel('Old Town'))
    await userEvent.type(screen.getByLabelText('Address'), ' half')
    rerender(panel('New Town'))
    expect(screen.getByLabelText('Address')).toHaveValue('New Town')
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
})

test('text heading still changes per key', async () => {
    const text = textTool as AnyTool
    const { onChange } = renderPanel(text, { ...defaultParams(text.params), heading: '' }, 'lineArt')
    await userEvent.type(screen.getByRole('textbox', { name: 'Heading' }), 'a')
    expect(onChange.mock.calls).toEqual([['heading', 'a']])
})

test('pointerdown on a slider calls onEditStart', () => {
    const { onEditStart } = renderPanel(grid, defaultParams(grid.params), 'lineArt')
    fireEvent.pointerDown(screen.getByLabelText('Scale'))
    expect(onEditStart).toHaveBeenCalledTimes(1)
})

const ballsTool = {
    id: 'balls',
    name: 'Balls',
    params: { balls: { kind: 'handles', label: 'Balls', maxCount: 3, default: [{ x: 0.5, y: 0.5, radius: 0.3 }] } },
    lineArt: () => [],
} as unknown as AnyTool

test('handles: Add appends a random handle', async () => {
    const rand = vi.spyOn(Math, 'random')
    for (const v of [0.25, 0.5, 0.9, 0.5]) rand.mockReturnValueOnce(v)
    const { onChange } = renderPanel(ballsTool, { balls: [{ x: 0.5, y: 0.5, radius: 0.3 }] }, 'lineArt')
    expect(screen.getByText('Balls')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onChange).toHaveBeenCalledWith('balls', [
        { x: 0.5, y: 0.5, radius: 0.3 },
        { x: 0.25, y: 0.5, radius: 0.2 },
    ])
    rand.mockRestore()
})

test('handles: Remove last is disabled at 1, Add at maxCount', async () => {
    const one = { x: 0.1, y: 0.1, radius: 0.1 }
    const { onChange, unmount } = renderPanel(ballsTool, { balls: [one] }, 'lineArt')
    expect(screen.getByRole('button', { name: 'Remove last' })).toBeDisabled()
    unmount()
    const r = renderPanel(ballsTool, { balls: [one, one, one] }, 'lineArt')
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Remove last' }))
    expect(r.onChange).toHaveBeenCalledWith('balls', [one, one])
    expect(onChange).not.toHaveBeenCalled()
})

const imageTool = defineTool({
    id: 'imgtool',
    name: 'Img',
    params: { img: { kind: 'image', label: 'Image' } },
    lineArt: () => [],
}) as AnyTool

const decoded = { id: 'a:1:2:1x1', name: 'a.png', width: 1, height: 1, pixels: new Uint8ClampedArray(4) }

function renderImage(decodeImage: (f: File) => Promise<ImageValue>, values: Values = { img: null }) {
    const onChange = vi.fn()
    const utils = render(
        <ParamPanel
            tool={imageTool}
            values={values}
            mode="lineArt"
            data={undefined}
            onChange={onChange}
            decodeImage={decodeImage}
        />
    )
    return { ...utils, onChange }
}

test('choosing an image decodes it and reports the result', async () => {
    const decode = vi.fn().mockResolvedValue(decoded)
    const { container, onChange } = renderImage(decode)
    expect(screen.getByRole('button', { name: 'Choose image…' })).toBeInTheDocument()
    expect(screen.getByText('No image')).toBeInTheDocument()
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(input.accept).toBe('image/*')
    await userEvent.upload(input, new File(['x'], 'a.png', { type: 'image/png' }))
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('img', decoded))
    expect(decode).toHaveBeenCalledTimes(1)
})

test('the current image name is shown', () => {
    renderImage(vi.fn(), { img: decoded })
    expect(screen.getByText('a.png')).toBeInTheDocument()
})

test('a failing decode shows a readable error and does not change the value', async () => {
    const { container, onChange } = renderImage(vi.fn().mockRejectedValue(new Error('Could not read this image.')))
    await userEvent.upload(
        container.querySelector<HTMLInputElement>('input[type="file"]')!,
        new File(['x'], 'b.png', { type: 'image/png' })
    )
    expect(await screen.findByText('Could not read this image.')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
})

const n = (more: object = {}) =>
    ({ kind: 'number', label: 'N', min: 0, max: 1, step: 0.01, default: 0, ...more }) as const

test('numberControl: explicit choice wins; small integer ranges get bars; the rest sliders', () => {
    expect(numberControl(n({ control: 'dial' }))).toBe('dial')
    expect(numberControl(n({ min: 1, max: 16, step: 1 }))).toBe('steps')
    expect(numberControl(n({ min: 1, max: 17, step: 1 }))).toBe('slider')
    expect(numberControl(n({ min: 1, max: 6, step: 1, control: 'slider' }))).toBe('slider')
    expect(numberControl(n())).toBe('slider')
})

test('sectionItems: a pair takes in its visible y, colors become one palette at the first color', () => {
    const schema = {
        a: n({ pair: { y: 'b', label: 'AB', control: 'sphere' } }),
        c1: { kind: 'color', label: 'C1', default: '#000000' },
        b: n(),
        t: { kind: 'toggle', label: 'T', default: false },
        c2: { kind: 'color', label: 'C2', default: '#ffffff' },
    } as const
    expect(sectionItems(schema, ['a', 'c1', 'b', 't', 'c2'])).toEqual([
        { type: 'pair', key: 'a', y: 'b', wide: false },
        { type: 'palette', keys: ['c1', 'c2'], wide: true },
        { type: 'switches', keys: ['t'], wide: true },
    ])
    // With y hidden, x stands alone and takes both columns.
    expect(sectionItems(schema, ['a', 't'])).toEqual([
        { type: 'param', key: 'a', wide: true },
        { type: 'switches', keys: ['t'], wide: true },
    ])
})

test('sectionItems: switches share one row, sliders pair before dials, an odd run gets one wide item', () => {
    const schema = {
        on: { kind: 'toggle', label: 'On', default: true },
        s1: n(),
        d1: n({ control: 'dial' }),
        s2: n(),
        hatch: { kind: 'toggle', label: 'Hatch', default: true },
        font: { kind: 'select', label: 'Font', default: 'a', options: [{ value: 'a', label: 'A long font name' }] },
        s3: n(),
    } as const
    expect(sectionItems(schema, Object.keys(schema))).toEqual([
        { type: 'switches', keys: ['on', 'hatch'], wide: true },
        // One dial: the first slider takes the row, so the dial pairs with the second.
        { type: 'param', key: 's1', wide: true },
        { type: 'param', key: 's2', wide: false },
        { type: 'param', key: 'd1', wide: false },
        { type: 'param', key: 'font', wide: true },
        { type: 'param', key: 's3', wide: true },
    ])
    // Three sliders: the last takes the row.
    expect(sectionItems({ a: n(), b: n(), c: n() }, ['a', 'b', 'c']).map((i) => i.wide)).toEqual([false, false, true])
})

test('x and y params keep their own labelled sliders', () => {
    const { onChange } = renderPanel(grid, defaultParams(grid.params), 'lineArt')
    fireEvent.change(screen.getByRole('slider', { name: 'y - Shapes' }), { target: { value: '10' } })
    expect(onChange).toHaveBeenCalledWith('yShapes', 10)
})

test('typing a value clamps it to the range and snaps it to the step', async () => {
    const { onChange } = renderPanel(grid, defaultParams(grid.params), 'lineArt')
    await userEvent.click(screen.getByRole('button', { name: 'Type Gain' }))
    await userEvent.keyboard('{Control>}a{/Control}7{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('gain', 1)
    await userEvent.click(screen.getByRole('button', { name: 'Type Gain' }))
    await userEvent.keyboard('{Control>}a{/Control}0.12345{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('gain', 0.123)
})

test('resetting a section sets only its changed params to their defaults, in one edit', async () => {
    const onChange = vi.fn()
    const onEditStart = vi.fn()
    const onEditEnd = vi.fn()
    const values = { ...defaultParams(grid.params), octaves: 3, gain: 0.5, xShapes: 7 }
    render(
        <ParamPanel
            tool={grid}
            values={values}
            mode="lineArt"
            data={undefined}
            onChange={onChange}
            onEditStart={onEditStart}
            onEditEnd={onEditEnd}
        />
    )
    await userEvent.click(screen.getByRole('button', { name: 'Reset Noise' }))
    expect(onChange.mock.calls).toEqual([
        ['octaves', 13],
        ['gain', 0.357],
    ])
    expect(onEditStart).toHaveBeenCalledTimes(1)
    expect(onEditEnd).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Reset Border' })).toBeNull()
})

test('a section collapses and opens from its title', async () => {
    renderPanel(grid, defaultParams(grid.params), 'lineArt')
    const title = screen.getByRole('button', { name: 'Noise' })
    await userEvent.click(title)
    expect(title).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Noise Freq')).toBeNull()
    await userEvent.click(title)
    expect(screen.getByLabelText('Noise Freq')).toBeInTheDocument()
})

test('import Align is a 3 × 3 grid of anchors', async () => {
    const { onChange } = renderPanel(imp, defaultParams(imp.params), 'lineArt')
    expect(screen.getByRole('radio', { name: 'Center' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('radio', { name: 'Bottom right' }))
    expect(onChange).toHaveBeenCalledWith('align', 'bottom-right')
})

const penTool = defineTool({
    id: 'pen-test',
    name: 'Pen test',
    params: {
        pen: { kind: 'pen', label: 'Line Pen', default: 1, hint: 'Which pen draws the lines.' },
        pens: { kind: 'penList', label: 'Pens', default: [1, 2], hint: 'Pens spread across the lines.' },
        layerPens: { kind: 'penMap', label: 'Layer Pens', hint: 'A pen per layer.' },
    },
    dynamicOptions: () => ({
        layerPens: [
            { value: 'a', label: 'Outline', defaultPen: 2 },
            { value: 'b', label: 'Fill' },
        ],
    }),
} as never) as AnyTool

function renderPens(values: Values = {}) {
    return renderPanel(penTool, { ...defaultParams(penTool.params), ...values }, 'lineArt', {})
}

test('picking a pen calls onChange with its slot', async () => {
    const { onChange } = renderPens()
    const group = screen.getByRole('group', { name: 'Line Pen' })
    await userEvent.click(within(group).getByRole('button', { name: 'Pen 3' }))
    expect(onChange).toHaveBeenCalledWith('pen', 3)
})

test('the last remaining pen of a list cannot be removed', async () => {
    const { onChange } = renderPens({ pens: [4] })
    expect(screen.getByRole('button', { name: 'Remove position 1' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Remove position 1' }))
    expect(onChange).not.toHaveBeenCalled()
})

test('removing, adding and moving list entries sends the new order', async () => {
    const { onChange } = renderPens({ pens: [1, 2, 3] })
    await userEvent.click(screen.getByRole('button', { name: 'Remove position 2' }))
    expect(onChange).toHaveBeenLastCalledWith('pens', [1, 3])
    await userEvent.click(screen.getByRole('button', { name: 'Move position 1 right' }))
    expect(onChange).toHaveBeenLastCalledWith('pens', [2, 1, 3])
    await userEvent.click(screen.getByRole('button', { name: 'Move position 3 left' }))
    expect(onChange).toHaveBeenLastCalledWith('pens', [1, 3, 2])
    await userEvent.click(screen.getByRole('button', { name: 'Add pen 5' }))
    expect(onChange).toHaveBeenLastCalledWith('pens', [1, 2, 3, 5])
})

test('a list of 8 pens offers no more to add', () => {
    renderPens({ pens: [1, 2, 3, 4, 5, 6, 7, 8] })
    expect(screen.queryByRole('button', { name: 'Add pen 1' })).toBeNull()
})

test('penMap: one picker per option, defaulting to the option pen, writing the whole map', async () => {
    const { onChange } = renderPens({ layerPens: { b: 4 } })
    const outline = screen.getByRole('group', { name: 'Outline' })
    const fill = screen.getByRole('group', { name: 'Fill' })
    expect(within(outline).getByRole('button', { name: 'Pen 2' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(fill).getByRole('button', { name: 'Pen 4' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(outline).getByRole('button', { name: 'Pen 6' }))
    expect(onChange).toHaveBeenLastCalledWith('layerPens', { a: 6, b: 4 })
})

/** Two plain sliders and a pair of sliders drawn as one pad. */
const pinTool = defineTool({
    id: 'pins',
    name: 'Pins',
    params: {
        a: { kind: 'number', label: 'Alpha', min: 0, max: 10, step: 1, default: 1 },
        b: { kind: 'number', label: 'Beta', min: 0, max: 10, step: 1, default: 2 },
        x: {
            kind: 'number',
            label: 'Pad X',
            min: 0,
            max: 10,
            step: 1,
            default: 3,
            pair: { y: 'y', label: 'Pad', control: 'sphere' },
        },
        y: { kind: 'number', label: 'Pad Y', min: 0, max: 10, step: 1, default: 4 },
        c1: { kind: 'color', label: 'Fill Start', section: 'Fill', default: '#000000' },
        c2: { kind: 'color', label: 'Fill End', section: 'Fill', default: '#ffffff' },
        t1: { kind: 'toggle', label: 'Outline', section: 'Fill', default: false },
        t2: { kind: 'toggle', label: 'Hatch', section: 'Fill', default: true },
    },
    lineArt: () => [],
}) as unknown as AnyTool

test('with a schema the panel shows only its params', () => {
    const schema = { a: pinTool.params.a, b: pinTool.params.b }
    render(
        <ParamPanel
            tool={pinTool}
            schema={schema}
            values={defaultParams(pinTool.params)}
            mode="lineArt"
            data={undefined}
            onChange={vi.fn()}
        />
    )
    expect(screen.getByLabelText('Alpha')).toBeInTheDocument()
    expect(screen.getByLabelText('Beta')).toBeInTheDocument()
    expect(screen.queryByLabelText('Pad X')).toBeNull()
})

test('a pin button toggles the keys of its item and names it; a pair, a palette and switches toggle all', async () => {
    const toggle = vi.fn()
    render(
        <ParamPanel
            tool={pinTool}
            values={defaultParams(pinTool.params)}
            mode="lineArt"
            data={undefined}
            onChange={vi.fn()}
            pins={{ pinned: (k) => k === 'a' || k === 'x', toggle }}
        />
    )
    expect(screen.getByRole('button', { name: 'Pin Alpha' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Pin Beta' })).toHaveAttribute('aria-pressed', 'false')
    // The pair is pinned only when both its keys are.
    expect(screen.getByRole('button', { name: 'Pin Pad' })).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(screen.getByRole('button', { name: 'Pin Beta' }))
    expect(toggle).toHaveBeenLastCalledWith(['b'], true)
    await userEvent.click(screen.getByRole('button', { name: 'Pin Alpha' }))
    expect(toggle).toHaveBeenLastCalledWith(['a'], false)
    await userEvent.click(screen.getByRole('button', { name: 'Pin Pad' }))
    expect(toggle).toHaveBeenLastCalledWith(['x', 'y'], true)
    await userEvent.click(screen.getByRole('button', { name: 'Pin Fill colors' }))
    expect(toggle).toHaveBeenLastCalledWith(['c1', 'c2'], true)
    await userEvent.click(screen.getByRole('button', { name: 'Pin Fill switches' }))
    expect(toggle).toHaveBeenLastCalledWith(['t1', 't2'], true)
})

test('without pins there is no pin button', () => {
    renderPanel(pinTool, defaultParams(pinTool.params), 'lineArt')
    expect(screen.queryByRole('button', { name: /^Pin / })).toBeNull()
})

test('resetLabel names the reset button', () => {
    render(
        <ParamPanel
            tool={pinTool}
            values={defaultParams(pinTool.params)}
            mode="lineArt"
            data={undefined}
            onChange={vi.fn()}
            resetLabel="Reset to template"
        />
    )
    expect(screen.getByRole('button', { name: 'Reset to template' })).toBeInTheDocument()
})

test('a wired param shows its value and source and no control', () => {
    const wire = { from: 'n1', to: 'core-points', input: 'columns' }
    const tool = toolOf(connect(addNode(getTemplate('grid')!.graph, 'number', { x: 0, y: 0 }), wire))
    const columns = tool.flatKey('core-points', 'columns')
    const { label } = tool.params[columns]
    render(
        <ParamPanel
            tool={tool}
            schema={{ [columns]: tool.params[columns] }}
            values={{ ...defaultParams(tool.params), [tool.flatKey('n1', 'value')]: 41.6 }}
            mode="lineArt"
            data={undefined}
            onChange={vi.fn()}
            sockets={{ source: (key) => (key === columns ? 'Speed' : undefined), shown: () => true, toggle: vi.fn() }}
        />
    )
    const row = screen.getByText(label).closest('[data-key]')!
    expect(row).toHaveTextContent('42')
    expect(row).toHaveTextContent('from Speed')
    expect(within(row as HTMLElement).queryByRole('slider')).toBeNull()
    expect(within(row as HTMLElement).queryByRole('button')).toBeNull()
})

test('a pair with a wired half gives a row and a control, each with its own help', async () => {
    const values = defaultParams(pinTool.params)
    const sockets = {
        source: (key: string) => (key === 'y' ? 'Speed' : undefined),
        shown: () => false,
        toggle: vi.fn(),
    }
    const tool = {
        ...pinTool,
        params: {
            ...pinTool.params,
            x: { ...pinTool.params.x, hint: 'Turns it.' },
            y: { ...pinTool.params.y, hint: 'Tilts it.' },
        },
    } as AnyTool
    render(
        <ParamPanel tool={tool} values={values} mode="lineArt" data={undefined} onChange={vi.fn()} sockets={sockets} />
    )
    await userEvent.hover(screen.getByRole('slider', { name: 'Pad X' }))
    expect(screen.getByText('Turns it.')).toBeInTheDocument()
    expect(screen.queryByText(/Tilts it/)).toBeNull()
    await userEvent.hover(screen.getByText('from Speed'))
    expect(screen.getByText('Tilts it.')).toBeInTheDocument()
})

test('a connect button shows and hides the socket of a number; a wire keeps it shown', async () => {
    const toggle = vi.fn()
    render(
        <ParamPanel
            tool={pinTool}
            values={defaultParams(pinTool.params)}
            mode="lineArt"
            data={undefined}
            onChange={vi.fn()}
            pins={{ pinned: () => false, toggle: vi.fn() }}
            sockets={{ source: (key) => (key === 'b' ? 'Speed' : undefined), shown: (key) => key === 'a', toggle }}
        />
    )
    const button = (name: string) => screen.getByRole('button', { name: `Connect ${name}` })
    expect(button('Alpha')).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(button('Alpha'))
    expect(toggle).toHaveBeenLastCalledWith('a', false)
    // both halves of a pair have a socket
    await userEvent.click(button('Pad Y'))
    expect(toggle).toHaveBeenLastCalledWith('y', true)
    expect(button('Beta')).toHaveAttribute('aria-pressed', 'true')
    expect(button('Beta')).toBeDisabled()
    // colours and switches take no number
    expect(screen.getAllByRole('button', { name: /^Connect / })).toHaveLength(4)
})

test('typing a value outside the slider ends keeps the value', async () => {
    const tool = toolOf(addNode(getTemplate('grid')!.graph, 'number', { x: 0, y: 0 }))
    const value = tool.flatKey('n1', 'value')
    const onChange = vi.fn()
    const panel = (values: Values) => (
        <ParamPanel
            tool={tool}
            schema={{ [value]: tool.params[value] }}
            values={{ ...defaultParams(tool.params), ...values }}
            mode="lineArt"
            data={undefined}
            onChange={onChange}
        />
    )
    const { rerender } = render(panel({}))
    const slider = screen.getByRole('slider', { name: 'Value' })
    expect([slider.getAttribute('min'), slider.getAttribute('max')]).toEqual(['0', '1'])
    await userEvent.click(screen.getByRole('button', { name: 'Type Value' }))
    await userEvent.keyboard('250{Enter}')
    expect(onChange.mock.calls).toEqual([[value, 250]])

    rerender(panel({ [value]: 250 }))
    expect(screen.getByRole('button', { name: 'Type Value' })).toHaveTextContent('250.000')
    expect(slider).toHaveValue('1')
    rerender(panel({ [value]: 250, [tool.flatKey('n1', 'max')]: 500 }))
    expect(slider).toHaveValue('250')
    expect(onChange).toHaveBeenCalledTimes(1)
})

test('a wired slider end counts with the number of its wire', () => {
    const two = addNode(addNode(getTemplate('grid')!.graph, 'number', { x: 0, y: 0 }), 'number', { x: 0, y: 0 })
    const tool = toolOf(connect(two, { from: 'n2', to: 'n1', input: 'max' }))
    const value = tool.flatKey('n1', 'value')
    renderPanel(
        { ...tool, params: { [value]: tool.params[value] } },
        { ...defaultParams(tool.params), [tool.flatKey('n2', 'value')]: 40 },
        'lineArt'
    )
    expect(screen.getByRole('slider', { name: 'Value' })).toHaveAttribute('max', '40')
})

test('the reset of a section leaves a wired param alone, and it does not count as changed', async () => {
    const onChange = vi.fn()
    const panel = (values: Values) => (
        <ParamPanel
            tool={pinTool}
            values={{ ...defaultParams(pinTool.params), ...values }}
            mode="lineArt"
            data={undefined}
            onChange={onChange}
            sockets={{ source: (key) => (key === 'b' ? 'Speed' : undefined), shown: () => false, toggle: vi.fn() }}
        />
    )
    const { rerender } = render(panel({ b: 9 }))
    expect(screen.queryByRole('button', { name: 'Reset Parameters' })).toBeNull()
    rerender(panel({ a: 5, b: 9 }))
    await userEvent.click(screen.getByRole('button', { name: 'Reset Parameters' }))
    expect(onChange.mock.calls).toEqual([['a', 1]])
})

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getTemplate, gridTool, groupItems, valuesOf, withValue, type ParamValue } from '@xpen/tools'
import type { Size } from '@xpen/vector/types'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ServerInfo } from '../../lib/server'
import { resetServerStore, useServer } from '../../state/server'
import { useSettings } from '../../state/settings'
import { resetStudioStore, useStudio } from '../../state/studio'
import { resetTemplatesStore } from '../../state/templates'
import { FakeClient, fakePlotter, fakeProfile, fakeStatus } from '../../test/fake-client'
import type { NodeEditorProps } from './nodes/NodeEditor'
import { createPrepareRunner, type AnyTool } from './prepare-runner'
import { StudioScreen } from './StudioScreen'

// The library of the real editor needs a layout. This one shows nothing and gives the test what the screen passes in.
let editor: NodeEditorProps | null = null
vi.mock('./nodes/NodeEditor', () => ({
    default: (props: NodeEditorProps) => {
        editor = props
        return null
    },
}))

const info: ServerInfo = { url: 'http://fake', embedded: false, simulate: false }
const initialSettings = useSettings.getInitialState()

/** Small grid params keep the inline prepare fast; set before render, so not undoable. */
function lightGrid() {
    const s = useStudio.getState()
    const grid = withValue(withValue(withValue(s.graphs.grid, 'xShapes', 4), 'yShapes', 4), 'octaves', 1)
    useStudio.setState({ graphs: { ...s.graphs, grid } })
    useStudio.temporal.getState().clear()
}

beforeEach(async () => {
    editor = null
    resetServerStore()
    resetStudioStore()
    resetTemplatesStore()
    useSettings.setState(initialSettings, true)
    lightGrid()
    await act(() => useServer.getState().connect(info, new FakeClient()))
})
afterEach(() => {
    resetServerStore()
    resetStudioStore()
    vi.restoreAllMocks()
})

test('the Tool select lists Grid and Import', async () => {
    render(<StudioScreen />)
    const toolSelect = screen.getByRole('combobox', { name: 'Template' })
    expect(toolSelect).toHaveTextContent('Grid')
    await userEvent.click(toolSelect)
    expect(await screen.findByRole('option', { name: 'Grid' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Import' })).toBeInTheDocument()
})

test('Save SVG is disabled while line art has nothing to export', async () => {
    render(<StudioScreen />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Template' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Import' }))
    expect(screen.getByRole('button', { name: 'Save SVG…' })).toBeDisabled()
})

test('switching to Import hides Mode', async () => {
    render(<StudioScreen />)
    expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('combobox', { name: 'Template' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Import' }))
    expect(screen.queryByRole('radiogroup', { name: 'Mode' })).toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'Frame' })).toBeInTheDocument()
    expect(
        within(screen.getByRole('complementary', { name: 'Controls' })).getByText('Open an SVG or HPGL file to start.')
    ).toBeInTheDocument()
})

test('an import error shows as an error note, a hint as plain text', async () => {
    useStudio.getState().setTemplate('import')
    useStudio.getState().setParam('import', 'file', { name: 'logo.png', text: 'x' })
    render(<StudioScreen />)
    const controls = within(screen.getByRole('complementary', { name: 'Controls' }))
    expect(await controls.findByRole('alert')).toHaveTextContent('Unsupported file type: .png (use SVG or HPGL).')

    act(() => useStudio.getState().setParam('import', 'file', null))
    await waitFor(() => expect(controls.queryByRole('alert')).toBeNull())
    expect(controls.getByText('Open an SVG or HPGL file to start.').tagName).toBe('P')
})

test('a new import file matches its stroke layers to pens once, and a removed file clears them', async () => {
    const svg = (stroke: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><line x1="0" y1="0" x2="5" y2="5" stroke="${stroke}"/></svg>`
    useStudio.getState().setTemplate('import')
    useStudio.getState().setParam('import', 'layerPens', { 'layer-9': 4 })
    render(<StudioScreen />)
    const layerPens = () => valuesOf(useStudio.getState().graphs.import).layerPens
    expect(layerPens()).toEqual({ 'layer-9': 4 })

    act(() => useStudio.getState().setParam('import', 'file', { name: 'a.svg', text: svg('#ff0000') }))
    await waitFor(() => expect(layerPens()).toEqual({ 'layer-1': expect.any(Number) }))

    // A user choice stays while the file stays.
    act(() => useStudio.getState().setParam('import', 'layerPens', { 'layer-1': 6 }))
    await act(async () => {})
    expect(layerPens()).toEqual({ 'layer-1': 6 })

    act(() => useStudio.getState().setParam('import', 'file', null))
    await waitFor(() => expect(layerPens()).toEqual({}))
})

test('a hidden layer stays hidden until a new import file is opened', async () => {
    const svg = (stroke: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="5" height="5" stroke="${stroke}"/></svg>`
    useStudio.getState().setTemplate('import')
    render(<StudioScreen />)
    const values = () => valuesOf(useStudio.getState().graphs.import)

    act(() => useStudio.getState().setParam('import', 'file', { name: 'a.svg', text: svg('#ff0000') }))
    await waitFor(() => expect(values().layerPens).toEqual({ 'layer-1': expect.any(Number) }))
    act(() => useStudio.getState().setParam('import', 'hiddenLayers', ['layer-1']))

    // The same file is prepared again (the fill layer appears): the layer stays hidden.
    act(() => useStudio.getState().setParam('import', 'fillStyle', 'hatch'))
    await screen.findByRole('checkbox', { name: 'Fill black (1)' })
    await act(async () => {})
    expect(values().hiddenLayers).toEqual(['layer-1'])

    act(() => useStudio.getState().setParam('import', 'file', { name: 'b.svg', text: svg('#0000ff') }))
    await waitFor(() => expect(values().hiddenLayers).toEqual([]))
})

test('a new import file that changes no layer pen and hides no layer keeps both values', async () => {
    // A named stroke color matches no pen: the layer pens stay empty.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><line x1="0" y1="0" x2="5" y2="5" stroke="teal"/></svg>`
    useStudio.getState().setTemplate('import')
    render(<StudioScreen />)
    const values = () => valuesOf(useStudio.getState().graphs.import)
    const before = values()

    act(() => useStudio.getState().setParam('import', 'file', { name: 'a.svg', text: svg }))
    await screen.findByRole('checkbox', { name: /\(1\)$/ })
    await act(async () => {})
    // The same objects: a new object or array would make line art run a second time.
    expect(values().layerPens).toBe(before.layerPens)
    expect(values().hiddenLayers).toBe(before.hiddenLayers)
})

test('switching to Import keeps the layer pens of a file already chosen', async () => {
    const text =
        '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><line x1="0" y1="0" x2="5" y2="5" stroke="#ff0000"/></svg>'
    render(<StudioScreen />)
    act(() => {
        useStudio.getState().setParam('import', 'file', { name: 'a.svg', text })
        useStudio.getState().setParam('import', 'layerPens', { 'layer-1': 7 })
    })
    act(() => useStudio.getState().setTemplate('import'))
    await act(async () => {})
    await new Promise((r) => setTimeout(r, 50))
    expect(valuesOf(useStudio.getState().graphs.import).layerPens).toEqual({ 'layer-1': 7 })
})

test('shows the sheet caption and the not-calibrated note', () => {
    render(<StudioScreen />)
    expect(screen.getByText('Sheet · A4 210 × 297 mm · frame 180 × 267 mm')).toBeInTheDocument()
    expect(screen.getByText('Not calibrated — the frame is the sheet minus the margin.')).toBeInTheDocument()
    expect(screen.getByLabelText('Artwork').tagName).toBe('CANVAS')
})

test('changing a slider then clicking Undo restores the value, Redo reapplies it', async () => {
    render(<StudioScreen />)
    const undo = screen.getByRole('button', { name: 'Undo' })
    const redo = screen.getByRole('button', { name: 'Redo' })
    expect(undo).toBeDisabled()
    expect(redo).toBeDisabled()
    const slider = screen.getByLabelText<HTMLInputElement>('Noise Freq')
    const before = slider.value
    fireEvent.change(slider, { target: { value: '1.5' } })
    expect(slider.value).toBe('1.5')
    expect(undo).toBeEnabled()
    await userEvent.click(undo)
    expect(screen.getByLabelText<HTMLInputElement>('Noise Freq').value).toBe(before)
    expect(redo).toBeEnabled()
    await userEvent.click(redo)
    expect(screen.getByLabelText<HTMLInputElement>('Noise Freq').value).toBe('1.5')
})

test('Mod+Z undoes and Mod+Shift+Z redoes', async () => {
    render(<StudioScreen />)
    const slider = screen.getByLabelText<HTMLInputElement>('Noise Freq')
    const before = slider.value
    fireEvent.change(slider, { target: { value: '1.5' } })
    await userEvent.keyboard('{Control>}z{/Control}')
    expect(screen.getByLabelText<HTMLInputElement>('Noise Freq').value).toBe(before)
    await userEvent.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
    expect(screen.getByLabelText<HTMLInputElement>('Noise Freq').value).toBe('1.5')
})

test('Mod+Z is ignored while typing in a text input', async () => {
    render(
        <>
            <input aria-label="Name" />
            <StudioScreen />
        </>
    )
    const slider = screen.getByLabelText<HTMLInputElement>('Noise Freq')
    fireEvent.change(slider, { target: { value: '1.5' } })
    await userEvent.click(screen.getByLabelText('Name'))
    await userEvent.keyboard('{Control>}z{/Control}')
    expect(screen.getByLabelText<HTMLInputElement>('Noise Freq').value).toBe('1.5')
})

test('color mode keeps drawing the shown data with the params it was prepared with', async () => {
    // A 2D context that accepts anything, and a box with a size, so the canvas draws.
    const ctx = new Proxy({}, { get: () => () => {}, set: () => true })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        () => ctx as unknown as CanvasRenderingContext2D
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 460, height: 634 } as DOMRect)
    const color = vi.spyOn(gridTool, 'color').mockImplementation(() => {})
    // Prepares finish only when the test says so.
    const inline = createPrepareRunner(null)
    const pending: (() => void)[] = []
    const runner = {
        run: (tool: AnyTool, params: Record<string, ParamValue>, size: Size) =>
            new Promise<void>((resolve) => pending.push(resolve)).then(() => inline.run(tool, params, size)),
    }
    useStudio.getState().setMode('color')
    render(<StudioScreen runner={runner} />)
    await act(async () => pending[0]())
    expect(color.mock.lastCall?.[1]).toMatchObject({ xShapes: 4 })

    act(() => useStudio.getState().setParam('grid', 'xShapes', 5))
    expect(pending).toHaveLength(2)
    expect(screen.getByText('Computing…')).toBeInTheDocument()
    expect(color.mock.lastCall?.[1]).toMatchObject({ xShapes: 4 })

    await act(async () => pending[1]())
    expect(color.mock.lastCall?.[1]).toMatchObject({ xShapes: 5 })
})

const controls = () => within(screen.getByRole('complementary', { name: 'Controls' }))

test('the panel shows the pinned params only', () => {
    useStudio.getState().setTemplate('swirly')
    render(<StudioScreen />)
    expect(controls().getByLabelText('Stride')).toBeInTheDocument()
    expect(controls().queryByRole('button', { name: 'Pin Stride' })).toBeNull()

    act(() => useStudio.getState().setExposed('swirly', ['core.stride'], false))
    expect(controls().queryByLabelText('Stride')).toBeNull()
})

test('a selected node shows all its params with pins; Show pinned goes back', async () => {
    useStudio.getState().setTemplate('swirly')
    useStudio.getState().setExposed('swirly', ['core.stride'], false)
    render(<StudioScreen initialSelectedNode="core" />)
    expect(controls().getByText('Swirly Rings')).toBeInTheDocument()
    const pin = controls().getByRole('button', { name: 'Pin Stride' })
    expect(pin).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(pin)
    expect(controls().getByRole('button', { name: 'Pin Stride' })).toHaveAttribute('aria-pressed', 'true')
    expect(useStudio.getState().graphs.swirly.exposed).toContain('core.stride')

    await userEvent.click(controls().getByRole('button', { name: 'Show pinned' }))
    expect(controls().getByLabelText('Stride')).toBeInTheDocument()
    expect(controls().queryByRole('button', { name: 'Pin Stride' })).toBeNull()
    expect(controls().queryByRole('button', { name: 'Show pinned' })).toBeNull()
})

test('with no room for a pin the pin buttons are disabled and say why; a pin can still be taken away', async () => {
    useStudio.getState().setTemplate('swirly')
    useStudio.getState().setExposed('swirly', ['core.stride'], false)
    const { graphs } = useStudio.getState()
    const pins = ['core.stride', ...Array.from({ length: 1999 }, (_, i) => `x.p${i}`)]
    useStudio.setState({ graphs: { ...graphs, swirly: { ...graphs.swirly, exposed: pins } } })
    render(<StudioScreen initialSelectedNode="core" />)
    const buttons = () => controls().getAllByRole('button', { name: /^Pin / })
    const stride = () => controls().getByRole('button', { name: 'Pin Stride' })
    for (const b of buttons().filter((x) => x !== stride())) {
        expect(b).toBeDisabled()
        expect(b).toHaveAccessibleDescription('Too many pinned parameters. Unpin some first.')
    }
    await userEvent.click(stride())
    expect(stride()).toHaveAttribute('aria-pressed', 'false')
    expect(stride()).toBeEnabled()
    expect(useStudio.getState().graphs.swirly.exposed).toHaveLength(1999)
})

test('a selected node that is removed gives back the pinned params', () => {
    useStudio.getState().setTemplate('swirly')
    render(<StudioScreen initialSelectedNode="place" />)
    expect(controls().getByRole('button', { name: 'Show pinned' })).toBeInTheDocument()

    act(() => useStudio.getState().removeElements('swirly', ['place'], []))
    expect(controls().queryByRole('button', { name: 'Show pinned' })).toBeNull()
    expect(controls().getByLabelText('Stride')).toBeInTheDocument()
})

test('a template change gives back the pinned params', () => {
    useStudio.getState().setTemplate('swirly')
    render(<StudioScreen initialSelectedNode="core" />)
    expect(controls().getByRole('button', { name: 'Show pinned' })).toBeInTheDocument()

    act(() => useStudio.getState().setTemplate('grid'))
    expect(controls().queryByRole('button', { name: 'Show pinned' })).toBeNull()
})

test('closing the node editor gives back the pinned params', () => {
    useStudio.getState().setTemplate('swirly')
    useStudio.getState().setEditorOpen(true)
    render(<StudioScreen initialSelectedNode="core" />)
    expect(controls().getByRole('button', { name: 'Show pinned' })).toBeInTheDocument()

    act(() => useStudio.getState().setEditorOpen(false))
    expect(controls().queryByRole('button', { name: 'Show pinned' })).toBeNull()
})

/** The screen with the node editor open, and what it passes to the editor. */
async function withEditor() {
    useStudio.getState().setEditorOpen(true)
    render(<StudioScreen />)
    await waitFor(() => expect(editor).not.toBeNull())
    return {
        view: () => ({ open: editor!.open, selected: editor!.selected }),
        open: (id: string | null) => act(() => editor!.onOpen(id)),
        select: (id: string | null) => act(() => editor!.onSelect(id)),
    }
}
/** One undo step: the items in a new group. */
function group(templateId: string, ids: string[]) {
    const s = useStudio.getState()
    useStudio.setState({ graphs: { ...s.graphs, [templateId]: groupItems(s.graphs[templateId], ids) } })
}

test('Review Focus 5: undo of the open group goes to its parent level and clears the selection', async () => {
    const e = await withEditor()
    act(() => group('grid', ['core-noise', 'core-octaves']))
    act(() => group('grid', ['core-freq']))
    // g1 (noise, octaves) and g2 (freq) are in core-group; a third one is in g1
    act(() => group('grid', ['core-noise']))
    e.open('g3')
    e.select('core-noise')
    expect(e.view()).toEqual({ open: 'g3', selected: 'core-noise' })

    act(() => useStudio.temporal.getState().undo())
    expect(e.view()).toEqual({ open: 'g1', selected: null })
    // the nearest one that is left: g1 and g2 go in one step
    act(() => useStudio.temporal.getState().undo(2))
    expect(e.view()).toEqual({ open: 'core-group', selected: null })
    // a redo does not open it again
    act(() => useStudio.temporal.getState().redo(3))
    expect(e.view()).toEqual({ open: 'core-group', selected: null })
})

test('a selection counts only on the open level', async () => {
    const e = await withEditor()
    e.select('core-group')
    expect(e.view().selected).toBe('core-group')
    e.open('core-group')
    expect(e.view()).toEqual({ open: 'core-group', selected: null })
    e.select('core-hidden')
    expect(e.view().selected).toBeNull()
    e.select('core-noise')
    expect(e.view().selected).toBe('core-noise')
    e.open(null)
    expect(e.view()).toEqual({ open: null, selected: null })
})

test('an open group shows its pinned params, a selected node in it all its params', async () => {
    const e = await withEditor()
    act(() => useStudio.getState().setExposed('grid', ['core-noise.time'], false))
    expect(controls().getByLabelText('Border')).toBeInTheDocument()

    e.open('core-group')
    expect(controls().getByText('Warped Grid')).toBeInTheDocument()
    expect(controls().getByLabelText('Noise Freq')).toBeInTheDocument()
    expect(controls().queryByLabelText('Time')).toBeNull()
    expect(controls().queryByLabelText('Border')).toBeNull()
    expect(controls().queryByRole('button', { name: /^Pin / })).toBeNull()
    expect(controls().queryByRole('button', { name: 'Show pinned' })).toBeNull()

    e.select('core-noise')
    expect(controls().getByLabelText('Time')).toBeInTheDocument()
    expect(controls().getByRole('button', { name: 'Pin Time' })).toBeInTheDocument()
    await userEvent.click(controls().getByRole('button', { name: 'Show pinned' }))
    expect(e.view()).toEqual({ open: 'core-group', selected: null })
    expect(controls().getByLabelText('Noise Freq')).toBeInTheDocument()
})

test('the panel renames the open or selected group; sockets are offered only in an open group', async () => {
    const e = await withEditor()
    const name = () => controls().queryByRole('textbox', { name: 'Group name' })
    const list = () => controls().queryByRole('group', { name: 'Show on group' })
    e.select('core-hidden')
    expect(name()).toBeNull()
    expect(list()).toBeNull()
    e.select('core-group')
    expect(name()).toHaveValue('Warped Grid')
    expect(list()).toBeNull()

    e.open('core-group')
    await userEvent.type(name()!, ' 7{Enter}')
    expect(useStudio.getState().graphs.grid.groups![0].name).toBe('Warped Grid 7')
    expect(list()).toBeNull()
    e.select('core-noise')
    expect(name()).toBeNull()
    expect(list()).toBeInTheDocument()
})

test('selecting another item keeps the name that is being typed, for the first group', async () => {
    const e = await withEditor()
    act(() => group('grid', ['core-pens']))
    e.select('core-group')
    await userEvent.type(controls().getByRole('textbox', { name: 'Group name' }), ' 7')
    // a click on another item: the field loses the focus, then the selection changes
    act(() => (document.activeElement as HTMLElement).blur())
    e.select('g1')
    expect(useStudio.getState().graphs.grid.groups!.map((g) => g.name)).toEqual(['Warped Grid 7', 'Group'])
    expect(controls().getByRole('textbox', { name: 'Group name' })).toHaveValue('Group')
})

test('a param change gives the editor no new callback: it would render every node again', async () => {
    await withEditor()
    const { graph, onOpen, onSelect } = editor!
    act(() => useStudio.getState().setParam('grid', 'xShapes', 5))
    expect(editor!.graph).not.toBe(graph)
    expect(editor!.onOpen).toBe(onOpen)
    expect(editor!.onSelect).toBe(onSelect)
})

test('a template change and a closed editor go back to the top level', async () => {
    const e = await withEditor()
    e.open('core-group')
    act(() => useStudio.getState().setTemplate('swirly'))
    expect(e.view().open).toBeNull()
    act(() => useStudio.getState().setTemplate('grid'))
    expect(e.view().open).toBeNull()

    e.open('core-group')
    act(() => useStudio.getState().setEditorOpen(false))
    expect(controls().getByLabelText('Border')).toBeInTheDocument()
    act(() => useStudio.getState().setEditorOpen(true))
    expect(e.view().open).toBeNull()
})

test('a selected node has connect buttons; a wired param shows its source in the pinned params too', async () => {
    useStudio.getState().setTemplate('swirly')
    useStudio.getState().addNode('swirly', 'number', { x: 0, y: 0 })
    const { unmount } = render(<StudioScreen initialSelectedNode="place" />)
    const button = controls().getByRole('button', { name: 'Connect Overall Scale' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    act(() => useStudio.getState().connect('swirly', { from: 'n1', to: 'place', input: 'placeScale' }))
    expect(button).toBeDisabled()
    unmount()

    render(<StudioScreen />)
    expect(controls().getByText('from Number')).toBeInTheDocument()
    expect(controls().queryByRole('slider', { name: 'Overall Scale' })).toBeNull()
    expect(controls().queryByRole('button', { name: /^Connect / })).toBeNull()
})

test('a selected node without params says so', () => {
    useStudio.getState().setTemplate('swirly')
    useStudio.getState().addNode('swirly', 'merge', { x: 0, y: 0 })
    render(<StudioScreen initialSelectedNode="n1" />)
    expect(controls().getByText('Merge')).toBeInTheDocument()
    expect(controls().getByText('This node has no parameters.')).toBeInTheDocument()
})

test('the reset button says Reset to template once the structure differs from the template', () => {
    useStudio.getState().setTemplate('swirly')
    render(<StudioScreen />)
    expect(controls().getByRole('button', { name: 'Reset parameters' })).toBeInTheDocument()

    act(() => useStudio.getState().addNode('swirly', 'merge', { x: 0, y: 0 }))
    expect(controls().getByRole('button', { name: 'Reset to template' })).toBeInTheDocument()
})

test('the reset button does not say Reset to template when only the node order differs', () => {
    const s = useStudio.getState()
    const waves = s.graphs.waves
    useStudio.setState({ graphs: { ...s.graphs, waves: { ...waves, nodes: [...waves.nodes].reverse() } } })
    s.setTemplate('waves')
    render(<StudioScreen />)
    expect(controls().getByRole('button', { name: 'Reset parameters' })).toBeInTheDocument()
})

test('a user template that the templates store does not have yet renders', () => {
    const id = 'user:00000000-0000-4000-8000-000000000001'
    useStudio.getState().selectTemplate({ id, name: 'Mine', graph: getTemplate('swirly')!.graph })
    expect(() => render(<StudioScreen />)).not.toThrow()
    expect(controls().getByRole('button', { name: 'Reset parameters' })).toBeInTheDocument()
})

test('Try again on a load error prepares again and shows the new result', async () => {
    let loads = 0
    const prepare = gridTool.prepare!
    vi.spyOn(gridTool, 'prepare').mockImplementation((p, ctx) => {
        loads++
        return prepare(p, ctx)
    })
    vi.spyOn(gridTool, 'messages').mockImplementation(() =>
        loads < 2 ? [{ text: 'Network error: offline', tone: 'error', retry: true }] : ['Map loaded.']
    )
    // No drafts: the full prepare that follows a draft would load again without the click.
    render(<StudioScreen runner={{ run: createPrepareRunner(null).run }} />)

    await userEvent.click(await controls().findByRole('button', { name: 'Try again' }))
    expect(await controls().findByText('Map loaded.')).toBeInTheDocument()
    expect(controls().queryByText('Network error: offline')).toBeNull()
})

test('Try again also loads an offset copy that failed', async () => {
    vi.spyOn(gridTool, 'messages').mockReturnValue([{ text: 'Network error: offline', tone: 'error', retry: true }])
    const inline = createPrepareRunner(null)
    let failures = 1
    const failsOnce = {
        run: async (tool: AnyTool, params: Record<string, ParamValue>, size: Size) => {
            if (failures-- > 0) throw new Error('offline')
            return inline.run(tool, params, size)
        },
    }
    useStudio.getState().newOffsetCopy('grid', 0)
    render(<StudioScreen runner={{ run: inline.run }} copyRunners={[failsOnce, inline, inline]} />)
    expect(await controls().findByText('Offset copy: offline')).toBeInTheDocument()

    await userEvent.click(await controls().findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(controls().queryByText('Offset copy: offline')).toBeNull())
})

/** An offset copy's runner whose first data the grid tool reports as a network error; later runs work. */
function offlineOnce() {
    const inline = createPrepareRunner(null)
    const offline = new WeakSet<object>()
    let failures = 1
    vi.spyOn(gridTool, 'messages').mockImplementation((_p, data) =>
        offline.has(data as object) ? [{ text: 'Network error: offline', tone: 'error', retry: true }] : []
    )
    return {
        run: async (tool: AnyTool, params: Record<string, ParamValue>, size: Size) => {
            const result = await inline.run(tool, params, size)
            if (failures-- > 0) offline.add(result.data as object)
            return result
        },
    }
}
/** No drafts, and no data shared between the original and the copies. */
const inlineRunner = () => ({ run: createPrepareRunner(null).run })
const unanswered = { run: () => new Promise<never>(() => {}) }

test('shows the error message of a failed offset copy', async () => {
    useStudio.getState().newOffsetCopy('grid', 0)
    render(<StudioScreen runner={inlineRunner()} copyRunners={[offlineOnce(), inlineRunner(), inlineRunner()]} />)
    expect(await controls().findByText('Offset copy: Network error: offline')).toBeInTheDocument()

    await userEvent.click(controls().getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(controls().queryByText('Offset copy: Network error: offline')).toBeNull())
})

test('hides the last error of a copy while it computes', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let runs = 0
    // Every data of the copy reports the error; the second prepare waits for `release`.
    const offline = new WeakSet<object>()
    vi.spyOn(gridTool, 'messages').mockImplementation((_p, data) =>
        offline.has(data as object) ? [{ text: 'Network error: offline', tone: 'error', retry: true }] : []
    )
    const inline = createPrepareRunner(null)
    const copy = {
        run: async (tool: AnyTool, params: Record<string, ParamValue>, size: Size) => {
            if (runs++ > 0) await held
            const result = await inline.run(tool, params, size)
            offline.add(result.data as object)
            return result
        },
    }
    useStudio.getState().newOffsetCopy('grid', 0)
    render(<StudioScreen runner={inlineRunner()} copyRunners={[copy, inlineRunner(), inlineRunner()]} />)
    expect(await controls().findByText('Offset copy: Network error: offline')).toBeInTheDocument()

    await userEvent.click(controls().getByRole('button', { name: 'Try again' }))
    expect(controls().queryByText('Offset copy: Network error: offline')).toBeNull()

    await act(async () => release())
    expect(await controls().findByText('Offset copy: Network error: offline')).toBeInTheDocument()
})

test('disables Try again while a copy computes', async () => {
    useStudio.getState().newOffsetCopy('grid', 0)
    useStudio.getState().newOffsetCopy('grid', 1)
    render(<StudioScreen runner={inlineRunner()} copyRunners={[offlineOnce(), unanswered, inlineRunner()]} />)
    expect(await controls().findByRole('button', { name: 'Try again' })).toBeDisabled()
})

test('blocks the plot while a copy has an error', async () => {
    const client = new FakeClient()
    // The copy is on a second pen: the plotter must be able to change pens.
    const profile = fakeProfile()
    client.profilesData = [{ ...profile, capabilities: { ...profile.capabilities, penSelect: true } }]
    client.plottersData = [
        fakePlotter({
            calibrations: [{ paperMode: 'a4', matrix: [0, -40, 40, 0, -400, 8880], createdAt: '2026-01-01T00:00:00Z' }],
        }),
    ]
    client.statusData = {
        spl450: fakeStatus({ limits: { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }, paperMode: 'a4' }),
    }
    await act(() => useServer.getState().connect(info, client))
    useStudio.getState().newOffsetCopy('grid', 0)
    render(<StudioScreen runner={inlineRunner()} copyRunners={[offlineOnce(), inlineRunner(), inlineRunner()]} />)
    const plot = () => controls().getByRole('button', { name: 'Plot original + offset copy' })
    expect(await controls().findByText('Fix the error above first')).toBeInTheDocument()
    expect(plot()).toBeDisabled()

    await userEvent.click(controls().getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(plot()).toBeEnabled())
})

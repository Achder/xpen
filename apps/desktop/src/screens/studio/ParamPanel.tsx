import {
    Button,
    cn,
    Dial,
    formatValue,
    IconButton,
    PenListEditor,
    PenPicker,
    Segmented,
    Select,
    Slider,
    Steps,
    Swatches,
    TextArea,
    TextField,
    ValueField,
    XYPad,
} from '@xpen/ui'
import {
    defaultParams,
    sliderRange,
    visibleParams,
    type Handle,
    type ImageValue,
    type ImportFile,
    type Mode,
    type NumberSpec,
    type ParamSchema,
    type ParamSpec,
    type ParamValue,
    type Point,
} from '@xpen/tools'
import type { PenStyle } from '@xpen/vector/line-art-svg'
import { ChevronRight, FileUp, ImageUp, Pin, PinOff, Plug, RotateCcw, Unplug } from 'lucide-react'
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePens } from '../../state/pens'
import { decodeImage as realDecodeImage } from './decode-image'
import type { AnyTool } from './prepare-runner'
import { SeedField } from './SeedField'
import { HatchFace, OptionGlyph, ValueVisual } from './visuals'

type Values = Record<string, ParamValue>

/** The homepage's generateRandomBall: a position in the frame and a radius of either sign. */
export function randomHandle(rand: () => number = Math.random): Handle {
    const x = rand()
    const y = rand()
    const sign = Math.sign(rand() - 0.5) || 1
    return { x, y, radius: sign * (0.1 + rand() * 0.2) }
}

export interface ParamPanelProps {
    tool: AnyTool
    /** The params to show (flat keys of `tool`); default all of `tool.params`. */
    schema?: ParamSchema
    values: Values
    mode: Mode
    /** The tool's prepared data (for checklist options). */
    data: unknown
    onChange(key: string, value: ParamValue): void
    /** A drag began (a slider, dial, pad or bar row). */
    onEditStart?(): void
    /** A drag ended. */
    onEditEnd?(): void
    onReset?(): void
    /** The label of the reset button. */
    resetLabel?: string
    /** Gives each item a pin button; `keys` are the flat keys of the item. `refusal`: why they cannot be pinned now. */
    pins?: {
        pinned(key: string): boolean
        toggle(keys: string[], on: boolean): void
        refusal?(keys: string[]): string | undefined
    }
    /**
     * The sockets of the number and seed params. `source`: the name of the node that a wire comes from; such a param
     * shows its value and no control. An item with a pin button gets a button for each socket too: `shown` or hidden.
     */
    sockets?: {
        source(key: string): string | undefined
        shown(key: string): boolean
        toggle(key: string, on: boolean): void
    }
    /** Decodes a chosen image file; defaults to the real decoder. */
    decodeImage?(file: File): Promise<ImageValue>
}

const UNSECTIONED = 'Parameters'

/**
 * One cell of a section's grid: a param, a param with a wire, two number params drawn as one 2D control, a section's
 * colors or a section's switches. `wide`: the cell takes both columns.
 */
type Item = (
    | { type: 'param'; key: string }
    | { type: 'wired'; key: string }
    | { type: 'pair'; key: string; y: string }
    | { type: 'palette'; keys: string[] }
    | { type: 'switches'; keys: string[] }
) & { wide: boolean }

/** The control a number param gets: its own choice, else bars for a small integer range, else a slider. */
export function numberControl(spec: NumberSpec): 'slider' | 'dial' | 'steps' {
    if (spec.control) return spec.control
    const count = Math.round((spec.max - spec.min) / spec.step) + 1
    return Number.isInteger(spec.step) && spec.step >= 1 && count <= 16 ? 'steps' : 'slider'
}

/** A select with drawn options (up to 6), or a few short ones, shows them all as one segmented row. */
function segmented(options: readonly { label: string; glyph?: unknown }[]): boolean {
    if (options.length <= 6 && options.every((o) => o.glyph)) return true
    return (
        options.length <= 5 &&
        options.every((o) => o.label.length <= 12) &&
        options.reduce((n, o) => n + o.label.length, 0) <= 36
    )
}

const ALIGNS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right']

function isAlignGrid(spec: ParamSpec): boolean {
    return spec.kind === 'select' && spec.options.length === 9 && spec.options.every((o, i) => o.value === ALIGNS[i])
}

/** Params whose control fits one of the two columns; the rest (text, lists, rows of choices) take both. */
function isNarrow(spec: ParamSpec): boolean {
    if (spec.kind === 'number' || spec.kind === 'seed') return true
    return spec.kind === 'select' && isAlignGrid(spec)
}

/** Narrow controls of the same shape sit side by side: small fields, then sliders and bars, then dials. */
function shapeRank(spec: ParamSpec): number {
    if (spec.kind !== 'number') return 0
    return numberControl(spec) === 'dial' ? 2 : 1
}

/**
 * Groups a section's visible keys into grid items. A number param with a visible `pair.y` takes it in; the colors
 * become one palette and the switches one row of switches, each at the place of the first. Between wide items, narrow
 * items are ordered by shape (stable), so rows rarely mix shapes and a switch never sits beside a tall control; one item
 * of an odd run takes both columns, so no cell stays empty. A param with a wire is a wide row.
 */
export function sectionItems(
    schema: ParamSchema,
    keys: string[],
    isWired: (key: string) => boolean = () => false
): Item[] {
    const visible = new Set(keys)
    const taken = new Set<string>()
    for (const key of keys) {
        const spec = schema[key]
        if (spec.kind === 'number' && spec.pair && visible.has(spec.pair.y)) taken.add(spec.pair.y)
    }
    const items: Item[] = []
    // The section's palette and switches, by item type.
    const groups = new Map<string, { keys: string[] }>()
    // The narrow items since the last wide item.
    let run: { item: Item; rank: number }[] = []
    const flush = () => {
        const pad = run.some((r) => r.item.type === 'pair')
        run.sort((a, b) => a.rank - b.rank)
        if (!pad && run.length % 2 === 1) {
            // A wide dial leaves half its row empty: with an odd number of dials, the first slider takes the row and
            // the last dial pairs with a slider.
            const dials = run.filter((r) => r.rank === 2).length
            const slider = run.findIndex((r) => r.rank === 1)
            run[dials % 2 === 1 && slider >= 0 ? slider : run.length - 1].item.wide = true
        }
        items.push(...run.map((r) => r.item))
        run = []
    }
    for (const key of keys) {
        if (taken.has(key)) continue
        const spec = schema[key]
        if (isWired(key)) {
            flush()
            items.push({ type: 'wired', key, wide: true })
        } else if (spec.kind === 'color' || spec.kind === 'toggle') {
            const type: 'palette' | 'switches' = spec.kind === 'color' ? 'palette' : 'switches'
            const group = groups.get(type)
            if (group) {
                group.keys.push(key)
                continue
            }
            flush()
            const fresh = { type, keys: [key], wide: true }
            groups.set(type, fresh)
            items.push(fresh)
        } else if (spec.kind === 'number' && spec.pair && visible.has(spec.pair.y)) {
            // A pad comes first: the narrow controls beside it stack in the other column.
            run.push({ item: { type: 'pair', key, y: spec.pair.y, wide: false }, rank: -1 })
        } else if (isNarrow(spec)) {
            run.push({ item: { type: 'param', key, wide: false }, rank: shapeRank(spec) })
        } else {
            flush()
            items.push({ type: 'param', key, wide: true })
        }
    }
    flush()
    return items
}

/**
 * The schema with each pair that has a wired half as two single params: one ball cannot show a half that does not turn,
 * and the help of the other half is about that one only. With no such pair it is the schema itself.
 */
function splitPairs(schema: ParamSchema, isWired: (key: string) => boolean): ParamSchema {
    const split: ParamSchema = {}
    for (const [key, spec] of Object.entries(schema)) {
        if (spec.kind === 'number' && spec.pair && (isWired(key) || isWired(spec.pair.y)))
            split[key] = { ...spec, pair: undefined }
    }
    return Object.keys(split).length === 0 ? schema : { ...schema, ...split }
}

/** A palette label without the section's name: "Start" for "Fill Start" in the Fill section. */
function shortLabel(label: string, section: string): string {
    for (const prefix of [section, section.replace(/ground$/, ''), 'Bg']) {
        if (prefix && label.startsWith(prefix + ' ') && label.length > prefix.length + 1)
            return label.slice(prefix.length + 1)
    }
    return label
}

const same = (a: ParamValue, b: ParamValue) => JSON.stringify(a) === JSON.stringify(b)

/** The tool's visible params, grouped by section in first-seen order, laid out in two columns. */
export function ParamPanel({
    tool,
    schema: shown,
    values,
    mode,
    data,
    onChange,
    onEditStart,
    onEditEnd,
    onReset,
    resetLabel = 'Reset parameters',
    pins,
    sockets,
    decodeImage,
}: ParamPanelProps) {
    const all = (shown ?? tool.params) as ParamSchema
    const defaults = useMemo(() => defaultParams(all), [all])
    const isWired = (key: string) => sockets?.source(key) !== undefined
    const schema = splitPairs(all, isWired)
    /** What the drawing gets: `values` with the numbers of the wires. A wire can also set an end of a slider. */
    const resolved: Values = tool.resolve?.(values) ?? values
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
    const [hovered, setHovered] = useState<string | null>(null)
    const [focused, setFocused] = useState<string | null>(null)

    const sections = new Map<string, string[]>()
    for (const key of visibleParams(schema, values, mode)) {
        const name = schema[key].section ?? UNSECTIONED
        sections.set(name, [...(sections.get(name) ?? []), key])
    }
    const options = (data === undefined ? undefined : tool.dynamicOptions?.(data)) ?? {}
    const keyAt = (target: EventTarget) => (target as Element).closest?.('[data-key]')?.getAttribute('data-key') ?? null

    /** The params of a section that its reset changes: no file or image, and no wired one, whose own value is not shown. */
    const changedKeys = (name: string) =>
        Object.keys(schema).filter((key) => {
            const spec = schema[key]
            if ((spec.section ?? UNSECTIONED) !== name || spec.kind === 'file' || spec.kind === 'image') return false
            return !isWired(key) && !same(values[key], defaults[key])
        })

    function resetSection(name: string) {
        onEditStart?.()
        for (const key of changedKeys(name)) onChange(key, defaults[key])
        onEditEnd?.()
    }

    return (
        <div
            className="flex flex-col rounded-md border border-line bg-surface"
            onPointerOver={(e) => setHovered(keyAt(e.target))}
            onPointerLeave={() => setHovered(null)}
            onFocus={(e) => setFocused(keyAt(e.target))}
            onBlur={() => setFocused(null)}
        >
            {[...sections].map(([name, keys]) => {
                const colors = keys.filter((k) => schema[k].kind === 'color').map((k) => values[k] as string)
                return (
                    <Section
                        key={name}
                        title={name}
                        open={!collapsed.has(name)}
                        changed={changedKeys(name).length > 0}
                        colors={colors}
                        onToggle={() =>
                            setCollapsed((s) => {
                                const next = new Set(s)
                                if (!next.delete(name)) next.add(name)
                                return next
                            })
                        }
                        onReset={() => resetSection(name)}
                    >
                        {sectionItems(schema, keys, isWired).map((item) => {
                            const key = item.type === 'palette' || item.type === 'switches' ? item.keys[0] : item.key
                            const control =
                                item.type === 'wired' ? (
                                    <WiredRow
                                        spec={schema[key]}
                                        value={resolved[key] as number}
                                        source={sockets!.source(key)!}
                                    />
                                ) : (
                                    <ItemControl
                                        item={item}
                                        section={name}
                                        schema={schema}
                                        values={resolved}
                                        defaults={defaults}
                                        options={options}
                                        onChange={onChange}
                                        onEditStart={onEditStart}
                                        onEditEnd={onEditEnd}
                                        decodeImage={decodeImage}
                                    />
                                )
                            return (
                                <div
                                    key={key}
                                    data-key={key}
                                    className={cn(
                                        // A grid of one: the control fills the row, so labels and tracks line up.
                                        'grid min-w-0 grid-cols-1',
                                        item.wide && 'col-span-2',
                                        // A dial is short: it sits in the middle of a row of sliders.
                                        item.type === 'param' &&
                                            schema[item.key].kind === 'number' &&
                                            numberControl(schema[item.key] as NumberSpec) === 'dial' &&
                                            'items-center',
                                        // A pad is tall: the controls beside it stack in the other column.
                                        item.type === 'pair' && 'row-span-3'
                                    )}
                                >
                                    {pins ? (
                                        <div className="flex items-start gap-1">
                                            <div className="grid min-w-0 flex-1 grid-cols-1">{control}</div>
                                            {/* One above the other, so that a control in half the panel keeps its width. */}
                                            <div className={cn('flex shrink-0', item.type !== 'wired' && 'flex-col')}>
                                                <PinButton
                                                    label={itemLabel(item, schema, name)}
                                                    keys={itemKeys(item)}
                                                    pins={pins}
                                                />
                                                {sockets &&
                                                    itemKeys(item)
                                                        .filter((k) => ['number', 'seed'].includes(schema[k].kind))
                                                        .map((k) => (
                                                            <ConnectButton
                                                                key={k}
                                                                label={schema[k].label}
                                                                wired={isWired(k)}
                                                                shown={sockets.shown(k)}
                                                                onToggle={(on) => sockets.toggle(k, on)}
                                                            />
                                                        ))}
                                            </div>
                                        </div>
                                    ) : (
                                        control
                                    )}
                                </div>
                            )
                        })}
                    </Section>
                )
            })}
            <div className="flex justify-end px-4 py-3">
                <Button variant="ghost" size="sm" onClick={onReset}>
                    <RotateCcw aria-hidden="true" className="size-3.5" />
                    {resetLabel}
                </Button>
            </div>
            <HelpLine schema={schema} helpKey={hovered ?? focused} />
        </div>
    )
}

/** The flat keys of one grid item. */
function itemKeys(item: Item): string[] {
    if (item.type === 'palette' || item.type === 'switches') return item.keys
    return item.type === 'pair' ? [item.key, item.y] : [item.key]
}

/** The name of a grid item: its param, its pair, or the colors or switches of its section. */
function itemLabel(item: Item, schema: ParamSchema, section: string): string {
    if (item.type === 'palette') return `${section} colors`
    if (item.type === 'switches') return `${section} switches`
    return item.type === 'pair' ? (schema[item.key] as NumberSpec).pair!.label : schema[item.key].label
}

/** Pins or unpins all params of an item; pinned when all are. Disabled when there is no room: its tooltip says why. */
function PinButton({
    label,
    keys,
    pins,
}: {
    /** The name of the item. */
    label: string
    keys: string[]
    pins: NonNullable<ParamPanelProps['pins']>
}) {
    const pinned = keys.every((k) => pins.pinned(k))
    const Icon = pinned ? Pin : PinOff
    const refusal = pinned ? undefined : pins.refusal?.(keys)
    return (
        <IconButton
            label={`Pin ${label}`}
            title={refusal ?? `Pin ${label}`}
            disabled={refusal !== undefined}
            aria-pressed={pinned}
            icon={<Icon aria-hidden="true" className="size-3" />}
            onClick={() => pins.toggle(keys, !pinned)}
            className={cn('size-6 shrink-0', pinned && 'text-accent')}
        />
    )
}

/** Shows or hides the socket of a param on its node; a wired one stays shown. */
function ConnectButton({
    label,
    wired,
    shown,
    onToggle,
}: {
    label: string
    wired: boolean
    shown: boolean
    onToggle(on: boolean): void
}) {
    const pressed = wired || shown
    const Icon = pressed ? Plug : Unplug
    return (
        <IconButton
            label={`Connect ${label}`}
            aria-pressed={pressed}
            disabled={wired}
            icon={<Icon aria-hidden="true" className="size-3" />}
            onClick={() => onToggle(!pressed)}
            className={cn('size-6 shrink-0', pressed && 'text-accent')}
        />
    )
}

/** A param that a wire sets: the value that the drawing gets and the node that it comes from. */
function WiredRow({ spec, value, source }: { spec: ParamSpec; value: number; source: string }) {
    const { step, unit } = spec.kind === 'number' ? spec : { step: 0.000001, unit: undefined }
    return (
        <div className="flex min-h-6 min-w-0 items-center gap-2 text-xs text-muted">
            <span className="min-w-0 truncate">{spec.label}</span>
            <span className="ml-auto shrink-0 font-mono text-text tabular-nums">
                {formatValue(value, step)}
                {unit && <span className="text-muted">{unit === '°' ? unit : ` ${unit}`}</span>}
            </span>
            <span className="min-w-0 truncate" title={source}>
                from {source}
            </span>
        </div>
    )
}

/** The hint of the control under the pointer (or focused), at the foot of the panel; it stays in view while scrolling. */
function HelpLine({ schema, helpKey }: { schema: ParamSchema; helpKey: string | null }) {
    const spec = helpKey ? schema[helpKey] : undefined
    const partner = spec?.kind === 'number' && spec.pair ? schema[spec.pair.y] : undefined
    const title = spec?.kind === 'number' && spec.pair ? spec.pair.label : spec?.label
    return (
        <p
            aria-live="polite"
            className="sticky bottom-0 z-10 min-h-[3.25rem] border-t border-line bg-surface/95 px-4 py-2.5 text-xs leading-snug text-muted backdrop-blur"
        >
            {spec ? (
                <>
                    <span className="font-semibold text-text">{title}</span> {spec.hint}
                    {partner?.hint && partner.hint !== spec.hint && <> {partner.hint}</>}
                </>
            ) : (
                'Point at a control to see what it does. Double-click a control to reset it; click a value to type it.'
            )}
        </p>
    )
}

function Section({
    title,
    open,
    changed,
    colors,
    onToggle,
    onReset,
    children,
}: {
    title: string
    open: boolean
    changed: boolean
    colors: string[]
    onToggle(): void
    onReset(): void
    children: ReactNode
}) {
    const id = useId()
    return (
        <section aria-labelledby={id} className="group/section border-b border-line">
            <div className="flex items-center gap-1 pr-2">
                <h3 id={id} className="min-w-0 flex-1 text-xs font-semibold text-text">
                    <button
                        type="button"
                        aria-expanded={open}
                        onClick={onToggle}
                        className="flex w-full items-center gap-1.5 py-2.5 pl-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                    >
                        <ChevronRight
                            aria-hidden="true"
                            className={cn(
                                'size-3.5 text-muted transition-transform motion-reduce:transition-none',
                                open && 'rotate-90'
                            )}
                        />
                        {title}
                        {changed && (
                            <span aria-hidden="true" title="Changed" className="size-1.5 rounded-full bg-accent" />
                        )}
                        {colors.length > 0 && (
                            <span aria-hidden="true" className="ml-auto flex">
                                {colors.map((c, i) => (
                                    <span
                                        key={i}
                                        className="-ml-1 size-3 rounded-full border border-surface"
                                        style={{ background: c }}
                                    />
                                ))}
                            </span>
                        )}
                    </button>
                </h3>
                {changed && (
                    <IconButton
                        label={`Reset ${title}`}
                        icon={<RotateCcw aria-hidden="true" className="size-3" />}
                        onClick={onReset}
                        className="size-6 opacity-0 transition-opacity group-hover/section:opacity-100 focus-visible:opacity-100"
                    />
                )}
            </div>
            {open && (
                <div className="grid grid-flow-row-dense grid-cols-2 gap-x-5 gap-y-4 px-4 pt-1 pb-4">{children}</div>
            )}
        </section>
    )
}

interface ItemProps {
    item: Exclude<Item, { type: 'wired' }>
    section: string
    schema: ParamSchema
    values: Values
    defaults: Values
    options: Record<string, { value: string; label: string }[]>
    onChange(key: string, v: ParamValue): void
    onEditStart?(): void
    onEditEnd?(): void
    decodeImage?(file: File): Promise<ImageValue>
}

function ItemControl({
    item,
    section,
    schema,
    values,
    defaults,
    options,
    onChange,
    onEditStart,
    onEditEnd,
    decodeImage,
}: ItemProps) {
    const pens = usePens()
    if (item.type === 'palette') {
        const labels = item.keys.map((k) => schema[k].label)
        return (
            <Swatches
                gradient={labels.some((l) => / Start$/.test(l)) && labels.some((l) => / End$/.test(l))}
                swatches={item.keys.map((k) => ({
                    label: schema[k].label,
                    short: shortLabel(schema[k].label, section),
                    value: values[k] as string,
                    onChange: (v) => onChange(k, v),
                }))}
            />
        )
    }
    if (item.type === 'switches') {
        return (
            <div className="grid grid-cols-2 gap-x-5 gap-y-1">
                {item.keys.map((k) => (
                    <div key={k} data-key={k} className="min-w-0">
                        <Switch
                            label={schema[k].label}
                            checked={values[k] as boolean}
                            onChange={(v) => onChange(k, v)}
                        />
                    </div>
                ))}
            </div>
        )
    }
    if (item.type === 'pair') {
        const x = schema[item.key] as NumberSpec
        const axis = (key: string) => {
            const spec = schema[key] as NumberSpec
            return {
                label: spec.label,
                value: values[key] as number,
                min: spec.min,
                max: spec.max,
                step: spec.step,
                reset: spec.reset ?? (defaults[key] as number),
                unit: spec.unit,
                onChange: (v: number) => onChange(key, v),
            }
        }
        return (
            <XYPad
                label={x.pair!.label}
                x={axis(item.key)}
                y={axis(item.y)}
                onEditStart={onEditStart}
                onEditEnd={onEditEnd}
            />
        )
    }
    const key = item.key
    const spec = schema[key]
    return (
        <Param
            name={key}
            spec={spec}
            value={values[key]}
            range={spec.kind === 'number' ? sliderRange(spec, values) : undefined}
            tint={(schema[key] as NumberSpec).tint?.map((k) => values[k] as string)}
            options={options[key] ?? []}
            pens={pens}
            onChange={(v) => onChange(key, v)}
            onEditStart={onEditStart}
            onEditEnd={onEditEnd}
            decodeImage={decodeImage}
        />
    )
}

interface ParamProps {
    name: string
    spec: ParamSpec
    value: ParamValue
    /** The slider ends of a number. */
    range?: { min: number; max: number }
    /** Colors of the spec's `tint` keys. */
    tint?: string[]
    options: { value: string; label: string; defaultPen?: number }[]
    /** The plotter's pens (index 0 = slot 1). */
    pens: PenStyle[]
    onChange(v: ParamValue): void
    onEditStart?(): void
    onEditEnd?(): void
    decodeImage?(file: File): Promise<ImageValue>
}

/** A text field whose value changes on Enter or on leaving the field, so half-typed text goes nowhere. */
function CommitText({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
    const [draft, setDraft] = useState(value)
    const [seen, setSeen] = useState(value)
    // a change from outside (undo, preset, template) replaces the draft
    if (value !== seen) {
        setSeen(value)
        setDraft(value)
    }
    const commit = () => {
        if (draft !== value) onChange(draft)
    }
    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                commit()
            }}
            onBlur={commit}
        >
            <TextField label={label} value={draft} onChange={setDraft} />
        </form>
    )
}

function Param({
    name,
    spec,
    value,
    range,
    tint,
    options,
    pens,
    onChange,
    onEditStart,
    onEditEnd,
    decodeImage,
}: ParamProps) {
    switch (spec.kind) {
        case 'number': {
            const props = {
                label: spec.label,
                value: value as number,
                min: spec.min,
                max: spec.max,
                step: spec.step,
                reset: spec.reset ?? spec.default,
                unit: spec.unit,
                onChange,
                onEditStart,
                onEditEnd,
            }
            const control = numberControl(spec)
            const visual = spec.visual
            if (control === 'dial') {
                return (
                    <Dial
                        {...props}
                        tint={tint}
                        face={visual === 'hatch' ? (deg) => <HatchFace deg={deg} /> : undefined}
                    />
                )
            }
            const { min, max } = range ?? spec
            const preview =
                visual && visual !== 'hatch' ? (
                    <ValueVisual
                        kind={visual}
                        value={Math.min(max, Math.max(min, value as number))}
                        min={min}
                        max={max}
                    />
                ) : undefined
            if (control === 'steps') return <Steps {...props} preview={preview} />
            return <Slider {...props} range={range} tint={tint?.[0]} preview={preview} />
        }
        case 'color':
            // Colors are drawn as a section palette (sectionItems); this is never reached.
            return null
        case 'select':
            if (isAlignGrid(spec))
                return (
                    <AlignGrid label={spec.label} value={value as string} options={spec.options} onChange={onChange} />
                )
            return segmented(spec.options) ? (
                <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted">{spec.label}</span>
                    <Segmented
                        label={spec.label}
                        value={value as string}
                        options={spec.options.map((o) => ({
                            ...o,
                            icon: o.glyph ? <OptionGlyph glyph={o.glyph} /> : undefined,
                        }))}
                        onChange={onChange}
                        className="flex w-full"
                    />
                </div>
            ) : (
                <Select label={spec.label} value={value as string} options={[...spec.options]} onChange={onChange} />
            )
        case 'text':
            return spec.multiline ? (
                <TextArea label={spec.label} value={value as string} onChange={onChange} />
            ) : spec.commit ? (
                <CommitText label={spec.label} value={value as string} onChange={onChange} />
            ) : (
                <TextField label={spec.label} value={value as string} onChange={onChange} />
            )
        case 'toggle':
            return <Switch label={spec.label} checked={value as boolean} onChange={onChange} />
        case 'seed':
            return <SeedField label={spec.label} value={value as number} onChange={onChange} />
        case 'file':
            return (
                <FileField
                    label={spec.label}
                    accept={spec.accept}
                    value={value as ImportFile | null}
                    onChange={onChange}
                />
            )
        case 'image':
            return (
                <ImageField
                    label={spec.label}
                    value={value as ImageValue | null}
                    decode={decodeImage ?? realDecodeImage}
                    onChange={onChange}
                />
            )
        case 'checklist': {
            if (options.length === 0) return null
            const list = value as string[]
            const shown = spec.lists === 'shown'
            return (
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1.5 text-xs text-muted">{spec.label}</legend>
                    <div className="grid grid-cols-2 gap-x-5 gap-y-2">
                        {options.map((o) => (
                            <Switch
                                key={o.value}
                                label={o.label}
                                checked={list.includes(o.value) === shown}
                                onChange={(visible) =>
                                    onChange(visible === shown ? [...list, o.value] : list.filter((v) => v !== o.value))
                                }
                            />
                        ))}
                    </div>
                </fieldset>
            )
        }
        case 'handles': {
            const list = value as Handle[]
            return (
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between">
                        <span className="text-xs text-muted">{spec.label}</span>
                        <span className="font-mono text-sm tabular-nums text-text">{list.length}</span>
                    </div>
                    <div className="flex gap-2">
                        <Button
                            size="sm"
                            disabled={list.length >= spec.maxCount}
                            onClick={() => onChange([...list, randomHandle()])}
                        >
                            Add
                        </Button>
                        <Button size="sm" disabled={list.length <= 1} onClick={() => onChange(list.slice(0, -1))}>
                            Remove last
                        </Button>
                    </div>
                </div>
            )
        }
        case 'point': {
            const { x, y } = value as Point
            return (
                <div className="flex items-center gap-3">
                    {/* A thumbnail of the sheet with the dot where it sits. */}
                    <div
                        aria-hidden="true"
                        className="relative h-10 w-7 shrink-0 rounded-xs border border-line bg-surface-2"
                    >
                        <span
                            className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent"
                            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                        />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs text-muted">{spec.label}</span>
                        </div>
                        <div className="flex items-baseline gap-1 text-xs text-muted">
                            {(['x', 'y'] as const).map((axis) => (
                                <span key={axis} className="flex items-baseline">
                                    {axis}
                                    <ValueField
                                        label={`${spec.label} ${axis}`}
                                        value={Number(((axis === 'x' ? x : y) * 100).toFixed(1))}
                                        unit="%"
                                        min={0}
                                        max={100}
                                        step={0.1}
                                        onChange={(v) => onChange({ x, y, [axis]: v / 100 })}
                                    />
                                </span>
                            ))}
                        </div>
                        <p className="text-xs text-muted">Drag the dot on the sheet, or type a value.</p>
                    </div>
                </div>
            )
        }
        case 'pen':
            return (
                <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1.5 text-xs text-muted">{spec.label}</legend>
                    <PenPicker value={value as number} pens={pens} onChange={onChange} />
                </fieldset>
            )
        case 'penList':
            return (
                <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1.5 text-xs text-muted">{spec.label}</legend>
                    <PenListEditor value={value as number[]} pens={pens} onChange={onChange} />
                </fieldset>
            )
        case 'penMap': {
            if (options.length === 0) return null
            const map = value as Record<string, number>
            return (
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1.5 text-xs text-muted">{spec.label}</legend>
                    {options.map((o) => (
                        <fieldset key={o.value} className="flex flex-col gap-1">
                            <legend className="mb-1 truncate text-xs">{o.label}</legend>
                            <PenPicker
                                value={map[o.value] ?? o.defaultPen ?? 1}
                                pens={pens}
                                onChange={(slot) => onChange({ ...map, [o.value]: slot })}
                            />
                        </fieldset>
                    ))}
                </fieldset>
            )
        }
        default:
            return <p className="text-xs text-muted">Unsupported parameter: {name}</p>
    }
}

/** Nine anchor cells in a 3 × 3 grid, laid out like the frame. */
function AlignGrid({
    label,
    value,
    options,
    onChange,
}: {
    label: string
    value: string
    options: readonly { value: string; label: string }[]
    onChange(v: string): void
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted">{label}</span>
            <div
                role="radiogroup"
                aria-label={label}
                className="grid w-[4.5rem] grid-cols-3 gap-1 rounded-sm border border-line bg-surface-2 p-1"
            >
                {options.map((o) => (
                    <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={o.value === value}
                        aria-label={o.label}
                        title={o.label}
                        onClick={() => onChange(o.value)}
                        className="group grid aspect-square place-items-center rounded-xs hover:bg-line focus-visible:outline-2 focus-visible:outline-accent"
                    >
                        <span
                            className={cn(
                                'size-1.5 rounded-full',
                                o.value === value ? 'size-2.5 bg-accent' : 'bg-muted/60 group-hover:bg-text'
                            )}
                        />
                    </button>
                ))}
            </div>
        </div>
    )
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
    return (
        <label className="flex min-h-7 cursor-pointer items-center gap-2.5 text-xs text-text">
            <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onChange(e.target.checked)}
                className="xp-switch"
            />
            <span className="min-w-0">{label}</span>
        </label>
    )
}

/** About 1.3 s of parse time; agrees with the 2,000,000-point limit of the parser. */
const MAX_FILE_BYTES = 10_000_000

function FileField({
    label,
    accept,
    value,
    onChange,
}: {
    label: string
    accept: readonly string[]
    value: ImportFile | null
    onChange(v: ImportFile): void
}) {
    const inputRef = useRef<HTMLInputElement>(null)
    const [readError, setReadError] = useState<string | null>(null)
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted">{label}</span>
            <div className="flex items-center gap-3">
                <Button size="sm" onClick={() => inputRef.current?.click()}>
                    <FileUp aria-hidden="true" className="size-3.5" />
                    Open file…
                </Button>
                <span className="min-w-0 truncate font-mono text-xs text-text" title={value?.name}>
                    {value ? value.name : <span className="text-muted">No file</span>}
                </span>
            </div>
            {readError && <p className="text-xs text-danger">{readError}</p>}
            <input
                ref={inputRef}
                type="file"
                accept={accept.join(',')}
                hidden
                onChange={async (e) => {
                    const input = e.currentTarget
                    const file = input.files?.[0]
                    // Cleared so choosing the same file again still fires a change.
                    input.value = ''
                    if (!file) return
                    if (file.size > MAX_FILE_BYTES) {
                        setReadError(`${file.name} is too large (more than 10 MB).`)
                        return
                    }
                    try {
                        const text = await file.text()
                        setReadError(null)
                        onChange({ name: file.name, text })
                    } catch {
                        setReadError(`Could not read ${file.name}.`)
                    }
                }}
            />
        </div>
    )
}

function ImageField({
    label,
    value,
    decode,
    onChange,
}: {
    label: string
    value: ImageValue | null
    decode(file: File): Promise<ImageValue>
    onChange(v: ImageValue): void
}) {
    const inputRef = useRef<HTMLInputElement>(null)
    const [readError, setReadError] = useState<string | null>(null)
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted">{label}</span>
            <div className="flex items-center gap-3">
                <Button size="sm" onClick={() => inputRef.current?.click()}>
                    <ImageUp aria-hidden="true" className="size-3.5" />
                    Choose image…
                </Button>
                <span className="min-w-0 truncate font-mono text-xs text-text" title={value?.name}>
                    {value ? value.name : <span className="text-muted">No image</span>}
                </span>
            </div>
            {readError && <p className="text-xs text-danger">{readError}</p>}
            <input
                ref={inputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const input = e.currentTarget
                    const file = input.files?.[0]
                    // Cleared so choosing the same file again still fires a change.
                    input.value = ''
                    if (!file) return
                    try {
                        const image = await decode(file)
                        setReadError(null)
                        onChange(image)
                    } catch (err) {
                        setReadError(err instanceof Error ? err.message : 'Could not read this image.')
                    }
                }}
            />
        </div>
    )
}

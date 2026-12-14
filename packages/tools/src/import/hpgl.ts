import { dedupePoints, ImportError, LayerCollector, NO_SHAPES_WARNING, type ImportedDrawing } from './drawing'

const UNREADABLE = 'This file is not readable HPGL.'
const UNITS_PER_MM = 40
const COMMAND = /([A-Za-z]{2})([^A-Za-z;]*)/g
const LABEL_TERMINATOR = '\x03'
const SUPPORTED = new Set(['IN', 'DF', 'SP', 'PA', 'PR', 'PU', 'PD'])
const MAX_LISTED_IGNORED = 8
// HPGL is text: any control character other than tab, LF, CR, the LB terminator (ETX) and ESC means a binary file.
const BINARY = /[\x00-\x02\x04-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f]/

function numbers(params: string): number[] {
    return params
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number)
        .filter(Number.isFinite)
}

// Plotter units (y up) to drawing mm (y down). `|| 0` turns -0 into 0.
function toMm(x: number, y: number): [number, number] {
    return [x / UNITS_PER_MM || 0, -y / UNITS_PER_MM || 0]
}

// Parses HPGL into one layer per pen ("Pen n"). Throws ImportError when no supported command is found.
export function parseHpgl(text: string): ImportedDrawing {
    if (BINARY.test(text)) throw new ImportError(UNREADABLE)
    const layers = new LayerCollector()
    const ignored: string[] = []
    let recognised = false

    let absolute = true
    let penDown = false
    let pen = 1
    let x = 0
    let y = 0
    // The stroke being drawn; non-null exactly while the pen is down.
    let stroke: number[] | null = null

    const endStroke = () => {
        if (stroke && pen > 0) {
            layers.add(`pen:${pen}`, `Pen ${pen}`, dedupePoints(stroke))
        }
        stroke = null
    }
    const moveTo = (nx: number, ny: number) => {
        x = nx
        y = ny
        stroke?.push(...toMm(x, y))
    }
    const setPen = (down: boolean) => {
        if (!down) endStroke()
        else if (!penDown) stroke = toMm(x, y)
        penDown = down
    }
    const movePairs = (args: number[]) => {
        for (let i = 0; i + 1 < args.length; i += 2) {
            if (absolute) moveTo(args[i], args[i + 1])
            else moveTo(x + args[i], y + args[i + 1])
        }
    }

    COMMAND.lastIndex = 0
    for (let m = COMMAND.exec(text); m; m = COMMAND.exec(text)) {
        const name = m[1].toUpperCase()
        if (name === 'LB') {
            // Label text may contain anything, including letters and semicolons; skip it whole.
            const end = text.indexOf(LABEL_TERMINATOR, m.index + 2)
            COMMAND.lastIndex = end < 0 ? text.length : end + 1
        }
        if (!SUPPORTED.has(name)) {
            if (!ignored.includes(name)) ignored.push(name)
            continue
        }
        recognised = true
        const args = numbers(m[2])
        switch (name) {
            case 'IN':
            case 'DF':
                absolute = true
                setPen(false)
                break
            case 'SP':
                setPen(false)
                pen = Math.trunc(args[0] ?? 0)
                break
            case 'PA':
            case 'PR':
                absolute = name === 'PA'
                movePairs(args)
                break
            case 'PU':
            case 'PD':
                setPen(name === 'PD')
                movePairs(args)
                break
        }
    }
    endStroke()

    if (!recognised) throw new ImportError(UNREADABLE)

    const warnings: string[] = []
    if (ignored.length > 0) {
        const listed = ignored.slice(0, MAX_LISTED_IGNORED).join(', ')
        const more = ignored.length - MAX_LISTED_IGNORED
        warnings.push(`Ignored HPGL commands: ${listed}${more > 0 ? ` and ${more} more` : ''}.`)
    }
    const result = layers.layers
    if (result.length === 0) warnings.push(NO_SHAPES_WARNING)
    return { format: 'hpgl', layers: result, warnings }
}

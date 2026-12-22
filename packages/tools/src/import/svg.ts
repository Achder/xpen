/// <reference lib="dom" />
// The only file in @xpen/tools that may touch a browser API (DOMParser).
import { geometryBounds } from '@xpen/vector/geometry'
import { SVGPathData, type SVGCommand } from 'svg-pathdata'
import { dedupePoints, ImportError, LayerCollector, NO_SHAPES_WARNING, type ImportedDrawing } from './drawing'
import { applyMatrix, multiply, parseNumbers, parseTransform, type Matrix } from './transform'

const UNREADABLE = 'This file is not a readable SVG.'
const INKSCAPE_NS = 'http://www.inkscape.org/namespaces/inkscape'
const NO_STROKE = 'No stroke'

// Maximum distance between a flattened polyline and its curve, in output mm.
const FLATNESS_MM = 0.05
// mm, the long side of A3: the largest sheet; a drawing fitted to it keeps the 0.05 mm tolerance. Not covered: a small
// visible part fitted while a large layer is hidden, Position scale, sheets over 420 mm, drawings under 6.6 mm.
const FIT_SIZE = 420
// the finer walk divides the tolerance by at most 64, so a curve gets at most 8 times the points (3 more levels); the
// hatch limit of Import allows for that
const MAX_REFINE = 64
const MAX_SUBDIVISION_DEPTH = 16
// Points of one file; a detailed 10 MB SVG has about 1.3 million.
const MAX_POINTS = 2_000_000
const TOO_MANY_POINTS = 'This SVG is too large or detailed: more than 2,000,000 points.'
// mm; 1000 km, far above any drawing and far below overflow
const MAX_COORD = 1e9
// The XML parser may expand entities, so only short plain ones pass (Illustrator writes such ones).
const PLAIN_ENTITY = /<!ENTITY\s+[\w.:-]{1,100}\s+(?:"[^"&%<]{0,200}"|'[^'&%<]{0,200}')\s*>/g

// mm per unit; a unitless length is px (96 per inch).
const MM_PER_UNIT: Record<string, number> = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    px: 25.4 / 96,
    '': 25.4 / 96,
}
const MM_PER_PX = MM_PER_UNIT.px

// Everything else (defs, clipPath, mask, symbol, marker, pattern, metadata, title, desc, style, sodipodi:namedview, …)
// is skipped silently, except text, image and use, which are counted in warnings.
const CONTAINERS = new Set(['g', 'a', 'svg'])
const DRAWN = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])
const TEXT = new Set(['text', 'flowRoot'])

const LENGTH = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(?:(mm|cm|in|pt|pc|px|%)\s*)?$/i

interface Length {
    value: number
    unit: string
}

function parseLength(attr: string | null): Length | null {
    const m = attr === null ? null : LENGTH.exec(attr)
    return m ? { value: Number(m[1]), unit: (m[2] ?? '').toLowerCase() } : null
}

// An absolute, positive length in mm, or null when missing, a percentage, zero or unreadable.
function lengthMm(attr: string | null): number | null {
    const len = parseLength(attr)
    if (!len || len.unit === '%' || !(len.value > 0)) return null
    return len.value * MM_PER_UNIT[len.unit]
}

// A shape coordinate in user units (unitless, or an absolute unit converted to px). NaN when unreadable or a percentage.
function userLength(el: Element, name: string, fallback = 0): number {
    const attr = el.getAttribute(name)
    if (attr === null) return fallback
    const len = parseLength(attr)
    if (!len || len.unit === '%') return NaN
    return (len.value * MM_PER_UNIT[len.unit]) / MM_PER_PX
}

function inlineStyle(el: Element): Map<string, string> {
    const out = new Map<string, string>()
    for (const decl of (el.getAttribute('style') ?? '').split(';')) {
        const colon = decl.indexOf(':')
        if (colon < 0) continue
        out.set(decl.slice(0, colon).trim().toLowerCase(), decl.slice(colon + 1).trim())
    }
    return out
}

// A presentation property: inline style wins over the attribute.
function property(el: Element, style: Map<string, string>, name: string): string | null {
    const v = style.get(name) ?? el.getAttribute(name)
    return v === null ? null : v.trim()
}

// The stroke an element sets itself, or null when it inherits.
function ownStroke(el: Element, style: Map<string, string>): string | null {
    const v = property(el, style, 'stroke')
    return v === null || v.toLowerCase() === 'inherit' ? null : v
}

function isHidden(el: Element, style: Map<string, string>): boolean {
    return (
        property(el, style, 'display')?.toLowerCase() === 'none' ||
        property(el, style, 'visibility')?.toLowerCase() === 'hidden'
    )
}

function normalizeColor(value: string): string {
    const v = value.toLowerCase()
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
    return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : v
}

function viewBox(el: Element): { x: number; y: number; w: number; h: number } | null {
    const nums = parseNumbers(el.getAttribute('viewBox') ?? '')
    if (nums.length !== 4 || !nums.every(Number.isFinite) || !(nums[2] > 0) || !(nums[3] > 0)) return null
    return { x: nums[0], y: nums[1], w: nums[2], h: nums[3] }
}

// Root user units → drawing mm.
function documentMatrix(root: Element, warnings: string[]): Matrix {
    const vb = viewBox(root)
    if (!vb) return [MM_PER_PX, 0, 0, MM_PER_PX, 0, 0]
    const widthMm = lengthMm(root.getAttribute('width'))
    const heightMm = lengthMm(root.getAttribute('height'))
    let sx = widthMm === null ? null : widthMm / vb.w
    let sy = heightMm === null ? null : heightMm / vb.h
    // With one side missing, keep the aspect ratio of the side that is given.
    sx ??= sy ?? MM_PER_PX
    sy ??= sx
    if (Math.abs(sx - sy) > 0.01 * Math.max(sx, sy)) {
        warnings.push('Non-uniform viewBox scaling; preserveAspectRatio is ignored.')
    }
    return [sx, 0, 0, sy, -vb.x * sx, -vb.y * sy]
}

// Path command builders for the basic shapes.
const M = (x: number, y: number): SVGCommand => ({ type: SVGPathData.MOVE_TO, relative: false, x, y })
const L = (x: number, y: number): SVGCommand => ({ type: SVGPathData.LINE_TO, relative: false, x, y })
const Z = (): SVGCommand => ({ type: SVGPathData.CLOSE_PATH })
const A = (rX: number, rY: number, x: number, y: number): SVGCommand => ({
    type: SVGPathData.ARC,
    relative: false,
    rX,
    rY,
    xRot: 0,
    lArcFlag: 0,
    sweepFlag: 1,
    x,
    y,
})

function ellipse(cx: number, cy: number, rx: number, ry: number): SVGCommand[] | null {
    if (!(rx > 0 && ry > 0) || !Number.isFinite(cx) || !Number.isFinite(cy)) return null
    return [
        M(cx + rx, cy),
        A(rx, ry, cx, cy + ry),
        A(rx, ry, cx - rx, cy),
        A(rx, ry, cx, cy - ry),
        A(rx, ry, cx + rx, cy),
        Z(),
    ]
}

function rect(el: Element): SVGCommand[] | null {
    const x = userLength(el, 'x')
    const y = userLength(el, 'y')
    const w = userLength(el, 'width')
    const h = userLength(el, 'height')
    if (!(w > 0 && h > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null
    const rxAttr = userLength(el, 'rx', NaN)
    const ryAttr = userLength(el, 'ry', NaN)
    // A missing or invalid radius takes the other one's value.
    const rxGiven = rxAttr >= 0 ? rxAttr : ryAttr >= 0 ? ryAttr : 0
    const ryGiven = ryAttr >= 0 ? ryAttr : rxGiven
    const rx = Math.min(rxGiven, w / 2)
    const ry = Math.min(ryGiven, h / 2)
    if (!(rx > 0 && ry > 0)) return [M(x, y), L(x + w, y), L(x + w, y + h), L(x, y + h), Z()]
    return [
        M(x + rx, y),
        L(x + w - rx, y),
        A(rx, ry, x + w, y + ry),
        L(x + w, y + h - ry),
        A(rx, ry, x + w - rx, y + h),
        L(x + rx, y + h),
        A(rx, ry, x, y + h - ry),
        L(x, y + ry),
        A(rx, ry, x + rx, y),
        Z(),
    ]
}

function pointList(el: Element, close: boolean): SVGCommand[] | null {
    const nums = parseNumbers(el.getAttribute('points') ?? '')
    const out: SVGCommand[] = []
    for (let i = 0; i + 1 < nums.length; i += 2) {
        out.push(i === 0 ? M(nums[i], nums[i + 1]) : L(nums[i], nums[i + 1]))
    }
    if (out.length === 0) return null
    if (close) out.push(Z())
    return out
}

// Absolute M, L, C and Z commands for a drawn element, or null when it draws nothing. Throws on unreadable path data.
// Z is kept (not turned into L) so a command after it starts a new subpath.
function shapeCommands(el: Element): SVGCommand[] | null {
    const d = el.localName === 'path' ? (el.getAttribute('d') ?? '').trim() : basicShape(el)
    if (!d || d.length === 0) return null
    return new SVGPathData(d).toAbs().normalizeHVZ(false).normalizeST().qtToC().aToC().commands
}

function basicShape(el: Element): SVGCommand[] | null {
    switch (el.localName) {
        case 'rect':
            return rect(el)
        case 'circle': {
            const r = userLength(el, 'r')
            return ellipse(userLength(el, 'cx'), userLength(el, 'cy'), r, r)
        }
        case 'ellipse':
            return ellipse(userLength(el, 'cx'), userLength(el, 'cy'), userLength(el, 'rx'), userLength(el, 'ry'))
        case 'line': {
            const c = [userLength(el, 'x1'), userLength(el, 'y1'), userLength(el, 'x2'), userLength(el, 'y2')]
            return c.every(Number.isFinite) ? [M(c[0], c[1]), L(c[2], c[3])] : null
        }
        case 'polyline':
            return pointList(el, false)
        case 'polygon':
            return pointList(el, true)
    }
    return null
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

// The points that one walk over a file may still add.
interface Budget {
    points: number
}

function spendPoint(budget: Budget): void {
    if (--budget.points < 0) throw new ImportError(TOO_MANY_POINTS)
}

// Appends the cubic's points after its start (already in `out`). Coordinates are mm. The curve lies in the hull of
// its control points, so once both inner control points are within `flatness` of the chord, so is the curve.
function flattenCubic(c: number[], out: number[], depth: number, budget: Budget, flatness: number): void {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = c
    const flat =
        Math.max(distanceToSegment(x1, y1, x0, y0, x3, y3), distanceToSegment(x2, y2, x0, y0, x3, y3)) <= flatness
    if (flat || depth >= MAX_SUBDIVISION_DEPTH) {
        spendPoint(budget)
        out.push(x3, y3)
        return
    }
    // de Casteljau split at t = 0.5.
    const half = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    const [p0, p1, p2, p3] = [c.slice(0, 2), c.slice(2, 4), c.slice(4, 6), c.slice(6, 8)]
    const a = half(p0, p1)
    const b = half(p1, p2)
    const d = half(p2, p3)
    const ab = half(a, b)
    const bd = half(b, d)
    const mid = half(ab, bd)
    flattenCubic([...p0, ...a, ...ab, ...mid], out, depth + 1, budget, flatness)
    flattenCubic([...mid, ...bd, ...d, ...p3], out, depth + 1, budget, flatness)
}

// One polyline (mm) per subpath. Closed subpaths repeat their first point; a lone point is a dot.
// Throws RangeError for a coordinate that is not finite or too far out.
function flattenCommands(commands: SVGCommand[], m: Matrix, budget: Budget, flatness: number): number[][] {
    const out: number[][] = []
    let current: number[] | null = null
    let x = 0
    let y = 0
    let startX = 0
    let startY = 0
    const flush = () => {
        if (current) out.push(dedupePoints(current))
        current = null
    }
    const toMm = (px: number, py: number): [number, number] => {
        const p = applyMatrix(m, px, py)
        if (!(Math.abs(p[0]) <= MAX_COORD && Math.abs(p[1]) <= MAX_COORD)) throw new RangeError('coordinate')
        return p
    }
    const point = (px: number, py: number) => {
        spendPoint(budget)
        return toMm(px, py)
    }
    // A drawing command right after Z starts a new subpath at the closed subpath's start.
    const ensure = (): number[] => (current ??= point(x, y))
    for (const c of commands) {
        switch (c.type) {
            case SVGPathData.MOVE_TO:
                flush()
                current = point(c.x, c.y)
                x = startX = c.x
                y = startY = c.y
                break
            case SVGPathData.LINE_TO:
                ensure().push(...point(c.x, c.y))
                x = c.x
                y = c.y
                break
            case SVGPathData.CURVE_TO: {
                const pts = ensure()
                const control = [x, y, c.x1, c.y1, c.x2, c.y2, c.x, c.y]
                const mm: number[] = []
                for (let i = 0; i < 8; i += 2) mm.push(...toMm(control[i], control[i + 1]))
                flattenCubic(mm, pts, 0, budget, flatness)
                x = c.x
                y = c.y
                break
            }
            case SVGPathData.CLOSE_PATH:
                if (current) ensure().push(...point(startX, startY))
                flush()
                x = startX
                y = startY
                break
        }
    }
    flush()
    return out
}

interface Context {
    m: Matrix
    fill: string
    rule: 'nonzero' | 'evenodd'
    fillOpacity: string
    opacity: number
    // Inherited stroke as written, or null when no ancestor sets one.
    stroke: string | null
    // Nearest Inkscape layer group.
    layer: { key: string; name: string } | null
    budget: Budget
    // Maximum distance between a flattened polyline and its curve, in drawing mm.
    flatness: number
}

interface Counts {
    text: number
    image: number
    use: number
    badPath: number
    nestedViewBox: boolean
    inkscapeLayers: number
}

function inkscapeAttr(el: Element, name: string): string | null {
    return el.getAttributeNS(INKSCAPE_NS, name) ?? el.getAttribute(`inkscape:${name}`)
}

function walk(parent: Element, ctx: Context, layers: LayerCollector, counts: Counts, fills?: LayerCollector): void {
    for (const el of Array.from(parent.children)) {
        const style = inlineStyle(el)
        if (isHidden(el, style)) continue
        const name = el.localName
        if (TEXT.has(name)) counts.text++
        else if (name === 'image') counts.image++
        else if (name === 'use') counts.use++
        if (!CONTAINERS.has(name) && !DRAWN.has(name)) continue

        const stroke = ownStroke(el, style) ?? ctx.stroke
        const inherited = (name: string, fallback: string) => {
            const value = property(el, style, name)
            return !value || value === 'inherit' ? fallback : value
        }
        const fill = inherited('fill', ctx.fill)
        const rule = inherited('fill-rule', ctx.rule) === 'evenodd' ? 'evenodd' : 'nonzero'
        const fillOpacity = inherited('fill-opacity', ctx.fillOpacity)
        const opacity = ctx.opacity * parseFloat(property(el, style, 'opacity') ?? '1')
        let m = multiply(ctx.m, parseTransform(el.getAttribute('transform') ?? ''))

        if (CONTAINERS.has(name)) {
            let layer = ctx.layer
            if (name === 'g' && inkscapeAttr(el, 'groupmode') === 'layer') {
                const label = inkscapeAttr(el, 'label') ?? el.getAttribute('id') ?? `Layer ${counts.inkscapeLayers + 1}`
                layer = { key: `inkscape:${++counts.inkscapeLayers}`, name: label }
            }
            if (name === 'svg') {
                m = multiply(m, [1, 0, 0, 1, userLength(el, 'x') || 0, userLength(el, 'y') || 0])
                if (el.hasAttribute('viewBox')) counts.nestedViewBox = true
            }
            walk(el, { ...ctx, m, stroke, layer, fill, rule, fillOpacity, opacity }, layers, counts, fills)
            continue
        }

        let contours: number[][]
        try {
            const commands = shapeCommands(el)
            if (!commands) continue
            contours = flattenCommands(commands, m, ctx.budget, ctx.flatness)
        } catch (e) {
            if (e instanceof ImportError) throw e
            counts.badPath++
            continue
        }
        const color = stroke === null || stroke.toLowerCase() === 'none' ? null : normalizeColor(stroke)
        const target = ctx.layer ?? (color ? { key: `stroke:${color}`, name: color } : { key: 'none', name: NO_STROKE })
        for (const points of contours) layers.add(target.key, target.name, points)
        if (
            fills &&
            name !== 'line' &&
            opacity !== 0 &&
            parseFloat(fillOpacity) !== 0 &&
            !/^(none|transparent|url\()/i.test(fill)
        ) {
            const color = normalizeColor(fill)
            const fillTarget = ctx.layer
                ? { key: ctx.layer.key, name: `Fill ${ctx.layer.name}` }
                : { key: `fill:${color}`, name: `Fill ${color}` }
            // SVG fills implicitly close open subpaths, without changing their strokes.
            const closed = contours
                .filter((c) => c.length >= 6)
                .map((c) => (c[0] === c[c.length - 2] && c[1] === c[c.length - 1] ? c : [...c, c[0], c[1]]))
            fills.addFill(fillTarget.key, fillTarget.name, closed, rule)
        }
    }
}

function parseDocument(text: string): Element {
    if (
        text.includes('<!ENTITY') &&
        (text.replace(PLAIN_ENTITY, '').includes('<!ENTITY') || text.split('&').length > 1000)
    )
        throw new ImportError(UNREADABLE)
    let doc: Document
    try {
        doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    } catch {
        throw new ImportError(UNREADABLE)
    }
    const root = doc.documentElement
    if (!root || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length > 0) {
        throw new ImportError(UNREADABLE)
    }
    return root
}

// One walk over the document, with its own point budget, counts, warnings and layers.
function readTree(root: Element, includeFills: boolean, flatness: number): ImportedDrawing {
    const warnings: string[] = []
    const style = inlineStyle(root)
    const ctx: Context = {
        m: documentMatrix(root, warnings),
        stroke: ownStroke(root, style),
        layer: null,
        fill: property(root, style, 'fill') ?? 'black',
        rule: property(root, style, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero',
        fillOpacity: property(root, style, 'fill-opacity') ?? '1',
        opacity: parseFloat(property(root, style, 'opacity') ?? '1'),
        budget: { points: MAX_POINTS },
        flatness,
    }
    const counts: Counts = { text: 0, image: 0, use: 0, badPath: 0, nestedViewBox: false, inkscapeLayers: 0 }
    const layers = new LayerCollector()
    const fills = includeFills ? new LayerCollector() : undefined
    walk(root, ctx, layers, counts, fills)

    if (counts.nestedViewBox) warnings.push('Nested <svg> viewBox ignored.')
    if (counts.text) warnings.push(`${counts.text} text element(s) skipped — convert text to paths in your editor.`)
    if (counts.image) warnings.push(`${counts.image} <image> element(s) skipped.`)
    if (counts.use) warnings.push(`${counts.use} <use> element(s) skipped.`)
    if (counts.badPath) warnings.push(`${counts.badPath} <path> element(s) with unreadable data skipped.`)
    const result = [...layers.layers, ...(fills?.layers ?? []).map((l) => ({ ...l, id: `fill-${l.id}` }))]
    if (includeFills && root.querySelector('linearGradient, radialGradient, pattern, clipPath, mask, style'))
        warnings.push(
            'This SVG contains gradients, patterns, clipping, masks or CSS stylesheets that the import does not apply.'
        )
    if (!includeFills && root.querySelector('style, clipPath, mask'))
        warnings.push('This SVG contains clipping, masks or CSS stylesheets that the import does not apply.')
    if (result.length === 0) warnings.push(NO_SHAPES_WARNING)
    return { format: 'svg', layers: result, warnings }
}

// Parses SVG text into drawing-mm layers. Throws ImportError when the text is not a readable SVG document.
export function parseSvg(text: string, includeFills = false): ImportedDrawing {
    const root = parseDocument(text)
    const first = readTree(root, includeFills, FLATNESS_MM)
    const b = geometryBounds(first.layers.flatMap((l) => l.geometry))
    const size = b ? Math.max(b.w, b.h) : 0
    if (!(size > 0 && size < FIT_SIZE)) return first
    // A small drawing may be scaled up, so flatten it again, finer by the largest such scale.
    try {
        return readTree(root, includeFills, Math.max((FLATNESS_MM * size) / FIT_SIZE, FLATNESS_MM / MAX_REFINE))
    } catch (e) {
        // A file that opens at the plain tolerance must still open.
        if (e instanceof ImportError && e.message === TOO_MANY_POINTS) return first
        throw e
    }
}

// @vitest-environment jsdom
import { geometryBounds, type Geometry } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { hatch } from '../text/hatch'
import { ImportError, type ImportedDrawing } from './drawing'
import { parseSvg } from './svg'
import { parseTransform } from './transform'

function apply(m: number[], x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function allGeometry(d: ImportedDrawing): Geometry {
    return d.layers.flatMap((l) => l.geometry)
}

function bounds(d: ImportedDrawing) {
    const b = geometryBounds(allGeometry(d))
    if (!b) throw new Error('no geometry')
    return b
}

// A document where one user unit is one mm.
function mmDoc(body: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="200mm" viewBox="0 0 200 200">${body}</svg>`
}

describe('parseTransform', () => {
    it('composes a list left to right', () => {
        expect(parseTransform('translate(10,5) scale(2)')).toEqual([2, 0, 0, 2, 10, 5])
    })

    it('rotates about a centre', () => {
        const [x, y] = apply(parseTransform('rotate(90 10 10)'), 20, 10)
        expect(x).toBeCloseTo(10, 9)
        expect(y).toBeCloseTo(20, 9)
    })

    it('reads a matrix', () => {
        expect(parseTransform('matrix(1 0 0 1 3 4)')).toEqual([1, 0, 0, 1, 3, 4])
    })

    it('reads compact number syntax without separators', () => {
        expect(parseTransform('translate(10-5)')).toEqual([1, 0, 0, 1, 10, -5])
        expect(parseTransform('matrix(1 0 0 1-5 3)')).toEqual([1, 0, 0, 1, -5, 3])
        expect(parseTransform('scale(.5.5)')).toEqual([0.5, 0, 0, 0.5, 0, 0])
        expect(parseTransform('translate(1e1-2E0)')).toEqual([1, 0, 0, 1, 10, -2])
    })

    it('treats an empty list as identity', () => {
        expect(parseTransform('')).toEqual([1, 0, 0, 1, 0, 0])
    })

    it('accepts commas and whitespace between items and arguments', () => {
        expect(parseTransform('translate(1, 2),scale(3 ,4)')).toEqual([3, 0, 0, 4, 1, 2])
        const [x, y] = apply(parseTransform('skewX(45)'), 0, 10)
        expect(x).toBeCloseTo(10, 9)
        expect(y).toBeCloseTo(10, 9)
    })
})

describe('parseSvg units and scale', () => {
    it('imports a 100 mm square at 100 mm', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 1000 1000"><rect x="0" y="0" width="1000" height="1000" stroke="#000"/></svg>'
        )
        expect(d.format).toBe('svg')
        expect(d.warnings).toEqual([])
        expect(d.layers).toHaveLength(1)
        expect(d.layers[0]).toMatchObject({ id: 'layer-1', name: '#000000' })
        expect(d.layers[0].geometry).toHaveLength(1)
        const { pen, points } = d.layers[0].geometry[0]
        expect(pen).toBe(1)
        expect(points.slice(0, 2)).toEqual(points.slice(-2))
        const b = bounds(d)
        expect(b.x).toBeCloseTo(0, 9)
        expect(b.y).toBeCloseTo(0, 9)
        expect(b.w).toBeCloseTo(100, 9)
        expect(b.h).toBeCloseTo(100, 9)
    })

    it('honours inches and unitless px widths', () => {
        const square = (w: string) =>
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}" viewBox="0 0 100 100"><rect width="100" height="100" stroke="#000"/></svg>`
        expect(Math.abs(bounds(parseSvg(square('3.937in'))).w - 100)).toBeLessThan(0.01)
        expect(Math.abs(bounds(parseSvg(square('377.952756'))).w - 100)).toBeLessThan(0.01)
        expect(Math.abs(bounds(parseSvg(square('10cm'))).w - 100)).toBeLessThan(1e-9)
        expect(Math.abs(bounds(parseSvg(square('283.4645669pt'))).w - 100)).toBeLessThan(0.01)
    })

    it('translates by a non-zero viewBox origin', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="50 50 100 100"><rect x="50" y="50" width="10" height="10" stroke="#000"/></svg>'
        )
        expect(bounds(d).x).toBeCloseTo(0, 9)
        expect(bounds(d).y).toBeCloseTo(0, 9)
    })

    it('uses 96 dpi px when width and height are missing or percentages', () => {
        const px = 25.4 / 96
        const missing = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" stroke="#000"/></svg>'
        )
        expect(bounds(missing).w).toBeCloseTo(96 * px, 9)
        const percent = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><rect width="96" height="96" stroke="#000"/></svg>'
        )
        expect(bounds(percent).w).toBeCloseTo(96 * px, 9)
    })

    it('uses px user units without a viewBox', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm"><line x1="0" y1="0" x2="96" y2="0" stroke="#000"/></svg>'
        )
        expect(bounds(d).w).toBeCloseTo(25.4, 9)
    })

    it('warns about non-uniform viewBox scaling', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 100 100"><rect width="100" height="100" stroke="#000"/></svg>'
        )
        expect(d.warnings).toEqual(['Non-uniform viewBox scaling; preserveAspectRatio is ignored.'])
        expect(bounds(d).w).toBeCloseTo(100, 9)
        expect(bounds(d).h).toBeCloseTo(50, 9)
    })
})

describe('parseSvg shapes and transforms', () => {
    it('composes nested transforms from root to leaf and names the layer by stroke', () => {
        const d = parseSvg(
            mmDoc(
                '<g transform="translate(10,0)"><g transform="scale(2)"><line x1="0" y1="0" x2="5" y2="0" stroke="red"/></g></g>'
            )
        )
        expect(d.layers).toHaveLength(1)
        expect(d.layers[0].name).toBe('red')
        const pts = d.layers[0].geometry[0].points
        expect(pts).toHaveLength(4)
        ;[10, 0, 20, 0].forEach((v, i) => expect(pts[i]).toBeCloseTo(v, 9))
    })

    it('flattens a circle within tolerance of its radius', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 1000 1000"><circle cx="500" cy="500" r="100" stroke="#000"/></svg>'
        )
        const { points } = d.layers[0].geometry[0]
        expect(points.slice(0, 2)).toEqual(points.slice(-2))
        expect(points.length).toBeGreaterThanOrEqual(32)
        for (let i = 0; i < points.length; i += 2) {
            expect(Math.abs(Math.hypot(points[i] - 50, points[i + 1] - 50) - 10)).toBeLessThanOrEqual(0.05)
        }
    })

    it('flattens an arc path', () => {
        const d = parseSvg(mmDoc('<path d="M0 0 A 10 10 0 0 1 20 0" stroke="#000"/>'))
        const { points } = d.layers[0].geometry[0]
        expect(points.length / 2).toBeGreaterThanOrEqual(8)
        expect(points[points.length - 2]).toBeCloseTo(20, 9)
        expect(points[points.length - 1]).toBeCloseTo(0, 9)
    })

    it('keeps cubic flattening within 0.05 mm after a scale-up', () => {
        // The curve is tiny in user units but large in mm; the tolerance must apply in mm.
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 10 10"><path d="M0 5 A 5 5 0 0 1 10 5" stroke="#000"/></svg>'
        )
        const { points } = d.layers[0].geometry[0]
        for (let i = 0; i + 3 < points.length; i += 2) {
            const mx = (points[i] + points[i + 2]) / 2
            const my = (points[i + 1] + points[i + 3]) / 2
            expect(50 - Math.hypot(mx - 50, my - 50)).toBeLessThanOrEqual(0.05)
        }
    })

    it('makes one polyline per subpath, closes Z subpaths and turns a lone point into a dot', () => {
        const d = parseSvg(mmDoc('<path d="M0 0 h10 v10 z m20 0 l5 0 M50 50" stroke="#000"/>'))
        const g = d.layers[0].geometry
        expect(g.map((p) => p.points)).toEqual([
            [0, 0, 10, 0, 10, 10, 0, 0],
            [20, 0, 25, 0],
            [50, 50],
        ])
    })

    it('draws rect, rounded rect, ellipse, polyline and polygon', () => {
        const d = parseSvg(
            mmDoc(
                [
                    '<rect x="0" y="0" width="10" height="10" rx="2" stroke="#000"/>',
                    '<ellipse cx="50" cy="50" rx="20" ry="10" stroke="#000"/>',
                    '<polyline points="0,100 10,100 10,110" stroke="#000"/>',
                    '<polygon points="0 150, 10 150, 10 160" stroke="#000"/>',
                ].join('')
            )
        )
        const [rounded, ellipse, polyline, polygon] = d.layers[0].geometry
        const rb = geometryBounds([rounded])!
        expect([rb.x, rb.y, rb.w, rb.h].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 10, 10])
        expect(rounded.points.slice(0, 2)).toEqual(rounded.points.slice(-2))
        expect(rounded.points.length / 2).toBeGreaterThan(9) // four flattened corner arcs
        const eb = geometryBounds([ellipse])!
        expect(eb.w).toBeCloseTo(40, 6)
        expect(eb.h).toBeCloseTo(20, 6)
        expect(polyline.points).toEqual([0, 100, 10, 100, 10, 110])
        expect(polygon.points).toEqual([0, 150, 10, 150, 10, 160, 0, 150])
        // The corners are rounded, so the sharp corner (0,0) is not on the outline.
        for (let i = 0; i < rounded.points.length; i += 2) {
            expect(rounded.points[i] === 0 && rounded.points[i + 1] === 0).toBe(false)
        }
    })

    it('reads compact number syntax in points and viewBox', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="-10-10 100 100"><polyline points="0,0 10-5 20.5.5" stroke="#000"/></svg>'
        )
        expect(d.layers[0].geometry[0].points).toEqual([10, 10, 20, 5, 30.5, 10.5])
    })

    it('treats a nested svg as a translated group and ignores its viewBox', () => {
        const d = parseSvg(
            mmDoc('<svg x="30" y="40" viewBox="0 0 1 1"><line x1="0" y1="0" x2="10" y2="0" stroke="#000"/></svg>')
        )
        expect(d.warnings).toEqual(['Nested <svg> viewBox ignored.'])
        expect(d.layers[0].geometry[0].points).toEqual([30, 40, 40, 40])
    })

    it('descends into <a> and skips defs, symbols and metadata', () => {
        const d = parseSvg(
            mmDoc(
                '<defs><rect width="5" height="5" stroke="#000"/></defs><symbol><rect width="5" height="5" stroke="#000"/></symbol><metadata/><title>t</title><a><line x1="1" y1="2" x2="3" y2="4" stroke="#000"/></a>'
            )
        )
        expect(d.warnings).toEqual([])
        expect(allGeometry(d).map((p) => p.points)).toEqual([[1, 2, 3, 4]])
    })

    it('skips hidden elements', () => {
        const d = parseSvg(
            mmDoc(
                [
                    '<line x1="0" y1="0" x2="1" y2="0" stroke="#000" display="none"/>',
                    '<g style="fill:none; display : none"><line x1="0" y1="0" x2="2" y2="0" stroke="#000"/></g>',
                    '<line x1="0" y1="0" x2="3" y2="0" stroke="#000" visibility="hidden"/>',
                    '<line x1="0" y1="0" x2="4" y2="0" style="visibility:hidden;stroke:#000"/>',
                    '<line x1="0" y1="0" x2="5" y2="0" stroke="#000"/>',
                ].join('')
            )
        )
        expect(allGeometry(d).map((p) => p.points)).toEqual([[0, 0, 5, 0]])
    })
})

describe('parseSvg layers', () => {
    it('names layers after Inkscape layer groups', () => {
        const d = parseSvg(
            mmDoc(
                [
                    '<g xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:groupmode="layer" inkscape:label="Red" id="g1"><line x1="0" y1="0" x2="1" y2="0" stroke="red"/></g>',
                    '<g xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:groupmode="layer" inkscape:label="Blue" id="g2"><g><line x1="0" y1="0" x2="2" y2="0" stroke="blue"/></g></g>',
                ].join('')
            )
        )
        expect(d.layers.map((l) => [l.id, l.name])).toEqual([
            ['layer-1', 'Red'],
            ['layer-2', 'Blue'],
        ])
        expect(d.layers[1].geometry[0].points).toEqual([0, 0, 2, 0])
    })

    it('falls back to the layer group id without a label', () => {
        const d = parseSvg(
            mmDoc(
                '<g xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:groupmode="layer" id="layer7"><line x1="0" y1="0" x2="1" y2="0" stroke="red"/></g>'
            )
        )
        expect(d.layers[0].name).toBe('layer7')
    })

    it('groups by inherited stroke colour, expands short hex and collects fill-only shapes as No stroke', () => {
        const d = parseSvg(
            mmDoc(
                [
                    '<g stroke="#F00"><line x1="0" y1="0" x2="1" y2="0"/></g>',
                    '<g style="stroke:Blue"><line x1="0" y1="0" x2="2" y2="0" stroke="#f00"/><line x1="0" y1="0" x2="3" y2="0"/></g>',
                    '<rect width="4" height="4" fill="#000"/>',
                    '<line x1="0" y1="0" x2="5" y2="0" stroke="none"/>',
                    '<line x1="0" y1="0" x2="6" y2="0" stroke="#00f" style="stroke:#ff0000"/>',
                ].join('')
            )
        )
        expect(d.layers.map((l) => [l.id, l.name, l.geometry.length])).toEqual([
            ['layer-1', '#ff0000', 3],
            ['layer-2', 'blue', 1],
            ['layer-3', 'No stroke', 2],
        ])
        expect(d.layers[2].geometry[0].points).toEqual([0, 0, 4, 0, 4, 4, 0, 4, 0, 0])
    })
})

describe('parseSvg warnings and errors', () => {
    it('reports skipped text and an empty drawing', () => {
        const d = parseSvg(mmDoc('<text x="10" y="10">Hello</text>'))
        expect(d.layers).toEqual([])
        expect(d.warnings).toContain('1 text element(s) skipped — convert text to paths in your editor.')
        expect(d.warnings).toContain('No drawable shapes found.')
    })

    it('counts skipped images and uses', () => {
        const d = parseSvg(
            mmDoc(
                '<image href="a.png"/><image href="b.png"/><use href="#x"/><text>a</text><text>b</text><line x1="0" y1="0" x2="1" y2="0" stroke="#000"/>'
            )
        )
        expect(d.warnings).toEqual([
            '2 text element(s) skipped — convert text to paths in your editor.',
            '2 <image> element(s) skipped.',
            '1 <use> element(s) skipped.',
        ])
    })

    it('throws a readable ImportError for unreadable input', () => {
        for (const text of ['', '<svg', '<html xmlns="http://www.w3.org/1999/xhtml"/>', '\x00\x01\x02\xff']) {
            expect(() => parseSvg(text)).toThrow(ImportError)
            expect(() => parseSvg(text)).toThrow('This file is not a readable SVG.')
        }
    })

    it('skips a path with malformed data without throwing', () => {
        const d = parseSvg(
            mmDoc('<path d="M0 0 L 10 0 Q" stroke="#000"/><line x1="0" y1="0" x2="1" y2="0" stroke="#000"/>')
        )
        expect(allGeometry(d).map((p) => p.points)).toEqual([[0, 0, 1, 0]])
        expect(d.warnings).toEqual(['1 <path> element(s) with unreadable data skipped.'])
    })
})

describe('SVG fill contours', () => {
    const fills = (body: string) => parseSvg(mmDoc(body), true).layers.filter((l) => l.fills)
    it('inherits fill and rule, lets inline styles win, and closes open fill subpaths', () => {
        const layers = fills(
            '<g fill="#f00" fill-rule="evenodd"><path fill="#00f" style="fill:#0f0" d="M0 0H10V10"/></g>'
        )
        expect(layers[0].key).toBe('fill:#00ff00')
        expect(layers[0].fills).toEqual([{ start: 0, count: 1, rule: 'evenodd' }])
        expect(layers[0].geometry[0].points).toEqual([0, 0, 10, 0, 10, 10, 0, 0])
    })
    it('uses the SVG default black fill and keeps separate shapes separate', () => {
        const layers = fills('<rect width="10" height="10"/><rect x="5" width="10" height="10"/>')
        expect(layers[0].key).toBe('fill:black')
        expect(layers[0].fills).toHaveLength(2)
    })
    it('skips absent, transparent, hidden and paint-server fills', () => {
        expect(
            fills(
                '<rect width="10" height="10" fill="none"/><rect width="10" height="10" fill="url(#gradient)"/><g opacity="0"><rect width="10" height="10"/></g><g fill-opacity="0"><rect width="10" height="10"/></g><rect width="10" height="10" style="display:none"/>'
            )
        ).toEqual([])
    })
})

describe('parseSvg limits', () => {
    const TOO_MANY_POINTS = 'This SVG is too large or detailed: more than 2,000,000 points.'
    const hex = (i: number) => `#0000${i.toString(16).padStart(2, '0')}`
    const elapsed = (run: () => unknown) => {
        const start = performance.now()
        run()
        return performance.now() - start
    }

    it('refuses a file whose curves flatten into too many points', () => {
        const curve = '<path d="M0 0 C 0 100 100 100 100 0" stroke="#000"/>'
        const bomb = mmDoc(`<g transform="scale(1e6)">${curve.repeat(100)}</g>`)
        let error: unknown
        try {
            parseSvg(bomb)
        } catch (e) {
            error = e
        }
        expect(error).toBeInstanceOf(ImportError)
        expect(error).toHaveProperty('message', TOO_MANY_POINTS)
    }, 60_000)

    it('skips a path that leaves the finite range and draws the rest', () => {
        const d = parseSvg(
            mmDoc(
                '<path d="M0 0 L 1e999 0" stroke="#000"/><path d="M0 0 C 1e999 0 1 1 2 2" stroke="#000"/><path d="M0 0 L 1 0" stroke="#000"/>'
            )
        )
        expect(allGeometry(d).map((p) => p.points)).toEqual([[0, 0, 1, 0]])
        expect(d.warnings).toEqual(['2 <path> element(s) with unreadable data skipped.'])
    })

    it('reads a very long broken number quickly', () => {
        const svg = mmDoc(`<rect x="${'1'.repeat(100_000)}q" width="1" height="1"/>`)
        expect(elapsed(() => parseSvg(svg))).toBeLessThan(3000)
    })

    it('reads a very long broken transform quickly', () => {
        const attr = 'scale('.repeat(80_000)
        expect(elapsed(() => expect(parseTransform(attr)).toEqual([1, 0, 0, 1, 0, 0]))).toBeLessThan(3000)
    })

    it('refuses nested and external XML entities', () => {
        for (const entities of [
            '<!ENTITY b "x"><!ENTITY a "&b;&b;">',
            '<!ENTITY a SYSTEM "file:///etc/hosts">',
            `<!ENTITY a "x"><!-- ${'&a;'.repeat(1001)} -->`,
        ]) {
            const text = `<!DOCTYPE svg [${entities}]>${mmDoc('<line x2="1" stroke="#000"/>')}`
            expect(() => parseSvg(text)).toThrow(ImportError)
            expect(() => parseSvg(text)).toThrow('This file is not a readable SVG.')
        }
    })

    it('reads a file with a plain entity, as Illustrator writes it', () => {
        const d = parseSvg(
            '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY ns_svg "http://www.w3.org/2000/svg">]>' +
                '<svg xmlns="&ns_svg;" width="10mm" height="10mm" viewBox="0 0 10 10"><line x2="5" stroke="#000"/></svg>'
        )
        expect(allGeometry(d).map((p) => p.points)).toEqual([[0, 0, 5, 0]])
    })

    it('does not fill a shape with 0% opacity', () => {
        for (const attr of ['opacity="0%"', 'fill-opacity="0%"']) {
            const d = parseSvg(mmDoc(`<rect width="10" height="10" ${attr}/>`), true)
            expect(d.layers.filter((l) => l.fills)).toEqual([])
        }
        const root = mmDoc('<rect width="10" height="10"/>').replace('<svg ', '<svg opacity="0%" ')
        expect(parseSvg(root, true).layers.filter((l) => l.fills)).toEqual([])
    })

    it('warns about stylesheets, but not gradients, when Fill is off', () => {
        const line = '<line x2="1" stroke="#000"/>'
        expect(parseSvg(mmDoc(`<style>line{stroke:red}</style>${line}`)).warnings).toEqual([
            'This SVG contains clipping, masks or CSS stylesheets that the import does not apply.',
        ])
        expect(parseSvg(mmDoc(`<linearGradient id="g"/>${line}`)).warnings).toEqual([])
    })

    it('puts the colours after the 63rd into one layer "Other"', () => {
        const lines = Array.from({ length: 70 }, (_, i) => `<line y1="${i}" x2="1" y2="${i}" stroke="${hex(i)}"/>`)
        const d = parseSvg(mmDoc(lines.join('')))
        expect(d.layers).toHaveLength(64)
        expect(d.layers[63]).toMatchObject({ id: 'layer-64', key: 'other', name: 'Other' })
        expect(d.layers[63].geometry).toHaveLength(7)
        expect(allGeometry(d)).toHaveLength(70)
    })

    it('keeps each hatch of the layer "Other" inside its own shape', () => {
        const rects = Array.from({ length: 70 }, (_, i) => `<rect x="${i * 2}" width="1" height="1" fill="${hex(i)}"/>`)
        const other = parseSvg(mmDoc(rects.join('')), true).layers.find(
            (l) => l.id.startsWith('fill-') && l.key === 'other'
        )!
        expect(other.fills).toHaveLength(7)
        other.fills!.forEach((fill, k) => {
            const contours = other.geometry.slice(fill.start, fill.start + fill.count).map((g) => g.points)
            const b = geometryBounds(hatch(contours, 0.2, 45, fill.rule).map((points) => ({ pen: 1, points })))!
            expect(b.x).toBeGreaterThanOrEqual((63 + k) * 2 - 1e-9)
            expect(b.x + b.w).toBeLessThanOrEqual((63 + k) * 2 + 1 + 1e-9)
        })
    })
})

describe('parseSvg curves of a small drawing', () => {
    // The largest distance of the circle's polyline (points and segment middles) from the true circle, in mm.
    function circleError(points: number[], cx: number, cy: number, r: number): number {
        let worst = 0
        for (let i = 0; i + 3 < points.length; i += 2) {
            const mx = (points[i] + points[i + 2]) / 2
            const my = (points[i + 1] + points[i + 3]) / 2
            worst = Math.max(
                worst,
                Math.abs(Math.hypot(points[i] - cx, points[i + 1] - cy) - r),
                Math.abs(Math.hypot(mx - cx, my - cy) - r)
            )
        }
        return worst
    }

    it('keeps an icon circle within 0.05 mm when it is scaled up', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" stroke="#000"/></svg>'
        )
        const r = (12 * 25.4) / 96
        const error = circleError(d.layers[0].geometry[0].points, r, r, r)
        // Fitted to 180 mm, and at Scale 1000 % (about 63.5 mm).
        for (const scale of [180 / bounds(d).w, 10]) expect(error * scale).toBeLessThanOrEqual(0.05)
    })

    it('flattens a drawing larger than A3 at 0.05 mm, not coarser', () => {
        const d = parseSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1000mm" height="1000mm" viewBox="0 0 1000 1000"><circle cx="500" cy="500" r="500" stroke="#000"/></svg>'
        )
        const { points } = d.layers[0].geometry[0]
        expect(points).toHaveLength(2 * 378)
    })

    it('refines a tiny circle to at most 8 times the points', () => {
        // At the plain tolerance each of the four curves of this circle is one line: 5 points.
        const d = parseSvg(mmDoc('<circle cx="1" cy="1" r="0.0005" stroke="#000"/>'))
        expect(d.layers[0].geometry[0].points.length / 2).toBeLessThanOrEqual(8 * 5)
    })

    it('keeps the first result when the finer curves would pass the point budget', () => {
        // 20,000 loops in a drawing under 6 mm: 16 points each at the plain tolerance, 128 at the finer one.
        const d = parseSvg(mmDoc(`<path d="M0 0${' C 4 6 -4 6 0 0'.repeat(20_000)}" stroke="#000"/>`))
        expect(d.layers[0].geometry[0].points).toHaveLength(2 * (20_000 * 16 + 1))
        expect(d.warnings).toEqual([])
    }, 60_000)
})

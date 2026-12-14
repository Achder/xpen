import { expect, test } from 'vitest'
import { DEFAULT_PEN, lineArtSvg, sanitizePen } from '../src/line-art-svg'

test('mm document with one Inkscape layer per pen, in pen order', () => {
    const svg = lineArtSvg(
        [
            { pen: 2, points: [0, 0, 10, 0] },
            { pen: 1, points: [1.23456, 2, 3, 4] },
            { pen: 1, points: [5, 5] },
        ],
        { w: 210, h: 297 }
    )
    expect(svg).toContain('xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"')
    expect(svg).toContain('width="210mm" height="297mm" viewBox="0 0 210 297"')
    expect(svg.indexOf('inkscape:label="Pen 1"')).toBeLessThan(svg.indexOf('inkscape:label="Pen 2"'))
    expect(svg).toContain(
        '<g id="pen-1" inkscape:groupmode="layer" inkscape:label="Pen 1" fill="none" stroke="#1d1d1f" stroke-width="0.3" stroke-linecap="round" stroke-linejoin="round">'
    )
    expect(svg).toContain('<polyline points="1.235,2 3,4"/>')
    expect(svg).toContain('<circle cx="5" cy="5" r="0.15" fill="#1d1d1f" stroke="none"/>')
})

test('empty geometry gives an empty document', () => {
    expect(lineArtSvg([], { w: 100, h: 100 })).not.toContain('<g')
})

test('with pens, each pen layer strokes in its pen color and width; dots fill in it at half the width', () => {
    const red = { color: '#ff0000', widthMm: 0.5 }
    const svg = lineArtSvg(
        [
            { pen: 2, points: [0, 0, 10, 0] },
            { pen: 2, points: [5, 5] },
            { pen: 1, points: [1, 2, 3, 4] },
            { pen: 9, points: [1, 2, 3, 4] },
        ],
        { w: 210, h: 297 },
        { pens: [{ color: '#00ff00', widthMm: 0.2 }, red] }
    )
    expect(svg).toContain(
        '<g id="pen-2" inkscape:groupmode="layer" inkscape:label="Pen 2" fill="none" stroke="#ff0000" stroke-width="0.5"'
    )
    expect(svg).toContain('<circle cx="5" cy="5" r="0.25" fill="#ff0000" stroke="none"/>')
    expect(svg).toContain(
        '<g id="pen-1" inkscape:groupmode="layer" inkscape:label="Pen 1" fill="none" stroke="#00ff00" stroke-width="0.2"'
    )
    // A pen the set does not have draws in the default pen.
    expect(svg).toContain(
        '<g id="pen-9" inkscape:groupmode="layer" inkscape:label="Pen 9" fill="none" stroke="#000000" stroke-width="0.3"'
    )
})

test('pen colors are escaped in attribute values', () => {
    const evil = { color: '#000" onload="x<&>', widthMm: 0.3 }
    const svg = lineArtSvg(
        [
            { pen: 1, points: [0, 0, 1, 1] },
            { pen: 1, points: [5, 5] },
        ],
        { w: 10, h: 10 },
        { pens: [evil] }
    )
    expect(svg).not.toContain('onload="x')
    expect(svg).toContain('stroke="#000&quot; onload=&quot;x&lt;&amp;&gt;"')
    expect(svg).toContain('fill="#000&quot; onload=&quot;x&lt;&amp;&gt;"')
})

test('sanitizePen keeps a #rrggbb color with a positive width, else the default pen', () => {
    expect(sanitizePen({ color: '#FFaa00', widthMm: 0.5 })).toEqual({ color: '#FFaa00', widthMm: 0.5 })
    for (const bad of [
        { color: '#000" onload="x', widthMm: 0.3 },
        { color: 'red', widthMm: 0.3 },
        { color: '#000000', widthMm: 0 },
        { color: '#000000', widthMm: NaN },
        { color: '#000000', widthMm: '1' },
        null,
        undefined,
    ])
        expect(sanitizePen(bad)).toEqual(DEFAULT_PEN)
})

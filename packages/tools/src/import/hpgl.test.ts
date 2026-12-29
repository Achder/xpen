import { describe, expect, it } from 'vitest'
import { ImportError } from './drawing'
import { parseHpgl } from './hpgl'

describe('parseHpgl', () => {
    it('splits pens into layers, converts plotter units to mm and makes a dot for a bare PD', () => {
        const d = parseHpgl('IN;SP1;PU0,0;PD400,0,400,400;PU;SP2;PA800,800;PD;')
        expect(d.format).toBe('hpgl')
        expect(d.warnings).toEqual([])
        expect(d.layers.map((l) => [l.id, l.name])).toEqual([
            ['layer-1', 'Pen 1'],
            ['layer-2', 'Pen 2'],
        ])
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 10, 0, 10, -10] }])
        expect(d.layers[1].geometry).toEqual([{ pen: 1, points: [20, -20] }])
    })

    it('moves relative after PR', () => {
        const d = parseHpgl('IN;PU100,100;PR;PD40,0,0,40;')
        expect(d.layers).toHaveLength(1)
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [2.5, -2.5, 3.5, -2.5, 3.5, -3.5] }])
    })

    it('parses commands without semicolons', () => {
        const d = parseHpgl('INPU0,0PD40,40')
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, -1] }])
    })

    it('accepts whitespace-separated parameters', () => {
        const d = parseHpgl('IN; PU 0 0; PD 40 0 , 40 40;')
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, 0, 1, -1] }])
    })

    it('lists ignored commands once, in first-seen order', () => {
        const d = parseHpgl('IN;VS10;LT1;VS5;PD40,0;')
        expect(d.warnings).toEqual(['Ignored HPGL commands: VS, LT.'])
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, 0] }])
    })

    it('skips LB label text up to the terminator', () => {
        const d = parseHpgl('IN;LBPD SP PA text\x03;PU0,0;PD40,0;')
        expect(d.warnings).toEqual(['Ignored HPGL commands: LB.'])
        expect(d.layers.map((l) => l.name)).toEqual(['Pen 1'])
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, 0] }])
    })

    it('draws nothing after SP0', () => {
        const d = parseHpgl('IN;SP1;PD40,0;SP0;PD80,0;')
        expect(d.layers).toHaveLength(1)
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, 0] }])
    })

    it('returns no layers and a warning when recognised commands draw nothing', () => {
        const d = parseHpgl('IN;SP1;PU400,400;SP0;')
        expect(d.layers).toEqual([])
        expect(d.warnings).toEqual(['No drawable shapes found.'])
    })

    it('caps the ignored-commands warning at eight mnemonics', () => {
        const d = parseHpgl('IN;AA;BB;CC;DD;EE;FF;GG;HH;JJ;KK;MM;AA;PD40,0;')
        expect(d.warnings).toEqual(['Ignored HPGL commands: AA, BB, CC, DD, EE, FF, GG, HH and 3 more.'])
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, 0] }])
    })

    it('still parses a file with ESC device-control sequences, tabs, newlines and a label', () => {
        const d = parseHpgl('\x1b.B\x1b.(\r\nIN;\tSP1;\nPU0,0;PD40,0;LBhello\x03;')
        expect(d.layers.map((l) => l.name)).toEqual(['Pen 1'])
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [0, 0, 1, 0] }])
    })

    it('rejects pseudo-random binary bytes', () => {
        let state = 0x12345678
        const bytes = new Uint8Array(4096)
        for (let i = 0; i < bytes.length; i++) {
            state = (Math.imul(state, 1103515245) + 12345) >>> 0
            bytes[i] = state >>> 24
        }
        const text = new TextDecoder('latin1').decode(bytes)
        expect(() => parseHpgl(text)).toThrow(ImportError)
        expect(() => parseHpgl(text)).toThrow('This file is not readable HPGL.')
    })

    it('rejects a PNG renamed to .plt', () => {
        const png =
            '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x01\x00\x00\x00\x01\x00\x08\x06\x00\x00\x00\x5c\x72\xa8\x66' +
            '\x00\x00\x00\x04sBIT\x08\x08\x08\x08\x7c\x08\x64\x88\x00\x00\x00\x09pHYsPDPUSP'
        expect(() => parseHpgl(png)).toThrow(ImportError)
        expect(() => parseHpgl(png)).toThrow('This file is not readable HPGL.')
    })

    it('throws a readable ImportError for binary bytes and empty text', () => {
        for (const text of ['\x00\x01\x02\xff', '']) {
            expect(() => parseHpgl(text)).toThrow(ImportError)
            expect(() => parseHpgl(text)).toThrow('This file is not readable HPGL.')
        }
    })

    // Two of these in one direction add up to Infinity.
    const huge = '9'.repeat(308)
    const overflow = `PR;PD${huge},${huge},${huge},${huge};`

    it.each([
        ['a coordinate over the bound', 'PD50000000000,0;'],
        ['a relative move that overflows', overflow],
        ['a number too long to be finite', `PD${'9'.repeat(400)},0;`],
    ])('skips a stroke with a coordinate out of range: %s', (_, bad) => {
        const d = parseHpgl(`IN;SP1;PU0,0;PD400,0;PU;${bad}PU;PA800,800;PD1200,800;`)
        expect(d.layers[0].geometry).toEqual([
            { pen: 1, points: [0, 0, 10, 0] },
            { pen: 1, points: [20, -20, 30, -20] },
        ])
        expect(d.warnings).toEqual(['1 HPGL stroke(s) with coordinates out of range skipped.'])
    })

    it('draws again after PA', () => {
        // The dot after the overflow is still relative, so its position is unknown.
        const d = parseHpgl(`IN;SP1;${overflow}PU;PD;PU;PA40,40;PD80,40;`)
        expect(d.layers[0].geometry).toEqual([{ pen: 1, points: [1, -1, 2, -1] }])
        expect(d.warnings).toEqual(['2 HPGL stroke(s) with coordinates out of range skipped.'])
    })
})

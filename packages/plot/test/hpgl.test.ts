import { describe, expect, it } from 'vitest'
import type { Capabilities } from '@xpen/api-client/types'
import {
    getEncoder,
    hpglEncoder,
    InvalidGeometryError,
    registerEncoder,
    UnknownLanguageError,
    type Encoder,
} from '../src/encoders'

function caps(over: Partial<Capabilities> = {}): Capabilities {
    return { penSelect: false, speed: false, force: false, dots: false, queryPosition: false, ...over }
}

const rect = [0, 0, 1000, 0, 1000, 500, 0, 500, 0, 0]

describe('hpgl encoder', () => {
    it('encodes_rectangle_golden', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: rect }], { capabilities: caps({ penSelect: true }) })
        expect(out).toBe('IN;SP1;PU0,0;PD1000,0,1000,500,0,500,0,0;PU;SP0;')
    })

    it('emits_speed_when_supported', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: rect }], {
            capabilities: caps({ penSelect: true, speed: true }),
            speed: 12.5,
        })
        expect(out).toContain('SP1;VS12.5;PU')
    })

    it('formats speed without trailing zeros', () => {
        const enc = (speed: number) =>
            hpglEncoder.encode([{ pen: 1, points: rect }], {
                capabilities: caps({ penSelect: true, speed: true }),
                speed,
            })
        expect(enc(40)).toContain('VS40;')
    })

    it('emits speed once after IN without penSelect', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: rect }], { capabilities: caps({ speed: true }), speed: 10 })
        expect(out).toBe('IN;VS10;PU0,0;PD1000,0,1000,500,0,500,0,0;PU;')
    })

    it('omits_sp_without_pen_select', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: rect }], { capabilities: caps({ penSelect: false }) })
        expect(out).not.toContain('SP')
        expect(out.endsWith('PU;')).toBe(true)
        expect(out).toBe('IN;PU0,0;PD1000,0,1000,500,0,500,0,0;PU;')
    })

    it('encodes_dot', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: [100, 200] }], { capabilities: caps({ penSelect: true }) })
        expect(out).toBe('IN;SP1;PU100,200;PD;PU;PU;SP0;')
    })

    it('splits_long_pd_commands', () => {
        const points: number[] = []
        for (let i = 0; i < 70; i++) points.push(i, i)
        const out = hpglEncoder.encode([{ pen: 1, points }], { capabilities: caps() })
        const pds = out.split(';').filter((c) => c.startsWith('PD'))
        expect(pds).toHaveLength(3)
        expect(pds.map((c) => c.slice(2).split(',').length / 2)).toEqual([32, 32, 5])
    })

    it('rounds_and_drops_duplicate_points', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: [0, 0, 0.4, 0.4, 10.6, 0] }], { capabilities: caps() })
        expect(out).toContain('PU0,0;PD11,0;')
    })

    it('emits collapsed polyline as dot', () => {
        const out = hpglEncoder.encode([{ pen: 1, points: [5, 5, 5.2, 4.9] }], { capabilities: caps() })
        expect(out).toBe('IN;PU5,5;PD;PU;PU;')
    })

    it('rejects_non_finite_coordinates', () => {
        const geo = [
            { pen: 1, points: [0, 0, 1, 1] },
            { pen: 1, points: [0, 0, NaN, 1] },
        ]
        expect(() => hpglEncoder.encode(geo, { capabilities: caps() })).toThrow(InvalidGeometryError)
        expect(() => hpglEncoder.encode(geo, { capabilities: caps() })).toThrow(/polyline 1 has a non-finite/)
    })

    it('rejects_bad_speed', () => {
        const enc = (speed: number) => () =>
            hpglEncoder.encode([{ pen: 1, points: rect }], { capabilities: caps({ speed: true }), speed })
        expect(enc(NaN)).toThrow(RangeError)
        expect(enc(Infinity)).toThrow(RangeError)
        expect(enc(0)).toThrow(RangeError)
        expect(enc(-1)).toThrow(RangeError)
    })

    it('rejects_bad_pen', () => {
        for (const pen of [1.5, 0, -1, NaN]) {
            expect(() =>
                hpglEncoder.encode([{ pen, points: rect }], { capabilities: caps({ penSelect: true }) })
            ).toThrow(InvalidGeometryError)
        }
    })

    it('pen_change_emits_sp', () => {
        const out = hpglEncoder.encode(
            [
                { pen: 1, points: [0, 0, 1, 1] },
                { pen: 2, points: [2, 2, 3, 3] },
            ],
            { capabilities: caps({ penSelect: true }) }
        )
        expect(out).toBe('IN;SP1;PU0,0;PD1,1;SP2;PU2,2;PD3,3;PU;SP0;')
    })
})

describe('encoder registry', () => {
    it('unknown_language_throws', () => {
        expect(() => getEncoder('gcode')).toThrow(UnknownLanguageError)
        expect(new UnknownLanguageError('x').name).toBe('UnknownLanguageError')
        expect(new InvalidGeometryError('x').name).toBe('InvalidGeometryError')
    })

    it('has hpgl registered and replaces by language', () => {
        expect(getEncoder('hpgl')).toBe(hpglEncoder)
        const fake: Encoder = { language: 'fake', encode: () => 'a' }
        const fake2: Encoder = { language: 'fake', encode: () => 'b' }
        registerEncoder(fake)
        registerEncoder(fake2)
        expect(getEncoder('fake')).toBe(fake2)
    })
})

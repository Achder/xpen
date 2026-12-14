import { describe, expect, it } from 'vitest'
import data from './hershey.json'
import { HERSHEY_FONTS, hersheyText } from './hershey'

describe('hersheyText', () => {
    it('can draw every listed font', () => {
        expect(HERSHEY_FONTS.length).toBeGreaterThanOrEqual(12)
        for (const f of HERSHEY_FONTS) expect(hersheyText(f.value, 'Ag', 0, 0, 32, 0).lines.length).toBeGreaterThan(0)
    })

    it('returns the advance width, and tracking adds space between glyphs only', () => {
        const plain = hersheyText('futural', 'AB', 0, 0, 32, 0)
        const tracked = hersheyText('futural', 'AB', 0, 0, 32, 0, 0.5)
        expect(tracked.width - plain.width).toBeCloseTo(16)
        expect(hersheyText('futural', 'A', 0, 0, 32, 0, 0.5).width).toBe(hersheyText('futural', 'A', 0, 0, 32, 0).width)
    })

    it("draws futural 'A' as three centered strokes at size 32", () => {
        const { lines, skipped } = hersheyText('futural', 'A', 0, 0, 32, 0)
        const expected = [
            [0, -10.5, -8, 10.5],
            [0, -10.5, 8, 10.5],
            [-5, 3.5, 5, 3.5],
        ]
        expect(skipped).toEqual([])
        expect(lines).toHaveLength(3)
        lines.forEach((l, i) => {
            expect(l).toHaveLength(4)
            l.forEach((v, j) => expect(v).toBeCloseTo(expected[i][j], 9))
        })
    })

    it('centers the whole run, a space advancing 16 units', () => {
        const oB = (data.futural.chars['B'.charCodeAt(0) - 33] as { o: number }).o
        const unit = 1
        const { lines } = hersheyText('futural', 'A B', 0, 0, 32, 0)
        const minX = Math.min(...lines.flatMap((l) => l.filter((_, i) => i % 2 === 0)))
        // 'A' has points at its left edge x = 1 (glyph x runs 0..18, A's strokes start at 1)
        expect(minX).toBeCloseTo((-(18 + 16 + 2 * oB) / 2 + 1) * unit, 9)
    })

    it('skips unknown characters and names them', () => {
        const { lines, skipped } = hersheyText('futural', 'Aé', 0, 0, 32, 0)
        expect(skipped).toEqual(['é'])
        const same = hersheyText('futural', 'A', 0, 0, 32, 0)
        expect(lines).toEqual(same.lines)
    })

    it('rotates about (x, y)', () => {
        const { lines } = hersheyText('futural', 'A', 10, 20, 32, 90)
        // the apex (0,-10.5) relative to the center rotates clockwise by 90deg to (10.5, 0)
        expect(lines[0][0]).toBeCloseTo(10 + 10.5, 9)
        expect(lines[0][1]).toBeCloseTo(20, 9)
    })
})

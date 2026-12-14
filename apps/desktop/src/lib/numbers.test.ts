import { expect, test } from 'vitest'
import { formatDuration, formatKb, parseMm } from './numbers'

test.each([
    ['196,5', 196.5],
    [' 35 ', 35],
    ['35mm', 35],
    ['35 mm', 35],
    ['-2,5', -2.5],
    ['0.25', 0.25],
])('parseMm(%j) = %d', (t, v) => expect(parseMm(t)).toBe(v))

test.each(['', '  ', 'abc', '1.2.3', '1,234.5', '--1', '1e3', 'Infinity', 'mm'])('parseMm(%j) = null', (t) =>
    expect(parseMm(t)).toBeNull()
)

test.each([
    [0, '~0 s'],
    [0.2, '~1 s'],
    [59, '~59 s'],
    [59.5, '~60 s'],
    [60, '~1 min'],
    [61, '~2 min'],
    [600, '~10 min'],
])('formatDuration(%d) = %s', (s, out) => expect(formatDuration(s)).toBe(out))

test.each([
    [0, '0.0'],
    [1024, '1.0'],
    [1536, '1.5'],
    [1000, '1.0'],
])('formatKb(%d) = %s', (bytes, text) => expect(formatKb(bytes)).toBe(text))

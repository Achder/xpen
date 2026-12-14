import Color from 'colorjs.io'
import type { LinearGradient, Size } from '@xpen/vector/types'
import { gradientLine } from '../paint'

const hexOf = (c: Color) => c.toString({ format: 'hex', collapse: false })

export function mixN(colors: readonly string[], t: number, space: string): string {
    const n = colors.length
    if (n === 0) {
        throw new Error('mixN requires at least one colour')
    }

    // Single-colour edge case
    if (n === 1) {
        return hexOf(new Color(colors[0]).to('srgb'))
    }

    // Clamp and locate segment
    const clampedT = Math.min(1, Math.max(0, t))
    const segmentLen = 1 / (n - 1)
    const segmentIndex = Math.min(n - 2, Math.floor(clampedT / segmentLen))
    const localT = (clampedT - segmentIndex * segmentLen) / segmentLen

    // Blend within the located segment
    return hexOf(new Color(colors[segmentIndex]).mix(colors[segmentIndex + 1], localT, { space, outputSpace: 'srgb' }))
}

const rampSize = 512
const rampCache = new Map<string, string[]>()

// Returns a lookup `t (0..1) -> hex color`. Mixing is slow, so the lookup table is only
// rebuilt when the inputs change.
export function colorRamp(colors: readonly string[], space: string): (t: number) => string {
    const key = `${space}|${colors.join('|')}`

    let lut = rampCache.get(key)
    if (!lut) {
        lut = Array.from({ length: rampSize }, (_, idx) => mixN(colors, idx / (rampSize - 1), space))

        // color pickers create a new key on every input, so keep the cache small
        if (rampCache.size >= 8) {
            rampCache.clear()
        }
        rampCache.set(key, lut)
    }

    const colorsLut = lut
    return (t) => colorsLut[Math.round(Math.min(1, Math.max(0, t)) * (rampSize - 1))]
}

// Background gradient for a `size` box with `stops` colors mixed in hwb.
export function linearGradient(size: Size, angle: number, colors: readonly string[], stops: number): LinearGradient {
    return {
        ...gradientLine(size, angle),
        stops: Array.from({ length: stops }, (_, idx) => {
            const t = idx / stops
            return { offset: t, color: mixN(colors, t, 'hwb') }
        }),
    }
}

export const COLOR_SPACES: readonly { value: string; label: string }[] = [
    { value: 'lch', label: 'LCH' },
    { value: 'acescc', label: 'ACEScc' },
    { value: 'a98rgb', label: 'Adobe 98 RGB' },
    { value: 'hpluv', label: 'HPLuv' },
    { value: 'hsl', label: 'HSL' },
    { value: 'hsluv', label: 'HSLuv' },
    { value: 'hwb', label: 'HWB' },
    { value: 'ictcp', label: 'ICtCp' },
    { value: 'jzczhz', label: 'JzCzHz' },
    { value: 'lab', label: 'LAB' },
    { value: 'oklch', label: 'Oklch' },
    { value: 'p3', label: 'P3' },
    { value: 'prophoto', label: 'ProPhoto' },
    { value: 'rec2020', label: 'REC.2020' },
    { value: 'rec2100hlg', label: 'REC.2100-HLG' },
    { value: 'rec2100pq', label: 'REC.2100-PQ' },
]

export function colorParams(defaultSpace: string) {
    return {
        colorSpace: {
            kind: 'select',
            label: 'Color Space',
            section: 'Color',
            only: 'color',
            options: COLOR_SPACES,
            default: defaultSpace,
            hint: 'The color space gradients blend in. Each one gives different in-between colors.',
        },
    } as const
}

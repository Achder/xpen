/// <reference path="../types/opentype.d.ts" />
/// <reference path="../assets.d.ts" />
import bebasNeue from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff?inline'
import calSans from '@fontsource/cal-sans/files/cal-sans-latin-400-normal.woff?inline'
import caveat from '@fontsource/caveat/files/caveat-latin-700-normal.woff?inline'
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff?inline'
import rowdies from '@fontsource/rowdies/files/rowdies-latin-700-normal.woff?inline'
import abrilFatface from '@fontsource/abril-fatface/files/abril-fatface-latin-400-normal.woff?inline'
import alfaSlabOne from '@fontsource/alfa-slab-one/files/alfa-slab-one-latin-400-normal.woff?inline'
import bungee from '@fontsource/bungee/files/bungee-latin-400-normal.woff?inline'
import bungeeShade from '@fontsource/bungee-shade/files/bungee-shade-latin-400-normal.woff?inline'
import cinzel from '@fontsource/cinzel/files/cinzel-latin-700-normal.woff?inline'
import limelight from '@fontsource/limelight/files/limelight-latin-400-normal.woff?inline'
import lobster from '@fontsource/lobster/files/lobster-latin-400-normal.woff?inline'
import majorMono from '@fontsource/major-mono-display/files/major-mono-display-latin-400-normal.woff?inline'
import monoton from '@fontsource/monoton/files/monoton-latin-400-normal.woff?inline'
import permanentMarker from '@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff?inline'
import playfair from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff?inline'
import pressStart from '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff?inline'
import shrikhand from '@fontsource/shrikhand/files/shrikhand-latin-400-normal.woff?inline'
import specialElite from '@fontsource/special-elite/files/special-elite-latin-400-normal.woff?inline'
import sacramento from '@fontsource/sacramento/files/sacramento-latin-400-normal.woff?inline'
import unifraktur from '@fontsource/unifrakturmaguntia/files/unifrakturmaguntia-latin-400-normal.woff?inline'
import yellowtail from '@fontsource/yellowtail/files/yellowtail-latin-400-normal.woff?inline'
import { parse, type Font } from 'opentype.js'

/** Outline fonts, shared by Wordy and Text. */
export const OUTLINE_FONTS = [
    { value: 'cal-sans', label: 'Cal Sans', src: calSans },
    { value: 'bebas-neue', label: 'Bebas Neue', src: bebasNeue },
    { value: 'pacifico', label: 'Pacifico', src: pacifico },
    { value: 'caveat', label: 'Caveat', src: caveat },
    { value: 'rowdies', label: 'Rowdies', src: rowdies },
    { value: 'abril-fatface', label: 'Abril Fatface', src: abrilFatface },
    { value: 'alfa-slab-one', label: 'Alfa Slab One', src: alfaSlabOne },
    { value: 'bungee', label: 'Bungee', src: bungee },
    { value: 'bungee-shade', label: 'Bungee Shade', src: bungeeShade },
    { value: 'cinzel', label: 'Cinzel', src: cinzel },
    { value: 'limelight', label: 'Limelight', src: limelight },
    { value: 'lobster', label: 'Lobster', src: lobster },
    { value: 'major-mono-display', label: 'Major Mono Display', src: majorMono },
    { value: 'monoton', label: 'Monoton', src: monoton },
    { value: 'permanent-marker', label: 'Permanent Marker', src: permanentMarker },
    { value: 'playfair-display', label: 'Playfair Display', src: playfair },
    { value: 'press-start-2p', label: 'Press Start 2P', src: pressStart },
    { value: 'sacramento', label: 'Sacramento', src: sacramento },
    { value: 'shrikhand', label: 'Shrikhand', src: shrikhand },
    { value: 'special-elite', label: 'Special Elite', src: specialElite },
    { value: 'unifrakturmaguntia', label: 'UnifrakturMaguntia', src: unifraktur },
    { value: 'yellowtail', label: 'Yellowtail', src: yellowtail },
] as const

const cache = new Map<string, Font>()

function decodeDataUrl(url: string): ArrayBuffer {
    const binary = atob(url.slice(url.indexOf(',') + 1))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes.buffer
}

export function getFont(value: string): Font {
    const cached = cache.get(value)
    if (cached) return cached
    const entry = OUTLINE_FONTS.find((f) => f.value === value)
    if (!entry) throw new Error(`Unknown font: ${value}`)
    const font = parse(decodeDataUrl(entry.src))
    cache.set(value, font)
    return font
}

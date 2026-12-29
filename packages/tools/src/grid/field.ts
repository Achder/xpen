import { simplex3 } from '../noise'

// Pattern displacement of the grid points. Used by the grid workers for the live
// view and directly on the main thread for the svg export.

export type GridNoise = {
    pattern?: string
    patternStretch?: number
    waveVariation?: number
    variationScale?: number
    waveDetail?: number
    waveDetailLayers?: number
    waveDetailFrequency?: number
    waveDetailPersistence?: number
    xShapes: number
    yShapes: number
    noiseFreq: number
    lacunarity: number
    gain: number
    time: number
    seed: number
    octaves: number
}

// octaves whose summed amplitude is below this move points by less than 0.1 px
const minAmplitude = 1e-4

/** The octaves that count: the ones left out move a point by less than `minAmp` together (in field units). */
export function usefulOctaves({ octaves, gain }: GridNoise, minAmp = minAmplitude) {
    let count = 0
    let amp = 0.5
    while (count < octaves && (gain >= 1 || amp / (1 - gain) >= minAmp)) {
        count++
        amp *= gain
    }
    return count
}

// Displacement (dx, dy) of every point in rows [rowStart, rowEnd), row by row.
// The default noise pattern retains the former grid shader field.
export function computeDisplacement(
    noise: GridNoise,
    rowStart: number,
    rowEnd: number,
    octaves = usefulOctaves(noise)
) {
    const { xShapes, yShapes, noiseFreq, lacunarity, gain, time, seed } = noise
    const { pattern = 'noise', patternStretch = 1, waveVariation = 0, variationScale = 1.5 } = noise
    const { waveDetail = 0, waveDetailLayers = 3, waveDetailFrequency = 2, waveDetailPersistence = 0.5 } = noise
    // Fade unresolved layers before the sampling limit instead of drawing jagged aliases. Each
    // layer keeps its own amplitude: adding a layer never rescales the base wave or earlier layers.
    const detail: { frequency: number; amplitude: number }[] = []
    if (pattern === 'waves' && waveDetail > 0) {
        const limit =
            Math.min(
                xShapes > 1 ? xShapes * patternStretch : Infinity,
                yShapes > 1 ? yShapes / patternStretch : Infinity
            ) / 2
        let frequency = noiseFreq * waveDetailFrequency
        let amplitude = (0.25 * waveDetail) / 100
        for (let layer = 0; layer < waveDetailLayers && amplitude > 0; layer++) {
            const fade = Math.max(0, Math.min(1, 2 - (2 * frequency) / limit))
            if (fade === 0) break
            detail.push({ frequency, amplitude: amplitude * fade })
            frequency *= waveDetailFrequency
            amplitude *= waveDetailPersistence
        }
    }
    const variation = waveVariation / 100
    const out = new Float32Array((rowEnd - rowStart) * xShapes * 2)

    let k = 0
    for (let y = rowStart; y < rowEnd; y++) {
        const v = patternStretch === 1 ? y / yShapes : 0.5 + (y / yShapes - 0.5) * patternStretch
        for (let x = 0; x < xShapes; x++) {
            const u = patternStretch === 1 ? x / xShapes : 0.5 + (x / xShapes - 0.5) / patternStretch
            if (pattern === 'waves') {
                let dx = 0.5 * Math.sin(2 * Math.PI * (v * noiseFreq + time))
                let dy = 0.5 * Math.sin(2 * Math.PI * (u * noiseFreq + time))
                if (variation > 0) {
                    // A fixed spatial field bends the phase and changes the strength locally. It does not
                    // depend on sampling density or render order, so sliders and export keep the same pattern.
                    const nx = Math.max(
                        -1,
                        Math.min(1, simplex3(u * variationScale + seed * 37, v * variationScale, seed * 11))
                    )
                    const ny = Math.max(
                        -1,
                        Math.min(
                            1,
                            simplex3(u * variationScale + seed * 37 + 1000, v * variationScale + 1000, seed * 11)
                        )
                    )
                    dx =
                        0.5 *
                        (1 - 0.3 * variation + 0.3 * variation * nx) *
                        Math.sin(2 * Math.PI * (v * noiseFreq + time + 0.65 * variation * nx))
                    dy =
                        0.5 *
                        (1 - 0.3 * variation + 0.3 * variation * ny) *
                        Math.sin(2 * Math.PI * (u * noiseFreq + time + 0.65 * variation * ny))
                }
                for (let layer = 0; layer < detail.length; layer++) {
                    const { frequency, amplitude } = detail[layer]
                    const sx = u * frequency + seed * 37 + layer * 17
                    const sy = v * frequency
                    dx += amplitude * simplex3(sx + 19.1, sy + 53.7, time + seed * 11)
                    dy += amplitude * simplex3(sx + 1019.1, sy + 1053.7, time + seed * 11)
                }
                out[k++] = dx
                out[k++] = dy
                continue
            }
            if (pattern === 'rings') {
                const px = u - 0.5
                const py = v - 0.5
                const radius = Math.hypot(px, py)
                // Fade at the center so changing phase never creates a singularity there.
                const strength =
                    radius === 0
                        ? 0
                        : (0.5 * Math.sin(2 * Math.PI * (radius * noiseFreq + time)) * Math.min(1, radius * 2)) / radius
                out[k++] = px * strength
                out[k++] = py * strength
                continue
            }
            let dx = 0
            let dy = 0
            let freq = noiseFreq
            let amp = 0.5

            for (let o = 0; o < octaves; o++) {
                dx += amp * simplex3(u * freq + seed, v * freq + seed, time)
                dy += amp * simplex3(u * freq + 1000 + seed, v * freq + 1000 + seed, time)
                freq *= lacunarity
                amp *= gain
            }

            out[k++] = dx
            out[k++] = dy
        }
    }

    return out
}

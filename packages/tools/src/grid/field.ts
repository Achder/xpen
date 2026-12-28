// octaves whose summed amplitude is below this move points by less than 0.1 px
const minAmplitude = 1e-4

/** The octaves that count: the ones left out move a point by less than `minAmp` together (in field units). */
export function usefulOctaves({ octaves, gain }: { octaves: number; gain: number }, minAmp = minAmplitude) {
    let count = 0
    let amp = 0.5
    while (count < octaves && (gain >= 1 || amp / (1 - gain) >= minAmp)) {
        count++
        amp *= gain
    }
    return count
}

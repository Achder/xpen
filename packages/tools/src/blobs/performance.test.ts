import { mkdirSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { defaultParams } from '../params'
import { blobsData, blobsTool } from './blobs'

// Opt in: BLOBS_BENCH=1 pnpm --filter @xpen/tools test src/blobs/performance.test.ts
// Run in a fresh process for each revision. Never enforce wall-clock thresholds in CI.
it.skipIf(process.env.BLOBS_BENCH !== '1')('measures generation and density edits', { timeout: 180_000 }, () => {
    const frame = { w: 180, h: 267 }
    const results = []
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
    type Params = Parameters<typeof blobsData>[0]
    const defaults = defaultParams(blobsTool.params) as Params
    const cases: Partial<Params>[] = [{}, { gravity: true, count: 250 }, { density: 16 }]
    for (const over of cases) {
        const generation: number[] = []
        const redraw: number[] = []
        const counts: number[] = []
        // First pass warms the JIT. Each measured seed forces a new simulation.
        for (let run = 0; run < 6; run++) {
            const p = { ...defaults, ...over, seed: 0.37 + run * 0.01 }
            const start = performance.now()
            const data = blobsData(p, frame)
            const elapsed = performance.now() - start
            const warm = performance.now()
            blobsData({ ...p, density: p.density === 16 ? 15 : 8 }, frame)
            const edited = performance.now() - warm
            if (run > 0) {
                generation.push(elapsed)
                redraw.push(edited)
                counts.push(data.outlines.ends.length)
            }
        }
        results.push({
            params: over,
            generationMs: median(generation),
            densityEditMs: median(redraw),
            generation,
            redraw,
            counts,
        })
    }
    const directory = new URL('../../../../.ai/', import.meta.url)
    mkdirSync(directory, { recursive: true })
    writeFileSync(
        new URL('blobs-benchmark.json', directory),
        JSON.stringify({ frame, samples: 5, results }, null, 2) + '\n'
    )
})

import { createHash } from 'node:crypto'
import type { Geometry } from '@xpen/vector/geometry'
import { describe, expect, it } from 'vitest'
import { tools } from './registry'
import { variantsOf } from './test-variants'

/**
 * Golden hashes of the full-quality line art (`await prepare` -> `lineArt`) of every tool except import, for the
 * default and dense params and two frames. A changed hash means the plot output changed for those params.
 *
 * To regenerate (only when a change of the plot output is intended): run
 * `GOLDEN_PRINT=1 mise exec -- pnpm --filter @xpen/tools test golden`, then paste the printed object over `GOLDEN`.
 */
const GOLDEN: Record<string, string> = {
    'grid default 180x267': 'c9a1509cff8ef347',
    'grid default 267x180': 'a82f55136e5a9e55',
    'swirly default 180x267': 'a24d7c86206646df',
    'swirly default 267x180': '33d6f59cc19692a6',
    'squaddle default 180x267': '8b53c03a65b0c163',
    'squaddle default 267x180': '89eeb5b841045ab4',
    'wordy default 180x267': 'e943b7ac060e5e52',
    'wordy default 267x180': 'f42ebadff0c6950d',
    'text default 180x267': '6cdc9b92aab316ac',
    'text default 267x180': '5583b78bcf4ccd53',
    'waves default 180x267': '8becbaf645233e69',
    'waves default 267x180': '90eabdfbc1cc009a',
    'waves dense 180x267': '9396c4d0c537ba35',
    'waves dense 267x180': 'efa0cfdd70406525',
    'knot default 180x267': 'bb22a930d6c47ade',
    'knot default 267x180': '5ce7de5ba64a65f6',
    'knot dense 180x267': '6bbac2e994f4b461',
    'knot dense 267x180': '97482d2cdabd5855',
    'displace default 180x267': '28667796fcab2bab',
    'displace default 267x180': '0796ac908a7cbc15',
    'displace dense 180x267': 'ab150abc4d00bb53',
    'displace dense 267x180': '02b10a7994b7cd1a',
    'fabric default 180x267': '63afeb99722fb63f',
    'fabric default 267x180': 'b31b6a7c13923953',
    'fabric dense 180x267': 'af785cc451a3e4cd',
    'fabric dense 267x180': '8bfebd49ea5c56e7',
    'orb default 180x267': '2725488a52262bed',
    'orb default 267x180': '63bea00a65e49692',
    'orb dense 180x267': '24fbfb066af25f8e',
    'orb dense 267x180': '90379e33a4893509',
    'twist default 180x267': '13781356ca363610',
    'twist default 267x180': '5a30a6789b0e075f',
    'twist dense 180x267': '60f5587c02cf0359',
    'twist dense 267x180': '85c1da58a4d0829f',
    'river default 180x267': '52ac4c94ffb3c6d8',
    'river default 267x180': '0386ec8493577270',
    'city default 180x267': 'e3b0c44298fc1c14',
    'city default 267x180': 'e3b0c44298fc1c14',
}

const FRAMES = [
    { w: 180, h: 267 },
    { w: 267, h: 180 },
]

/** sha256 (hex, first 16 characters) over the pen, the point count and the exact bits of every coordinate. */
function hashOf(geometry: Geometry): string {
    const n = geometry.reduce((s, l) => s + 2 + l.points.length, 0)
    const values = new Float64Array(n)
    let k = 0
    for (const l of geometry) {
        values[k++] = l.pen
        values[k++] = l.points.length
        values.set(l.points, k)
        k += l.points.length
    }
    return createHash('sha256').update(new Uint8Array(values.buffer)).digest('hex').slice(0, 16)
}

const cases = tools
    .filter((t) => t.id !== 'import')
    .flatMap((tool) =>
        variantsOf(tool).flatMap((v) =>
            FRAMES.map((frame) => ({
                name: `${tool.id} ${v.name} ${frame.w}x${frame.h}`,
                tool,
                params: v.params,
                frame,
            }))
        )
    )

describe('golden line art', () => {
    const printed: Record<string, string> = {}

    it.each(cases)('$name', { timeout: 60_000 }, async ({ name, tool, params, frame }) => {
        const ctx = { frame }
        const data = tool.prepare ? await tool.prepare(params, ctx) : undefined
        const hash = hashOf(tool.lineArt(params, ctx, data))
        printed[name] = hash
        if (!process.env.GOLDEN_PRINT) expect(hash).toBe(GOLDEN[name])
    })

    it('has a stored hash for every case and no other', () => {
        if (process.env.GOLDEN_PRINT) console.log(JSON.stringify(printed, null, 4))
        else expect(Object.keys(GOLDEN).sort()).toEqual(cases.map((c) => c.name).sort())
    })
})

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
    'grid default 180x267': '588a9d7e613c23db',
    'grid default 267x180': 'c928430500baa504',
    'grid dense 180x267': 'd2063e168ad9e3d8',
    'grid dense 267x180': 'be1b749e44db4dc8',
    'swirly default 180x267': 'a24d7c86206646df',
    'swirly default 267x180': '33d6f59cc19692a6',
    'squaddle default 180x267': '8b53c03a65b0c163',
    'squaddle default 267x180': '89eeb5b841045ab4',
    'wordy default 180x267': 'e943b7ac060e5e52',
    'wordy default 267x180': 'f42ebadff0c6950d',
    'text default 180x267': '6cdc9b92aab316ac',
    'text default 267x180': '5583b78bcf4ccd53',
    'waves default 180x267': '0e17f36f1efa356f',
    'waves default 267x180': 'df862140abcb512a',
    'waves dense 180x267': 'e21cb5f56024d129',
    'waves dense 267x180': '23fb314b7e2de0ce',
    'knot default 180x267': 'bb22a930d6c47ade',
    'knot default 267x180': '5ce7de5ba64a65f6',
    'knot dense 180x267': '6bbac2e994f4b461',
    'knot dense 267x180': '97482d2cdabd5855',
    'displace default 180x267': '1d3158fdd83bec45',
    'displace default 267x180': '09d4f65c6ad39d4c',
    'displace dense 180x267': '068b2762d046086d',
    'displace dense 267x180': '5b464d63b1f2abfd',
    'city default 180x267': 'e3b0c44298fc1c14',
    'city default 267x180': 'e3b0c44298fc1c14',
    'fabric default 180x267': 'a52f696febd07896',
    'fabric default 267x180': '97234b9bb38cd9ba',
    'fabric dense 180x267': 'fe6d0727a1965dcc',
    'fabric dense 267x180': '8df4ef9630ff8a40',
    'orb default 180x267': 'fdb24544b3069c49',
    'orb default 267x180': '45ad9456df724522',
    'orb dense 180x267': 'fce06678b2d9a4d7',
    'orb dense 267x180': 'a0cab26b362babf2',
    'blobs default 180x267': '6cf5ae0ce9808961',
    'blobs default 267x180': '115ade97e9887efc',
    'blobs dense 180x267': 'f6afb49aa406c005',
    'blobs dense 267x180': '4d404db3edc247fa',
    'twist default 180x267': '13781356ca363610',
    'twist default 267x180': '5a30a6789b0e075f',
    'twist dense 180x267': '60f5587c02cf0359',
    'twist dense 267x180': '85c1da58a4d0829f',
    'river default 180x267': '72285f3a0524d23f',
    'river default 267x180': '4715e533501a7de8',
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

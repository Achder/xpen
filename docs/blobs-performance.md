# Blobs performance

Measured on 2026-12-29 on an Apple M3 Pro. A drawing is **5x to 6x faster in JavaScriptCore**, the engine of the desktop app on macOS, and about 3x to 4x faster in V8 (Node 24).

These are medians of five seeds after one warm-up, for `blobsData` on a 180 x 267 mm page, bundled. "New pile" changes the seed. "Grid edit" keeps the pile and changes the density by 1. Not in the times: loading, worker messages, and drawing on the canvas.

| Case                   | Engine         | New pile before |   after |      | Grid edit before |  after |      |
| ---------------------- | -------------- | --------------: | ------: | ---: | ---------------: | -----: | ---: |
| Default, 30 blobs      | JavaScriptCore |         1078 ms |  201 ms | 5.4x |           201 ms |  38 ms | 5.3x |
| Density 16             | JavaScriptCore |         1395 ms |  267 ms | 5.2x |           384 ms |  70 ms | 5.5x |
| Full page with gravity | JavaScriptCore |         4589 ms |  769 ms | 6.0x |           347 ms |  59 ms | 5.9x |
| Default, 30 blobs      | V8             |          939 ms |  291 ms | 3.2x |           172 ms |  53 ms | 3.2x |
| Density 16             | V8             |         1153 ms |  393 ms | 2.9x |           293 ms | 100 ms | 2.9x |
| Full page with gravity | V8             |         4048 ms | 1005 ms | 4.0x |           283 ms |  79 ms | 3.6x |

JavaScriptCore was measured with Bun, not in the app itself. The first drawing after a start, before the code is compiled, takes 268 ms (default; was 1345 ms).

The benchmark in the repository runs in V8 through Vitest:

```sh
BLOBS_BENCH=1 pnpm --filter @xpen/tools test src/blobs/performance.test.ts
```

It writes `.ai/blobs-benchmark.json` (ignored by Git).

## What changed

- **Solver (`soft.ts`)**: the same steps and forces, but the inner loops have no small arrays, closures or `Math.hypot`. Several loops over the points are combined. Normals come from the ring of neighbours of each point.
- **Contacts**: the points of a blob that are close to another blob are listed once and stay valid until the blobs have moved far enough (Verlet lists). Before, each pass tested all 252 points for each close pair.
- **Full pages**: the final simulation goes on from the last quick one. Their first 252 steps are the same.
- **Packing (`pack.ts`)**: flat arrays; the result is bit-identical.
- **Surface (`skin.ts`)**: flat arrays, only the parts of the normals that are needed, one angle per point for the outline, and a depth test before the triangle test for folds.
- **Grid edits**: surfaces, outlines, folds and paint order are kept with the pile.
- **Hidden lines (`occlude.ts`)**: a short segment is first tested as a whole against the mask words. The output is bit-identical for all tools.

## Is it the same drawing?

Compared with the old code, line by line, for eight parameter sets (default and dense on two page formats, hexagons with wobble, gravity, folded blobs, many small blobs): the same lines, the same number of points, and at most 6e-11 mm between them. The golden hashes of blobs changed only because of that rounding.

Crowded piles with gravity can differ in single spots: 2 of 4 seeds with a full page, and 4 of 4 with 100 blobs in 4 layers. The mean difference there is 0.01 to 0.03 mm, the largest 2.6 mm. Two shortcuts cause it: the search for the closest point starts at the last one found, and a listed point is skipped while it should still be too far away. Without the first, and with `CLOSE = 0.35` and `SPARE = 0.2`, the piles were identical again in the deep case, but gravity piles would fall below 5x.

## What does not work, and what is left

- **Fewer steps or passes** change the piles: 60 steps less moves single spots by up to 8 mm, 2 passes in place of 3 by up to 6 mm.
- **Smaller changes to the loops** (precalculated indices, views per body, inlining) gave less than the measuring noise, or up to 10% for the contacts.
- To get well past 6x, the solver would need WebAssembly with SIMD. That is a new build step, and it has not been tried.

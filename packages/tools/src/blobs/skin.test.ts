import { expect, it } from 'vitest'
import { cross, dot, normalize, sub, type Vec3 } from '../mesh3d'
import { random } from '../random'
import { SKIN } from './soft'
import { chartOf, type Chart } from './skin'

const REACH = 0.4
const NEAR_ENOUGH = 1 - (REACH * REACH) / 2

// Exhaustive reference: includes every skin point in the original order.
function referenceChart(directions: Vec3[]): Chart {
    const from = new Uint32Array(directions.length + 1)
    const points: number[] = []
    const weights: number[] = []
    const axes = directions.flatMap((d, i) => {
        const first = normalize(cross(Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], d))
        const second = cross(d, first)
        const start = weights.length
        const sum = [0, 0, 0]
        SKIN.vertices.forEach((v, k) => {
            if (dot(d, v) < NEAR_ENOUGH) return
            const to = sub(d, v)
            const q = 1 - dot(to, to) / (REACH * REACH)
            if (q <= 0) return
            const slope = (-6 * q * q) / (REACH * REACH)
            const w = [q ** 3, slope * dot(to, first), slope * dot(to, second)]
            points.push(k)
            weights.push(...w)
            for (let a = 0; a < 3; a++) sum[a] += w[a]
        })
        for (let k = start; k < weights.length; k += 3) {
            weights[k] /= sum[0]
            weights[k + 1] = (weights[k + 1] - weights[k] * sum[1]) / sum[0]
            weights[k + 2] = (weights[k + 2] - weights[k] * sum[2]) / sum[0]
        }
        from[i + 1] = points.length
        return [...d, ...first, ...second]
    })
    return {
        axes: Float64Array.from(axes),
        from,
        points: Uint16Array.from(points),
        weights: Float64Array.from(weights),
    }
}

it('matches exhaustive weights and derivatives, including cell boundaries', () => {
    const rand = random(0.37)
    const directions: Vec3[] = [...SKIN.vertices]
    for (let i = 0; i < 2000; i++) directions.push(normalize([2 * rand() - 1, 2 * rand() - 1, 2 * rand() - 1]))
    for (let i = -5; i <= 5; i++) {
        const x = i / 5
        for (const sign of [-1, 1])
            directions.push(
                [x, sign * Math.sqrt(1 - x * x), 0],
                [0, x, sign * Math.sqrt(1 - x * x)],
                [sign * Math.sqrt(1 - x * x), 0, x]
            )
    }
    expect(chartOf(directions)).toEqual(referenceChart(directions))
})

import { describe, expect, it } from 'vitest'
import { simplex3 } from './noise'

describe('simplex3', () => {
    it('has no seams: a tiny step never makes a jump', () => {
        // the 0.6 kernels of the GLSL version jumped by ~0.002 at this step
        const h = 1e-5
        const z = 0.4242 * 17.3
        let worst = 0
        for (let t = 0; t < 20; t += h) {
            const d = Math.abs(simplex3(t + h, (t + h) * 0.37 + 0.11, z) - simplex3(t, t * 0.37 + 0.11, z))
            worst = Math.max(worst, d)
        }
        expect(worst).toBeLessThan(1e-4)
    })

    it('stays about in -1..1 and uses most of it', () => {
        let max = 0
        let sum = 0
        const n = 200_000
        for (let i = 0; i < n; i++) {
            const v = simplex3(i * 0.731 - 70, i * 0.377 + 13, i * 0.153 - 5)
            max = Math.max(max, Math.abs(v))
            sum += v * v
        }
        expect(max).toBeLessThan(1.05)
        expect(max).toBeGreaterThan(0.8)
        expect(Math.sqrt(sum / n)).toBeGreaterThan(0.3)
    })
})

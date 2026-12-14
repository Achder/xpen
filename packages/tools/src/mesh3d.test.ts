import { describe, expect, it } from 'vitest'
import {
    dot,
    lambert,
    length3,
    projectFaces,
    projector,
    transportFrames,
    type Camera,
    type Quad,
    type Vec3,
} from './mesh3d'

const frame = { w: 100, h: 200 }
const cam: Camera = { yaw: 0, pitch: 0, roll: 0, perspective: 0, scale: 1 }

describe('projector', () => {
    it('orthographic: radius 1 fits half the shorter side, y points down', () => {
        const p = projector(cam, frame)
        expect(p([0, 0, 0])).toEqual([50, 100, 0])
        expect(p([1, 0, 0])[0]).toBeCloseTo(100, 9)
        expect(p([0, 1, 0])[1]).toBeCloseTo(50, 9)
    })

    it('yaw 90 turns +x away from the viewer; perspective makes near points bigger', () => {
        expect(projector({ ...cam, yaw: 90 }, frame)([1, 0, 0])[2]).toBeCloseTo(-1, 9)
        const p = projector({ ...cam, perspective: 1 }, frame)
        const near = p([0.5, 0, 0.5])[0] - 50
        const far = p([0.5, 0, -0.5])[0] - 50
        expect(near).toBeGreaterThan(far)
    })
})

describe('transportFrames', () => {
    it('normals stay unit and perpendicular, and a closed loop meets itself', () => {
        // a tilted wavy loop: the plain transport would end turned
        const path: Vec3[] = Array.from({ length: 200 }, (_, i) => {
            const t = (i / 200) * Math.PI * 2
            return [Math.cos(t), Math.sin(t), 0.5 * Math.sin(3 * t)]
        })
        const { tangents, normals } = transportFrames(path, true)
        normals.forEach((n, i) => {
            expect(length3(n)).toBeCloseTo(1, 6)
            expect(Math.abs(dot(n, tangents[i]))).toBeLessThan(1e-6)
        })
        expect(dot(normals[199], normals[0])).toBeGreaterThan(0.99)
    })
})

describe('faces', () => {
    // a unit square facing the viewer and one facing away, at different depths
    const square = (z: number, flip: boolean): Quad => {
        const p: Quad['p'] = [
            [-0.5, -0.5, z],
            [0.5, -0.5, z],
            [0.5, 0.5, z],
            [-0.5, 0.5, z],
        ]
        if (flip) p.reverse()
        return { p, normal: [0, 0, flip ? -1 : 1], u: 0, v: 0 }
    }

    it('culls back faces and sorts far to near', () => {
        const quads = [square(0.5, false), square(-0.5, false), square(0, true)]
        const all = projectFaces(quads, cam, frame)
        expect(all.map((f) => f.index)).toEqual([1, 2, 0])
        expect(all.map((f) => f.front)).toEqual([true, false, true])
        expect(projectFaces(quads, cam, frame, true).map((f) => f.index)).toEqual([1, 0])
    })

    it('lambert is two-sided and 1 when the light is along the normal', () => {
        expect(lambert([0, 0, 1], 0, 0)).toBeCloseTo(1, 9)
        expect(lambert([0, 0, -1], 0, 0)).toBeCloseTo(1, 9)
        expect(lambert([1, 0, 0], 0, 0)).toBeCloseTo(0, 9)
    })
})

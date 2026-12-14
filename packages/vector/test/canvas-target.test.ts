import { expect, test } from 'vitest'
import { createCanvasTarget } from '../src/canvas-target'

type M = [number, number, number, number, number, number]
const mul = (m: M, n: M): M => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
]

function fakeCanvas() {
    let m: M = [1, 0, 0, 1, 0, 0]
    const fills: M[] = []
    const ctx = {
        getTransform: () => {
            const [a, b, c, d, e, f] = m
            return { a, b, c, d, e, f }
        },
        setTransform: (
            a: number | { a: number; b: number; c: number; d: number; e: number; f: number },
            ...r: number[]
        ) => {
            m = typeof a === 'object' ? [a.a, a.b, a.c, a.d, a.e, a.f] : ([a, ...r] as M)
        },
        translate: (x: number, y: number) => (m = mul(m, [1, 0, 0, 1, x, y])),
        rotate: (r: number) => (m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0])),
        clearRect() {},
        fillText: () => fills.push([...m]),
        strokeText() {},
    }
    return { canvas: { getContext: () => ctx, width: 10, height: 10 } as unknown as HTMLCanvasElement, ctx, fills }
}

test('text draws relative to the current transform and restores it', () => {
    const { canvas, ctx, fills } = fakeCanvas()
    const target = createCanvasTarget(canvas)
    ctx.setTransform(2, 0, 0, 2, 10, 20)
    target.text('A', 5, 5, 90, { family: 'x', size: 4, weight: 400 } as never, { fill: '#000' })
    const t = ctx.getTransform()
    expect([t.a, t.b, t.c, t.d, t.e, t.f]).toEqual([2, 0, 0, 2, 10, 20])
    expect(fills).toHaveLength(1)
    const expected = mul(mul([2, 0, 0, 2, 10, 20], [1, 0, 0, 1, 5, 5]), [
        Math.cos(Math.PI / 2),
        Math.sin(Math.PI / 2),
        -Math.sin(Math.PI / 2),
        Math.cos(Math.PI / 2),
        0,
        0,
    ])
    fills[0].forEach((v, i) => expect(v).toBeCloseTo(expected[i]))
})

test('composite sets the canvas composite operation; begin resets it', () => {
    const { canvas, ctx } = fakeCanvas()
    const target = createCanvasTarget(canvas)
    target.composite!('multiply')
    expect((ctx as { globalCompositeOperation?: string }).globalCompositeOperation).toBe('multiply')
    target.begin(1)
    expect((ctx as { globalCompositeOperation?: string }).globalCompositeOperation).toBe('source-over')
})

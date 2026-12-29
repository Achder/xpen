// SVG affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f.
export type Matrix = [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

// m · n: applies n first, then m.
export function multiply(m: Matrix, n: Matrix): Matrix {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ]
}

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

// SVG number lists may omit separators where unambiguous: `10-5`, `.5.5`, `1e1-2`.
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi

// Every number in an SVG number list (transform arguments, points, viewBox), in order.
export function parseNumbers(text: string): number[] {
    return (text.match(NUMBER) ?? []).map(Number)
}

const ITEM = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)/g
const DEG = Math.PI / 180

function item(name: string, args: number[]): Matrix | null {
    const [p, q = 0, r = 0] = args
    switch (name) {
        case 'matrix':
            return args.length === 6 ? (args as Matrix) : null
        case 'translate':
            return args.length >= 1 ? [1, 0, 0, 1, p, q] : null
        case 'scale':
            return args.length >= 1 ? [p, 0, 0, args.length >= 2 ? q : p, 0, 0] : null
        case 'rotate': {
            if (args.length < 1) return null
            const cos = Math.cos(p * DEG)
            const sin = Math.sin(p * DEG)
            const rot: Matrix = [cos, sin, -sin, cos, 0, 0]
            return multiply(multiply([1, 0, 0, 1, q, r], rot), [1, 0, 0, 1, -q, -r])
        }
        case 'skewX':
            return args.length >= 1 ? [1, 0, Math.tan(p * DEG), 1, 0, 0] : null
        case 'skewY':
            return args.length >= 1 ? [1, Math.tan(p * DEG), 0, 1, 0, 0] : null
    }
    return null
}

// Parses an SVG `transform` list into one matrix. Items compose left to right (the leftmost is outermost).
// Items with the wrong number of arguments or non-finite arguments are skipped.
export function parseTransform(attr: string): Matrix {
    let m: Matrix = [...IDENTITY]
    for (const [, name, body] of attr.matchAll(ITEM)) {
        const args = parseNumbers(body)
        if (args.some((v) => !Number.isFinite(v))) continue // e.g. 1e999
        const t = item(name, args)
        if (t) m = multiply(m, t)
    }
    return m
}

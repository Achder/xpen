import type { Size } from '@xpen/vector/types'

// Gradient line across a `size` box at `angle` degrees. Same result as an svg
// objectBoundingBox gradient with `gradientTransform="rotate(angle 0.5 0.5)"`: the
// gradient is linear in the box's unit space, so it is skewed on non-square boxes.
export function gradientLine(size: Size, angle: number) {
    // gradient of t in user space; the gradient line is parallel to it
    const gx = Math.cos(angle * (Math.PI / 180)) / size.w
    const gy = Math.sin(angle * (Math.PI / 180)) / size.h
    const length = gx * gx + gy * gy
    const dx = gx / length / 2
    const dy = gy / length / 2

    return {
        x1: size.w / 2 - dx,
        y1: size.h / 2 - dy,
        x2: size.w / 2 + dx,
        y2: size.h / 2 + dy,
    }
}

import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)

// Radix primitives rely on pointer-capture and scrollIntoView, which jsdom lacks.
const proto = window.HTMLElement.prototype
proto.hasPointerCapture ??= () => false
proto.setPointerCapture ??= () => {}
proto.releasePointerCapture ??= () => {}
proto.scrollIntoView ??= () => {}

// jsdom has no 2D context and logs "Not implemented" for getContext; return null quietly, as a browser without one does.
window.HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext

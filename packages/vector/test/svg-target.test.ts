import { describe, expect, it } from 'vitest'
import { createSvgTarget } from '../src/svg-target'
import type { LinearGradient } from '../src/types'

describe('svg target', () => {
    it('renders_rect_and_ellipse', () => {
        const svg = createSvgTarget({ w: 100, h: 50 })
        svg.rect(0, 0, 10, 5, { fill: '#000' })
        svg.ellipse(50, 25, 10, 5, 30, { stroke: '#f00', strokeWidth: 1 })
        const out = svg.toString()
        expect(out).toContain('viewBox="0 0 100 50"')
        expect(out).toContain('<rect')
        expect(out).toContain('width="10"')
        expect(out).toContain('<ellipse')
        expect(out).toContain('rotate(30')
    })

    it('dedupes_gradients', () => {
        const gradient: LinearGradient = {
            x1: 0,
            y1: 0,
            x2: 10,
            y2: 0,
            stops: [
                { offset: 0, color: '#000' },
                { offset: 1, color: '#fff' },
            ],
        }
        const svg = createSvgTarget({ w: 100, h: 50 })
        svg.rect(0, 0, 10, 5, { fill: gradient })
        svg.rect(10, 0, 10, 5, { fill: gradient })
        expect(svg.toString().match(/<linearGradient/g)).toHaveLength(1)
    })

    it('rounds_to_two_decimals', () => {
        const svg = createSvgTarget({ w: 100, h: 50 })
        svg.rect(0.123456, 0, 10, 5, { fill: '#000' })
        expect(svg.toString()).toContain('x="0.12"')
    })
})

describe('svg target output', () => {
    it('default output keeps unitless size', () => {
        const svg = createSvgTarget({ w: 210, h: 297 }).toString()
        expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="210" height="297" viewBox="0 0 210 297">')
    })

    it('mm unit and frame clip/offset the body', () => {
        const t = createSvgTarget({ w: 210, h: 297 }, { unit: 'mm', frame: { x: 10, y: 20, w: 100, h: 50 } })
        t.rect(0, 0, 5, 5, { fill: '#000' })
        const svg = t.toString()
        expect(svg).toContain('width="210mm" height="297mm" viewBox="0 0 210 297"')
        expect(svg).toContain('<clipPath id="frame"><rect x="10" y="20" width="100" height="50"/></clipPath>')
        expect(svg).toMatch(
            /<g clip-path="url\(#frame\)"><g transform="translate\(10 20\)">\s*<rect x="0" y="0" width="5" height="5" fill="#000"\/>\s*<\/g><\/g>/
        )
    })

    it('ellipse with rotation', () => {
        const t = createSvgTarget({ w: 100, h: 50 })
        t.ellipse(50, 25, 10, 5, 30, { fill: '#f00' })
        expect(t.toString()).toContain(
            '<ellipse cx="50" cy="25" rx="10" ry="5" transform="rotate(30 50 25)" fill="#f00"/>'
        )
    })

    it('closed path', () => {
        const t = createSvgTarget({ w: 100, h: 50 })
        t.path([[0, 0, 10, 0, 10, 10]], true, { stroke: '#000', strokeWidth: 2 })
        expect(t.toString()).toContain('<path d="M0 0L10 0L10 10Z" fill="none" stroke="#000" stroke-width="2"/>')
    })

    it('a gradient shared by two shapes is defined once in defs', () => {
        const gradient: LinearGradient = {
            x1: 0,
            y1: 0,
            x2: 10,
            y2: 0,
            stops: [
                { offset: 0, color: '#000' },
                { offset: 1, color: '#fff' },
            ],
        }
        const t = createSvgTarget({ w: 100, h: 50 })
        t.rect(0, 0, 10, 5, { fill: gradient })
        t.rect(10, 0, 10, 5, { fill: gradient })
        const svg = t.toString()
        expect(svg).toContain(
            '<defs><linearGradient id="gradient-0" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="10" y2="0"><stop offset="0%" stop-color="#000"/><stop offset="100%" stop-color="#fff"/></linearGradient></defs>'
        )
        expect(svg.match(/fill="url\(#gradient-0\)"/g)).toHaveLength(2)
    })
})

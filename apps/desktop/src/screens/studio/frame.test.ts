import { reachableRect, type Matrix } from '@xpen/plot'
import { expect, test } from 'vitest'
import { artworkFrame } from './frame'

const sheet = { w: 210, h: 297 }
const limits = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }
const calibration: Matrix = [0, -40, 40, 0, -400, 8880]
const sheetRect = { x: 15, y: 15, w: 180, h: 267 }

test('the sheet layout is the sheet minus the margin', () => {
    expect(artworkFrame({ sheet, marginMm: 15, layout: 'sheet', limits, calibration })).toEqual({
        rect: sheetRect,
        kind: 'sheet',
        note: null,
    })
})

test('the reachable layout without calibration falls back to the sheet with a note', () => {
    for (const input of [
        { limits, calibration: null },
        { limits: null, calibration },
    ]) {
        expect(artworkFrame({ sheet, marginMm: 15, layout: 'reachable', ...input })).toEqual({
            rect: sheetRect,
            kind: 'sheet',
            note: 'Not calibrated — the frame is the sheet minus the margin.',
        })
    }
})

test('the reachable layout is the reachable rect', () => {
    const frame = artworkFrame({ sheet, marginMm: 15, layout: 'reachable', limits, calibration })
    expect(frame).toEqual({ rect: reachableRect(limits, calibration, sheet, 15), kind: 'reachable', note: null })
    expect(frame.rect).not.toBeNull()
})

test('the reachable layout falls back to the sheet when nothing is reachable inside the margin', () => {
    // the device can only reach a tiny corner far outside the margin
    const tiny = { xmin: 0, ymin: 0, xmax: 40, ymax: 40 }
    expect(reachableRect(tiny, calibration, sheet, 15)).toBeNull()
    expect(artworkFrame({ sheet, marginMm: 15, layout: 'reachable', limits: tiny, calibration })).toEqual({
        rect: sheetRect,
        kind: 'sheet',
        note: 'Nothing is reachable inside the margin — the frame is the sheet minus the margin.',
    })
})

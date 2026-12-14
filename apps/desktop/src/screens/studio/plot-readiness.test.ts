import { expect, test } from 'vitest'
import type { Limits } from '@xpen/api-client'
import { fakePlotter, fakeProfile, fakeStatus } from '../../test/fake-client'
import { plotReadiness, type PlotReadinessInput } from './plot-readiness'

const LIMITS: Limits = { xmin: 0, ymin: 0, xmax: 11080, ymax: 7720 }

function good(over: Partial<PlotReadinessInput> = {}): PlotReadinessInput {
    return {
        connection: 'online',
        plotter: fakePlotter(),
        profile: fakeProfile(),
        status: fakeStatus({ limits: LIMITS, paperMode: 'a4' }),
        calibration: { paperMode: 'a4', matrix: [0, -40, 40, 0, -400, 8880], createdAt: '2026-01-01T00:00:00Z' },
        sheet: { preset: 'a4', w: 210, h: 297 },
        computing: false,
        error: null,
        geometryCount: 1,
        penCount: 1,
        ...over,
    }
}

test('everything in place is ok', () => {
    expect(plotReadiness(good())).toEqual({ ok: true })
})

test('1. offline server', () => {
    expect(plotReadiness(good({ connection: 'offline' }))).toEqual({ ok: false, reason: 'Server offline' })
})

test('2. no plotter or no profile', () => {
    const reason = 'Add a plotter on the Plotter screen'
    expect(plotReadiness(good({ plotter: null }))).toEqual({ ok: false, reason })
    expect(plotReadiness(good({ profile: null }))).toEqual({ ok: false, reason })
})

test('3. not probed', () => {
    const reason = 'Probe the plotter on the Plotter screen'
    expect(plotReadiness(good({ status: undefined }))).toEqual({ ok: false, reason })
    expect(plotReadiness(good({ status: fakeStatus({ limits: null, paperMode: 'a4' }) }))).toEqual({
        ok: false,
        reason,
    })
    expect(plotReadiness(good({ status: fakeStatus({ limits: LIMITS, paperMode: null }) }))).toEqual({
        ok: false,
        reason,
    })
})

test('4. not calibrated, named by the paper mode', () => {
    expect(plotReadiness(good({ calibration: null }))).toEqual({ ok: false, reason: 'Calibrate the plotter for A4' })
    const unnamed = good({ calibration: null, status: fakeStatus({ limits: LIMITS, paperMode: 'zz' }) })
    expect(plotReadiness(unnamed)).toEqual({ ok: false, reason: 'Calibrate the plotter for zz' })
})

test('5. sheet setting does not match the paper', () => {
    expect(plotReadiness(good({ sheet: { preset: 'a3', w: 297, h: 420 } }))).toEqual({
        ok: false,
        reason: 'The sheet setting (A3) is larger than the loaded A4 paper',
    })
})

test('computing: wait for the preview', () => {
    expect(plotReadiness(good({ computing: true }))).toEqual({ ok: false, reason: 'Wait for the preview to finish' })
})

test('error: fix it first', () => {
    expect(plotReadiness(good({ error: 'bad' }))).toEqual({ ok: false, reason: 'Fix the error above first' })
})

test('6. nothing to plot', () => {
    expect(plotReadiness(good({ geometryCount: 0 }))).toEqual({ ok: false, reason: 'Nothing to plot' })
})

test('checks run in order', () => {
    const all = good({ connection: 'offline', plotter: null, computing: true, error: 'x', geometryCount: 0 })
    expect(plotReadiness(all)).toEqual({ ok: false, reason: 'Server offline' })
    expect(plotReadiness(good({ computing: true, error: 'x', geometryCount: 0 }))).toEqual({
        ok: false,
        reason: 'Wait for the preview to finish',
    })
    expect(plotReadiness(good({ error: 'x', geometryCount: 0 }))).toEqual({
        ok: false,
        reason: 'Fix the error above first',
    })
})

test('several pens need a plotter that can change pens', () => {
    const noSelect = fakeProfile()
    expect(plotReadiness(good({ profile: noSelect, penCount: 2 }))).toEqual({
        ok: false,
        reason: 'This plotter cannot change pens: use one pen',
    })
    expect(plotReadiness(good({ profile: noSelect, penCount: 1 }))).toEqual({ ok: true })
    const select = { ...noSelect, capabilities: { ...noSelect.capabilities, penSelect: true } }
    expect(plotReadiness(good({ profile: select, penCount: 3 }))).toEqual({ ok: true })
})

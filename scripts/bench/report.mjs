// Prints the preview benchmark result as two tables (stages; scenarios).
// Usage: node scripts/bench/report.mjs <label> [--compare <otherLabel>]
// With --compare each number shows the other run's value and the ratio (this / other).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const resultsDir = fileURLToPath(new URL('../../target/bench/preview/results/', import.meta.url))

const args = process.argv.slice(2)
const label = args[0]
const compareAt = args.indexOf('--compare')
const otherLabel = compareAt === -1 ? null : args[compareAt + 1]
if (!label || label.startsWith('--') || (compareAt !== -1 && !otherLabel)) {
    console.error('Usage: node scripts/bench/report.mjs <label> [--compare <otherLabel>]')
    process.exit(2)
}

function load(name) {
    try {
        return JSON.parse(readFileSync(`${resultsDir}${name}.json`, 'utf8'))
    } catch (e) {
        console.error(`Cannot read the results "${name}" (${resultsDir}${name}.json): ${e.message}`)
        process.exit(1)
    }
}

const run = load(label)
const other = otherLabel ? load(otherLabel) : null

const STAGE_COLUMNS = [
    ['coarse', (r) => (r.coarse === null ? null : r.coarse ? 'yes' : 'no')],
    ['draft ms', (r) => r.draftPrepareMinMs],
    ['full ms', (r) => r.fullPrepareMinMs],
    ['lineArt ms', (r) => r.lineArtMinMs],
    ['clip ms', (r) => r.clipMinMs],
    ['line draw ms', (r) => r.lineArtDrawMinMs],
    ['color draw ms', (r) => r.colorDrawMinMs],
    ['gl draw ms', (r) => r.glColorDrawMinMs],
    ['polylines', (r) => r.polylines],
    ['points', (r) => r.points],
    ['color calls', (r) => r.colorCalls],
]
const SCENARIO_COLUMNS = [
    ['upd/s', (r) => r.drag.updatesPerSec],
    ['lat med', (r) => r.drag.latencyMedianMs],
    ['lat p95', (r) => r.drag.latencyP95Ms],
    ['first', (r) => r.drag.firstFrameMs],
    ['settle', (r) => r.drag.settleMs],
    ['max gap', (r) => r.drag.mainMaxGapMs],
    ['blocked', (r) => r.drag.mainBlockedMs],
    ['P resume', (r) => r.dragPause.resumeMs],
    ['P settle', (r) => r.dragPause.settleMs],
    ['P max gap', (r) => r.dragPause.mainMaxGapMs],
    ['P blocked', (r) => r.dragPause.mainBlockedMs],
]

function cell(value, otherValue) {
    if (value === null || value === undefined) return '-'
    if (typeof value !== 'number' || typeof otherValue !== 'number') return String(value)
    const ratio = otherValue === 0 ? (value === 0 ? '1.00' : 'inf') : (value / otherValue).toFixed(2)
    return `${value} (${otherValue} x${ratio})`
}

/** Rows of `rows` keyed by `key`, cells compared with the row of the same key in `otherRows`. */
function table(title, keyColumns, columns, rows, otherRows, key) {
    const byKey = new Map((otherRows ?? []).map((r) => [key(r), r]))
    const header = [...keyColumns.map(([name]) => name), ...columns.map(([name]) => name)]
    const body = rows.map((r) => {
        const o = byKey.get(key(r))
        return [...keyColumns.map(([, get]) => get(r)), ...columns.map(([, get]) => cell(get(r), o ? get(o) : null))]
    })
    const widths = header.map((h, i) => Math.max(h.length, ...body.map((row) => String(row[i]).length)))
    const line = (row) =>
        row
            .map((v, i) => (i < keyColumns.length ? String(v).padEnd(widths[i]) : String(v).padStart(widths[i])))
            .join('  ')
    console.log(`\n${title}`)
    console.log(line(header))
    console.log(widths.map((w) => '-'.repeat(w)).join('  '))
    for (const row of body) console.log(line(row))
}

function describe(name, r) {
    const git = `${r.git.rev}${r.git.dirty ? ' (dirty)' : ''}`
    const scope = r.only ? `, only ${r.only}` : ''
    return `"${name}": ${r.date}, git ${git}${scope}, setTimeout(16) ${r.timerCheckMs} ms, total ${Math.round(r.totalMs / 1000)} s`
}

console.log(`Preview benchmark ${describe(label, run)}`)
if (other) console.log(`compared with      ${describe(otherLabel, other)}  [cells: this (other xratio)]`)
console.log(run.userAgent)
if (run.glCheck) {
    console.log(
        '\nWebGL2 vs Canvas 2D (900 x 1100, inside the frame): mean channel difference, share of pixels > 48;' +
            ' strong strokes: share of pixels they change, stroke loss (0 same, 1 missing)'
    )
    const pct = (v) => `${(v * 100).toFixed(2).padStart(6)}%`
    for (const r of run.glCheck) {
        const stroke = r.strokeLoss == null ? '' : `   ${pct(r.strokeShare)}  ${r.strokeLoss.toFixed(2).padStart(5)}`
        console.log(`  ${r.case.padEnd(24)} ${r.meanDiff.toFixed(2).padStart(6)}  ${pct(r.differentShare)}${stroke}`)
    }
}

table(
    'Stages (main thread, fastest of 5-15 warm runs; the JSON also has the median)',
    [['case', (r) => r.case]],
    STAGE_COLUMNS,
    run.stages,
    other?.stages,
    (r) => r.case
)
table(
    'Scenarios (ms unless noted; P = drag with pause)',
    [
        ['case', (r) => r.case],
        ['mode', (r) => r.mode],
    ],
    SCENARIO_COLUMNS,
    run.scenarios,
    other?.scenarios,
    (r) => `${r.case}|${r.mode}`
)

// Extracts the Hershey fonts Wordy and Text use from hersheytext.json (npm package hersheytext 2.0.0) into src/wordy/hershey.json.
// See README.md in this directory for how to get the file. Run: node extract-hershey.mjs <path to hersheytext.json>
import { readFileSync, writeFileSync } from 'node:fs'

const source = process.argv[2]
if (!source) throw new Error('Usage: node extract-hershey.mjs <path to hersheytext.json>')
const all = JSON.parse(readFileSync(source, 'utf8'))
const out = {}
for (const id of [
    'futural',
    'futuram',
    'scripts',
    'scriptc',
    'cursive',
    'timesr',
    'timesrb',
    'timesi',
    'timesib',
    'gothiceng',
    'gothicger',
    'gothicita',
]) {
    out[id] = { name: all[id].name, chars: all[id].chars }
}
writeFileSync(new URL('../src/wordy/hershey.json', import.meta.url), JSON.stringify(out) + '\n')

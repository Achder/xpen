// Extracts the Hershey fonts Wordy and Text use from the hersheytext devDependency into src/wordy/hershey.json.
// Run once: node scripts/extract-hershey.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const all = JSON.parse(readFileSync(require.resolve('hersheytext/hersheytext.json'), 'utf8'))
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

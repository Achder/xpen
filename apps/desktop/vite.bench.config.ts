// Builds the preview benchmark page (bench.html) with the app's plugins and worker setup. See `mise run bench:preview`.
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import appConfig from './vite.config'

const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8' }).trim()

export default mergeConfig(appConfig, {
    define: {
        __BENCH_GIT__: JSON.stringify({ rev: git('rev-parse --short HEAD'), dirty: git('status --porcelain') !== '' }),
    },
    build: {
        outDir: fileURLToPath(new URL('../../target/bench/preview/dist', import.meta.url)),
        emptyOutDir: true,
        rolldownOptions: { input: fileURLToPath(new URL('./bench.html', import.meta.url)) },
    },
})

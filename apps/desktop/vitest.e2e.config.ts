import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

/** End-to-end tests: the real app against a simulated print server (`e2e/server.ts`). */
export default defineConfig({
    plugins: [react()],
    test: {
        include: ['e2e/**/*.e2e.test.tsx'],
        globalSetup: ['e2e/server.ts'],
        setupFiles: ['src/test/setup.ts'],
        testTimeout: 120_000,
        // Every file shares one simulated server and plotter.
        fileParallelism: false,
        // jsdom in a VM context, not on Node's own globals. In the default pool jsdom replaces
        // the global `Event`, and Node's undici-backed WebSocket (and jsdom's, which wraps undici)
        // then throws ERR_INVALID_ARG_TYPE on the first `open` event. Here undici keeps Node's
        // `Event`, so the socket works; `fetch` is Node's in both pools.
        pool: 'vmForks',
    },
})

import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
    export interface ProvidedContext {
        baseUrl: string
    }
}

const ROOT = resolve(import.meta.dirname, '../../..')
const BINARY = join(ROOT, 'target/debug/print-server')
const HEALTH_TIMEOUT_MS = 30_000

/** A port the OS just handed out, released again for the server to bind. */
function freePort(): Promise<number> {
    return new Promise((ok, fail) => {
        const srv = createServer()
        srv.once('error', fail)
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address()
            srv.close(() => (addr && typeof addr === 'object' ? ok(addr.port) : fail(new Error('no port'))))
        })
    })
}

async function waitForHealth(baseUrl: string, child: ChildProcess): Promise<void> {
    const deadline = Date.now() + HEALTH_TIMEOUT_MS
    while (Date.now() < deadline) {
        if (child.exitCode !== null) throw new Error(`print-server exited early with code ${child.exitCode}`)
        try {
            const res = await fetch(`${baseUrl}/api/health`)
            if (res.ok) return
        } catch {
            // not listening yet
        }
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`print-server did not become healthy within ${HEALTH_TIMEOUT_MS / 1000} s`)
}

function stop(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
    return new Promise((ok) => {
        const kill = setTimeout(() => child.kill('SIGKILL'), 10_000)
        child.once('exit', () => {
            clearTimeout(kill)
            ok()
        })
        child.kill('SIGTERM')
    })
}

/** Vitest global setup: builds and starts a simulated print server, provides its URL as `baseUrl`. */
export default async function setup(project: TestProject) {
    execFileSync('cargo', ['build', '-p', 'print-server'], { cwd: ROOT, stdio: 'inherit' })

    const dir = mkdtempSync(join(tmpdir(), 'xpen-e2e-'))
    const port = await freePort()
    const baseUrl = `http://127.0.0.1:${port}`
    const child = spawn(
        BINARY,
        ['--simulate', '--port', String(port), '--config', join(dir, 'print-server.toml'), '--log', 'warn'],
        { stdio: ['ignore', 'inherit', 'inherit'] }
    )
    const teardown = async () => {
        await stop(child)
        rmSync(dir, { recursive: true, force: true })
    }

    try {
        await waitForHealth(baseUrl, child)
    } catch (e) {
        await teardown()
        throw e
    }
    project.provide('baseUrl', baseUrl)
    return teardown
}

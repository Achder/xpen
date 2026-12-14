import { useEffect, useState } from 'react'
import { createApiClient } from '@xpen/api-client'
import { Button, ErrorNote, Panel, TextField } from '@xpen/ui'
import { normalizeServerUrl } from '../../lib/server'
import { loadServerUrl, saveServerUrl } from '../../lib/storage'
import { useServer } from '../../state/server'

async function healthProbe(baseUrl: string): Promise<boolean> {
    try {
        return (await createApiClient({ baseUrl }).health({ timeoutMs: 2000 })).ok === true
    } catch {
        return false
    }
}

/** Shows which print server the app talks to, and attaches it to one on another machine. */
export function ServerPanel({
    probe = healthProbe,
    reload = () => window.location.reload(),
}: {
    probe?: (url: string) => Promise<boolean>
    reload?: () => void
}) {
    const info = useServer((s) => s.info)
    const [address, setAddress] = useState('')
    const [stored, setStored] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        let live = true
        void loadServerUrl().then((v) => live && setStored(v))
        return () => {
            live = false
        }
    }, [])

    async function connect() {
        setError(null)
        const url = normalizeServerUrl(address)
        if (!url) {
            setError('Enter an address like raspberrypi.local:7475.')
            return
        }
        setBusy(true)
        try {
            if (!(await probe(url))) {
                setError(`No print server answered at ${url}.`)
                return
            }
            await saveServerUrl(url)
            reload()
        } finally {
            setBusy(false)
        }
    }

    async function leaveForThisMac() {
        await saveServerUrl(null)
        reload()
    }

    return (
        <Panel title="Print server">
            <div className="flex flex-col gap-3">
                {info && (
                    <div className="flex flex-col gap-0.5 text-xs">
                        <span className="font-mono">{info.url}</span>
                        <span className="text-muted">
                            {info.embedded ? 'Built into this app' : 'Separate server'}
                            {info.simulate ? ' · simulated' : ''}
                        </span>
                    </div>
                )}
                <form
                    className="flex flex-col gap-3"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void connect()
                    }}
                >
                    <TextField
                        label="Server address"
                        placeholder="raspberrypi.local:7475"
                        value={address}
                        onChange={setAddress}
                    />
                    <Button variant="primary" type="submit" loading={busy}>
                        Connect
                    </Button>
                </form>
                {stored !== null && (
                    <Button variant="secondary" onClick={() => void leaveForThisMac()}>
                        Use this Mac
                    </Button>
                )}
                {error && <ErrorNote>{error}</ErrorNote>}
            </div>
        </Panel>
    )
}

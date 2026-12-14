import { useEffect, useState } from 'react'
import type { ApiClient } from '@xpen/api-client'
import type { ServerInfo } from './lib/server'
import { useServer } from './state/server'
import { AppShell } from './shell/AppShell'
import { NavRail, type Screen } from './shell/NavRail'
import { StatusBar } from './shell/StatusBar'
import { StudioScreen } from './screens/studio/StudioScreen'
import { JobsScreen } from './screens/jobs/JobsScreen'
import { PlotterScreen } from './screens/plotter/PlotterScreen'

export interface AppProps {
    server: ServerInfo
    client: ApiClient
}

export function App({ server, client }: AppProps) {
    const [screen, setScreen] = useState<Screen>('plotter')
    useEffect(() => {
        void useServer.getState().connect(server, client)
        return () => useServer.getState().disconnect()
    }, [server, client])
    return (
        <AppShell nav={<NavRail screen={screen} onNavigate={setScreen} />} statusBar={<StatusBar server={server} />}>
            {screen === 'studio' ? <StudioScreen /> : screen === 'jobs' ? <JobsScreen /> : <PlotterScreen />}
        </AppShell>
    )
}

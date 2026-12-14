import type { ReactNode } from 'react'

/** Grid frame: nav rail on the left, main area, status bar along the bottom. */
export function AppShell({ nav, statusBar, children }: { nav: ReactNode; statusBar: ReactNode; children: ReactNode }) {
    return (
        <div className="grid h-screen grid-cols-[auto_1fr] grid-rows-[1fr_auto] bg-bg text-text">
            <div className="row-span-2 border-r border-line bg-surface">{nav}</div>
            <main className="min-h-0 min-w-0 overflow-hidden">{children}</main>
            <div className="border-t border-line bg-surface">{statusBar}</div>
        </div>
    )
}

import { AlertDialog } from 'radix-ui'
import { Button } from './button'

export function ConfirmDialog({
    open,
    title,
    description,
    confirmLabel,
    tone = 'primary',
    onConfirm,
    onOpenChange,
}: {
    open: boolean
    title: string
    description: string
    confirmLabel: string
    tone?: 'danger' | 'primary'
    onConfirm(): void
    onOpenChange(open: boolean): void
}) {
    return (
        <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
            <AlertDialog.Portal>
                <AlertDialog.Overlay className="fixed inset-0 z-40 bg-bg/80" />
                <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(24rem,90vw)] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line bg-surface p-5 shadow-2xl">
                    <AlertDialog.Title className="text-base font-semibold text-text">{title}</AlertDialog.Title>
                    <AlertDialog.Description className="mt-2 text-sm text-muted">{description}</AlertDialog.Description>
                    <div className="mt-5 flex justify-end gap-2">
                        <AlertDialog.Cancel asChild>
                            <Button variant="ghost">Cancel</Button>
                        </AlertDialog.Cancel>
                        <AlertDialog.Action asChild>
                            <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm}>
                                {confirmLabel}
                            </Button>
                        </AlertDialog.Action>
                    </div>
                </AlertDialog.Content>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    )
}

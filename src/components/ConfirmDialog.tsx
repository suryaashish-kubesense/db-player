import * as stylex from '@stylexjs/stylex'
import { Button } from './ui/Button'
import { Dialog, DialogFooter } from './ui/Dialog'

const styles = stylex.create({ message: { margin: 0, fontSize: 12, lineHeight: 1.5 } })

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  confirmLabel: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()} title={title}>
      <p {...stylex.props(styles.message)}>{message}</p>
      <DialogFooter>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="danger" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

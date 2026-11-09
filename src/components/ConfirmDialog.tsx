import * as stylex from '@stylexjs/stylex'
import { useState, type ReactNode } from 'react'
import { errorMessage } from '~/lib/format'
import { color } from '../tokens.stylex'
import { Button } from './ui/Button'
import { Dialog, DialogFooter } from './ui/Dialog'

const styles = stylex.create({
  message: { margin: 0, fontSize: 12, lineHeight: 1.5 },
  error: { marginBlock: 8, fontSize: 12, color: color.danger, wordBreak: 'break-word' },
})

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  variant = 'danger',
  busy,
  onConfirm,
  onCancel,
}: {
  title: string
  message: ReactNode
  confirmLabel: string
  variant?: 'danger' | 'primary'
  busy?: boolean
  /** A rejection keeps the dialog open and is shown in it. */
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const confirm = async () => {
    setError(null)
    try {
      await onConfirm()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()} title={title}>
      <p {...stylex.props(styles.message)}>{message}</p>
      {error ? (
        <div role="alert" {...stylex.props(styles.error)}>
          {error}
        </div>
      ) : null}
      <DialogFooter>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant={variant} disabled={busy} onClick={() => void confirm()}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

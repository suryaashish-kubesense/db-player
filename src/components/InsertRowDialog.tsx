import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { errorMessage } from '~/lib/format'
import type { Column, RowValues } from '~/lib/types'
import { color } from '../tokens.stylex'
import { Button } from './ui/Button'
import { Dialog, DialogFooter } from './ui/Dialog'
import { Field } from './ui/Field'
import { Input } from './ui/Input'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 10 },
  hint: { fontSize: 11, color: color.muted, margin: 0 },
  error: { fontSize: 12, color: color.danger, wordBreak: 'break-word' },
})

export function InsertRowDialog({
  columns,
  initialValues,
  initialError,
  onInsert,
  onClose,
}: {
  columns: Column[]
  /** Starting text per column, for a row that is being retried or copied. */
  initialValues?: Record<string, string>
  initialError?: string
  onInsert: (values: RowValues) => Promise<void>
  onClose: () => void
}) {
  const [values, setValues] = useState<Record<string, string>>(initialValues ?? {})
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [submitting, setSubmitting] = useState(false)

  const submit = async () => {
    if (submitting) return
    const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))
    setSubmitting(true)
    setError(null)
    try {
      await onInsert(filled)
      onClose()
    } catch (e) {
      setError(errorMessage(e))
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Add row">
      <form
        {...stylex.props(styles.form)}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <p {...stylex.props(styles.hint)}>Leave a field empty to use its default (or NULL).</p>
        {columns.map((c) => (
          <Field
            key={c.name}
            label={`${c.name}  ${c.type}${c.default ? `  default: ${c.default}` : ''}`}
          >
            <Input
              mono
              aria-label={c.name}
              value={values[c.name] ?? ''}
              onChange={(e) => setValues({ ...values, [c.name]: e.target.value })}
            />
          </Field>
        ))}
        {error ? (
          <div role="alert" {...stylex.props(styles.error)}>
            {error}
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            Insert row
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

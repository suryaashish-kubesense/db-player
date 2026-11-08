import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { color } from '../../tokens.stylex'

const styles = stylex.create({
  field: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  label: { fontSize: 11, color: color.muted },
  error: { fontSize: 11, color: color.danger },
})

export function Field({
  label,
  error,
  children,
}: {
  label: string
  error?: string
  children: ReactNode
}) {
  return (
    <label {...stylex.props(styles.field)}>
      <span {...stylex.props(styles.label)}>{label}</span>
      {children}
      {error ? <span {...stylex.props(styles.error)}>{error}</span> : null}
    </label>
  )
}

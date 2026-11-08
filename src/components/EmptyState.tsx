import * as stylex from '@stylexjs/stylex'
import { color } from '../tokens.stylex'

const styles = stylex.create({
  wrap: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 24,
    textAlign: 'center',
  },
  title: { fontSize: 14, fontWeight: 600 },
  hint: {
    fontSize: 12,
    color: color.muted,
    maxWidth: 520,
    lineHeight: 1.5,
    wordBreak: 'break-word',
  },
  danger: { color: color.danger },
})

export function EmptyState({
  title,
  hint,
  danger,
}: {
  title: string
  hint: string
  danger?: boolean
}) {
  return (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.title)}>{title}</div>
      <div {...stylex.props(styles.hint, danger && styles.danger)}>{hint}</div>
    </div>
  )
}

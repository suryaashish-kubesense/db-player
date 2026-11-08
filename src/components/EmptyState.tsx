import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { color, fontSize, radius, space } from '../tokens.stylex'

const styles = stylex.create({
  wrap: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s1,
    padding: space.s6,
    textAlign: 'center',
  },
  icon: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 40,
    height: 40,
    marginBottom: space.s2,
    color: color.muted,
    backgroundColor: color.raised,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.border,
  },
  iconDanger: { color: color.danger },
  title: { fontSize: fontSize.md, fontWeight: 600 },
  hint: {
    fontSize: fontSize.xs,
    color: color.muted,
    maxWidth: 420,
    lineHeight: 1.5,
    wordBreak: 'break-word',
  },
  danger: { color: color.danger },
  action: { marginTop: space.s3 },
})

export function EmptyState({
  icon,
  title,
  hint,
  danger,
  action,
}: {
  icon?: ReactNode
  title: string
  hint: string
  danger?: boolean
  action?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.wrap)}>
      {icon ? <div {...stylex.props(styles.icon, danger && styles.iconDanger)}>{icon}</div> : null}
      <div {...stylex.props(styles.title)}>{title}</div>
      <div {...stylex.props(styles.hint, danger && styles.danger)}>{hint}</div>
      {action ? <div {...stylex.props(styles.action)}>{action}</div> : null}
    </div>
  )
}

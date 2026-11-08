import * as stylex from '@stylexjs/stylex'
import { color, radius } from '../tokens.stylex'

const pulse = stylex.keyframes({
  '0%, 100%': { opacity: 0.4 },
  '50%': { opacity: 1 },
})

const styles = stylex.create({
  wrap: { flex: 1, display: 'flex', flexDirection: 'column', gap: 10, padding: 16 },
  line: {
    height: 14,
    borderRadius: radius.sm,
    backgroundColor: color.raised,
    animationName: pulse,
    animationDuration: '1.4s',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
  },
  title: { width: 220, height: 18 },
  short: { width: '45%' },
  medium: { width: '70%' },
  long: { width: '100%' },
})

export function PendingPane() {
  return (
    <div role="status" aria-label="Loading" {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.line, styles.title)} />
      <div {...stylex.props(styles.line, styles.long)} />
      <div {...stylex.props(styles.line, styles.long)} />
      <div {...stylex.props(styles.line, styles.medium)} />
      <div {...stylex.props(styles.line, styles.short)} />
    </div>
  )
}

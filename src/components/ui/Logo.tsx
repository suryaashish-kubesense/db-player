import * as stylex from '@stylexjs/stylex'
import { color } from '../../tokens.stylex'

const styles = stylex.create({
  logo: { display: 'block', flexShrink: 0, width: 16, height: 16 },
  tile: { fill: color.logoTile },
})

export function Logo() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" {...stylex.props(styles.logo)}>
      <rect width="64" height="64" rx="14" {...stylex.props(styles.tile)} />
      <rect x="15" y="11" width="12" height="6" rx="3" fill="#ef4444" />
      <rect x="15" y="20" width="24" height="6" rx="3" fill="#f97316" />
      <rect x="15" y="29" width="36" height="6" rx="3" fill="#eab308" />
      <rect x="15" y="38" width="24" height="6" rx="3" fill="#22c55e" />
      <rect x="15" y="47" width="12" height="6" rx="3" fill="#3b82f6" />
    </svg>
  )
}

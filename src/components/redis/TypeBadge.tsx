import * as stylex from '@stylexjs/stylex'
import { color, font, radius } from '../../tokens.stylex'

const styles = stylex.create({
  badge: {
    flexShrink: 0,
    minWidth: 46,
    paddingInline: 6,
    paddingBlock: 1,
    fontFamily: font.mono,
    fontSize: 10.5,
    lineHeight: '16px',
    textAlign: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.border,
    backgroundColor: color.raised,
    color: color.muted,
  },
  string: { color: color.synString },
  hash: { color: color.synType },
  list: { color: color.synKeyword },
  set: { color: color.synFunction },
  zset: { color: color.synNumber },
  stream: { color: color.synComment },
  json: { color: color.synString },
})

const TONES: Record<string, (typeof styles)[keyof typeof styles] | undefined> = {
  string: styles.string,
  hash: styles.hash,
  list: styles.list,
  set: styles.set,
  zset: styles.zset,
  stream: styles.stream,
  json: styles.json,
}

export function TypeBadge({ type }: { type: string }) {
  return <span {...stylex.props(styles.badge, TONES[type])}>{type}</span>
}

import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { color, font, radius } from '../../tokens.stylex'

const styles = stylex.create({
  kbd: {
    display: 'inline-flex',
    alignItems: 'center',
    height: 16,
    paddingInline: 4,
    fontFamily: font.sans,
    fontSize: 11,
    fontWeight: 500,
    color: color.muted,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
  },
})

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd {...stylex.props(styles.kbd)}>{children}</kbd>
}

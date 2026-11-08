import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { font } from '../../tokens.stylex'

const styles = stylex.create({
  num: { fontFamily: font.mono, fontVariantNumeric: 'tabular-nums' },
})

export function Num({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.num)}>{children}</span>
}

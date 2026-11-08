import * as stylex from '@stylexjs/stylex'
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip'
import type { ReactElement } from 'react'
import { color, radius } from '../../tokens.stylex'

const styles = stylex.create({
  positioner: { zIndex: 70 },
  popup: {
    paddingBlock: 4,
    paddingInline: 8,
    fontSize: 11,
    backgroundColor: color.raised,
    color: color.text,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    maxWidth: 280,
  },
})

export function Tooltip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <BaseTooltip.Provider delay={300}>
      <BaseTooltip.Root>
        <BaseTooltip.Trigger render={children} />
        <BaseTooltip.Portal>
          <BaseTooltip.Positioner sideOffset={6} {...stylex.props(styles.positioner)}>
            <BaseTooltip.Popup {...stylex.props(styles.popup)}>{label}</BaseTooltip.Popup>
          </BaseTooltip.Positioner>
        </BaseTooltip.Portal>
      </BaseTooltip.Root>
    </BaseTooltip.Provider>
  )
}

import * as stylex from '@stylexjs/stylex'
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip'
import type { ReactElement, ReactNode } from 'react'
import { color, duration, ease, fontSize, radius } from '../../tokens.stylex'

const styles = stylex.create({
  positioner: { zIndex: 70 },
  popup: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingBlock: 4,
    paddingInline: 8,
    fontSize: fontSize.xs,
    backgroundColor: color.raised,
    color: color.text,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    boxShadow: `0 8px 20px -6px ${color.shadow}`,
    maxWidth: 280,
    transformOrigin: 'var(--transform-origin)',
    opacity: { default: 1, '[data-starting-style]': 0, '[data-ending-style]': 0 },
    transform: {
      default: 'scale(1)',
      '[data-starting-style]': 'scale(0.95)',
      '[data-ending-style]': 'scale(0.95)',
    },
    transitionProperty: 'opacity, transform',
    transitionDuration: {
      default: duration.popup,
      '[data-instant]': '0ms',
      '[data-ending-style]': duration.exit,
    },
    transitionTimingFunction: ease.out,
  },
})

/** One provider for the app, so a tooltip opened right after another shows instantly. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <BaseTooltip.Provider delay={400} closeDelay={0}>
      {children}
    </BaseTooltip.Provider>
  )
}

export function Tooltip({
  label,
  hint,
  children,
}: {
  label: string
  hint?: ReactNode
  children: ReactElement
}) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={6} {...stylex.props(styles.positioner)}>
          <BaseTooltip.Popup {...stylex.props(styles.popup)}>
            {label}
            {hint}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  )
}

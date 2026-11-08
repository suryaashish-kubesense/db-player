import * as stylex from '@stylexjs/stylex'
import { color, duration, ease, radius } from '../../tokens.stylex'

export const popup = stylex.create({
  positioner: { zIndex: 60 },
  surface: {
    padding: 4,
    backgroundColor: color.raised,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    boxShadow: `0 1px 2px ${color.shadow}, 0 12px 32px -8px ${color.shadow}`,
    outline: 'none',
    transformOrigin: 'var(--transform-origin)',
    opacity: { default: 1, '[data-starting-style]': 0, '[data-ending-style]': 0 },
    transform: {
      default: 'scale(1)',
      '[data-starting-style]': 'scale(0.95)',
      '[data-ending-style]': 'scale(0.95)',
    },
    transitionProperty: 'opacity, transform',
    transitionDuration: { default: duration.popup, '[data-ending-style]': duration.exit },
    transitionTimingFunction: ease.out,
  },
})

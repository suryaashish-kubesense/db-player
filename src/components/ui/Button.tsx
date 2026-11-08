import * as stylex from '@stylexjs/stylex'
import { Button as BaseButton } from '@base-ui/react/button'
import type { ComponentProps } from 'react'
import { color, duration, ease, font, fontSize, media, radius, size } from '../../tokens.stylex'

const styles = stylex.create({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: size.row,
    paddingInline: 10,
    fontFamily: font.sans,
    fontSize: fontSize.xs,
    fontWeight: 500,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    cursor: { default: 'pointer', ':disabled': 'default' },
    whiteSpace: 'nowrap',
    userSelect: 'none',
    transitionProperty: 'background-color, border-color, color, transform',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    transform: { default: 'none', ':active:not(:disabled)': 'scale(0.97)' },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: 1,
    opacity: { default: 1, ':disabled': 0.45 },
  },
  primary: {
    backgroundColor: {
      default: color.primary,
      ':hover:not(:disabled)': { default: null, [media.hover]: color.primaryHover },
    },
    borderColor: color.primary,
    color: color.onPrimary,
  },
  secondary: {
    backgroundColor: {
      default: color.raised,
      ':hover:not(:disabled)': { default: null, [media.hover]: color.active },
    },
    borderColor: color.borderStrong,
    color: color.text,
  },
  ghost: {
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:disabled)': { default: null, [media.hover]: color.hover },
      '[data-popup-open]': color.hover,
    },
    borderColor: 'transparent',
    color: color.text,
  },
  danger: {
    backgroundColor: {
      default: color.bg,
      ':hover:not(:disabled)': { default: null, [media.hover]: color.dangerBg },
    },
    borderColor: color.danger,
    color: color.danger,
  },
  icon: { width: size.row, paddingInline: 0 },
  small: { height: size.rowSm, paddingInline: 8 },
  smallIcon: { width: size.rowSm, paddingInline: 0 },
  fill: { width: '100%' },
})

type Props = Omit<ComponentProps<typeof BaseButton>, 'className' | 'style'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  icon?: boolean
  small?: boolean
  fill?: boolean
}

export function Button({ variant = 'secondary', icon, small, fill, ...rest }: Props) {
  return (
    <BaseButton
      {...rest}
      {...stylex.props(
        styles.base,
        styles[variant],
        small && styles.small,
        icon && (small ? styles.smallIcon : styles.icon),
        fill && styles.fill,
      )}
    />
  )
}

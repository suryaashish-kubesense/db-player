import * as stylex from '@stylexjs/stylex'
import { Button as BaseButton } from '@base-ui/react/button'
import type { ComponentProps } from 'react'
import { color, font, radius } from '../../tokens.stylex'

const styles = stylex.create({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 28,
    paddingInline: 10,
    fontFamily: font.sans,
    fontSize: 12,
    fontWeight: 500,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    userSelect: 'none',
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    opacity: { default: 1, ':disabled': 0.45 },
  },
  primary: {
    backgroundColor: { default: color.primary, ':hover:not(:disabled)': color.primaryHover },
    borderColor: color.primary,
    color: color.onPrimary,
  },
  secondary: {
    backgroundColor: { default: color.raised, ':hover:not(:disabled)': color.active },
    borderColor: color.borderStrong,
    color: color.text,
  },
  ghost: {
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': color.hover },
    borderColor: 'transparent',
    color: color.text,
  },
  danger: {
    backgroundColor: { default: color.bg, ':hover:not(:disabled)': color.dangerBg },
    borderColor: color.danger,
    color: color.danger,
  },
  icon: { width: 28, paddingInline: 0 },
  small: { height: 22, paddingInline: 6, fontSize: 11 },
})

type Props = Omit<ComponentProps<typeof BaseButton>, 'className' | 'style'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  icon?: boolean
  small?: boolean
}

export function Button({ variant = 'secondary', icon, small, ...rest }: Props) {
  return (
    <BaseButton
      {...rest}
      {...stylex.props(styles.base, styles[variant], icon && styles.icon, small && styles.small)}
    />
  )
}

import * as stylex from '@stylexjs/stylex'
import { Input as BaseInput } from '@base-ui/react/input'
import type { ComponentProps, Ref } from 'react'
import { color, duration, ease, font, fontSize, radius, size } from '../../tokens.stylex'

const styles = stylex.create({
  input: {
    width: '100%',
    height: size.row,
    paddingInline: 8,
    fontFamily: font.sans,
    fontSize: fontSize.xs,
    backgroundColor: color.surface,
    color: color.text,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: color.borderStrong, ':focus': color.primary },
    outline: 'none',
    transitionProperty: 'border-color, background-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    '::placeholder': { color: color.faint },
  },
  mono: { fontFamily: font.mono, fontVariantNumeric: 'tabular-nums' },
})

type Props = Omit<ComponentProps<typeof BaseInput>, 'className' | 'style'> & {
  mono?: boolean
  inputRef?: Ref<HTMLInputElement>
}

export function Input({ mono, inputRef, ...rest }: Props) {
  return <BaseInput ref={inputRef} {...rest} {...stylex.props(styles.input, mono && styles.mono)} />
}

const textareaStyles = stylex.create({
  area: {
    width: '100%',
    resize: 'none',
    padding: 10,
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    lineHeight: 1.6,
    backgroundColor: color.surface,
    color: color.text,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: color.borderStrong, ':focus': color.primary },
    outline: 'none',
    transitionProperty: 'border-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
  },
  fill: { height: '100%' },
})

export function Textarea({
  textareaRef,
  fill,
  ...rest
}: Omit<ComponentProps<'textarea'>, 'className' | 'style'> & {
  textareaRef?: Ref<HTMLTextAreaElement>
  /** Stretch to the parent's height. */
  fill?: boolean
}) {
  return (
    <textarea
      ref={textareaRef}
      spellCheck={false}
      {...rest}
      {...stylex.props(textareaStyles.area, fill && textareaStyles.fill)}
    />
  )
}

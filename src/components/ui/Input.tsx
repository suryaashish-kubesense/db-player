import * as stylex from '@stylexjs/stylex'
import { Input as BaseInput } from '@base-ui/react/input'
import type { ComponentProps, Ref } from 'react'
import { color, font, radius } from '../../tokens.stylex'

const styles = stylex.create({
  input: {
    width: '100%',
    height: 28,
    paddingInline: 8,
    fontFamily: font.sans,
    fontSize: 12,
    backgroundColor: color.surface,
    color: color.text,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: color.borderStrong, ':focus': color.borderLight },
    outline: 'none',
    '::placeholder': { color: color.faint },
  },
  mono: { fontFamily: font.mono },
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
    fontSize: 12,
    lineHeight: 1.55,
    backgroundColor: color.surface,
    color: color.text,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: color.borderStrong, ':focus': color.borderLight },
    outline: 'none',
  },
})

export function Textarea({
  textareaRef,
  ...rest
}: Omit<ComponentProps<'textarea'>, 'className' | 'style'> & {
  textareaRef?: Ref<HTMLTextAreaElement>
}) {
  return (
    <textarea
      ref={textareaRef}
      spellCheck={false}
      {...rest}
      {...stylex.props(textareaStyles.area)}
    />
  )
}

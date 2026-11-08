import * as stylex from '@stylexjs/stylex'
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { color, radius } from '../../tokens.stylex'

const styles = stylex.create({
  row: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' },
  box: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 16,
    height: 16,
    padding: 0,
    backgroundColor: color.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.primary,
    color: color.primary,
    cursor: 'pointer',
  },
})

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  ariaLabel,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  label?: string
  ariaLabel?: string
}) {
  return (
    <label {...stylex.props(styles.row)}>
      <BaseCheckbox.Root
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={ariaLabel ?? label}
        {...stylex.props(styles.box)}
      >
        <BaseCheckbox.Indicator>
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <path d="M2 5.2 4.2 7.4 8 2.8" />
          </svg>
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      {label}
    </label>
  )
}

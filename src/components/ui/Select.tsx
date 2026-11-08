import * as stylex from '@stylexjs/stylex'
import { Select as BaseSelect } from '@base-ui/react/select'
import { color, duration, ease, font, fontSize, radius, size } from '../../tokens.stylex'
import { popup } from './popupStyles'

const styles = stylex.create({
  trigger: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    borderColor: { default: color.borderStrong, ':focus-visible': color.primary },
    outline: 'none',
    cursor: 'pointer',
    transitionProperty: 'border-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
  },
  popup: { minWidth: 'var(--anchor-width)', maxHeight: 280, overflowY: 'auto' },
  item: {
    display: 'flex',
    alignItems: 'center',
    height: size.row,
    paddingInline: 8,
    fontSize: fontSize.xs,
    borderRadius: radius.sm,
    cursor: 'default',
    outline: 'none',
    backgroundColor: { default: 'transparent', '[data-highlighted]': color.active },
  },
})

export type SelectOption<T extends string> = { value: T; label: string }

export function Select<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
}: {
  value: T
  onValueChange: (value: T) => void
  options: SelectOption<T>[]
  ariaLabel: string
}) {
  return (
    <BaseSelect.Root
      value={value}
      onValueChange={(v) => {
        if (v !== null) onValueChange(v as T)
      }}
      items={options}
    >
      <BaseSelect.Trigger aria-label={ariaLabel} {...stylex.props(styles.trigger)}>
        <BaseSelect.Value />
        <BaseSelect.Icon>
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <path d="m2 3.5 3 3 3-3" />
          </svg>
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={4} {...stylex.props(popup.positioner)}>
          <BaseSelect.Popup {...stylex.props(popup.surface, styles.popup)}>
            {options.map((o) => (
              <BaseSelect.Item key={o.value} value={o.value} {...stylex.props(styles.item)}>
                <BaseSelect.ItemText>{o.label}</BaseSelect.ItemText>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  )
}

import * as stylex from '@stylexjs/stylex'
import { Select as BaseSelect } from '@base-ui/react/select'
import { color, font, radius } from '../../tokens.stylex'

const styles = stylex.create({
  trigger: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    borderColor: { default: color.borderStrong, ':focus-visible': color.borderLight },
    outline: 'none',
    cursor: 'pointer',
  },
  positioner: { zIndex: 60 },
  popup: {
    minWidth: 'var(--anchor-width)',
    padding: 4,
    backgroundColor: color.raised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    boxShadow: '0 12px 32px rgba(0,0,0,0.7)',
    maxHeight: 280,
    overflowY: 'auto',
  },
  item: {
    display: 'flex',
    alignItems: 'center',
    height: 26,
    paddingInline: 8,
    fontSize: 12,
    borderRadius: radius.sm,
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: {
      default: 'transparent',
      ':hover': color.active,
      '[data-highlighted]': color.active,
    },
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
        <BaseSelect.Positioner sideOffset={4} {...stylex.props(styles.positioner)}>
          <BaseSelect.Popup {...stylex.props(styles.popup)}>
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

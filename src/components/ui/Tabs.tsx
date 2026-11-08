import * as stylex from '@stylexjs/stylex'
import { Tabs as BaseTabs } from '@base-ui/react/tabs'
import type { ReactNode } from 'react'
import { color, duration, ease, fontSize, media } from '../../tokens.stylex'

const styles = stylex.create({
  root: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  list: {
    display: 'flex',
    gap: 2,
    paddingInline: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
    flexShrink: 0,
  },
  tab: {
    height: 32,
    paddingInline: 10,
    fontSize: fontSize.xs,
    fontWeight: 500,
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderBottomWidth: 2,
    borderBottomStyle: 'solid',
    borderBottomColor: { default: 'transparent', '[data-active]': color.primary },
    color: {
      default: color.muted,
      '[data-active]': color.text,
      ':hover': { default: null, [media.hover]: color.text },
    },
    transitionProperty: 'color, border-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    cursor: 'pointer',
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -2,
  },
  panel: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
})

export type TabItem<T extends string> = { value: T; label: string; content: ReactNode }

export function Tabs<T extends string>({
  value,
  onValueChange,
  items,
}: {
  value: T
  onValueChange: (value: T) => void
  items: TabItem<T>[]
}) {
  return (
    <BaseTabs.Root
      value={value}
      onValueChange={(v) => onValueChange(v as T)}
      {...stylex.props(styles.root)}
    >
      <BaseTabs.List {...stylex.props(styles.list)}>
        {items.map((t) => (
          <BaseTabs.Tab key={t.value} value={t.value} {...stylex.props(styles.tab)}>
            {t.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      {items.map((t) => (
        <BaseTabs.Panel key={t.value} value={t.value} {...stylex.props(styles.panel)}>
          {t.content}
        </BaseTabs.Panel>
      ))}
    </BaseTabs.Root>
  )
}

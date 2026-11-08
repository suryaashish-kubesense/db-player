import * as stylex from '@stylexjs/stylex'
import { ContextMenu } from '@base-ui/react/context-menu'
import { Menu } from '@base-ui/react/menu'
import type { ReactElement, ReactNode } from 'react'
import { color, fontSize, radius, size } from '../../tokens.stylex'
import { ChevronRight } from './icons'
import { popup } from './popupStyles'

const styles = stylex.create({
  surface: { minWidth: 176 },
  item: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    height: size.row,
    paddingInline: 8,
    fontSize: fontSize.xs,
    color: color.text,
    borderRadius: radius.sm,
    cursor: 'default',
    outline: 'none',
    userSelect: 'none',
    backgroundColor: {
      default: 'transparent',
      '[data-highlighted]': color.active,
      '[data-popup-open]': color.active,
    },
  },
  danger: { color: color.danger },
  chevron: { color: color.muted, display: 'flex' },
  hint: { color: color.muted },
  separator: { height: 1, marginBlock: 4, marginInline: -4, backgroundColor: color.border },
  area: { display: 'contents' },
})

export type MenuEntry =
  | { type?: 'item'; label: string; onSelect: () => void; danger?: boolean; hint?: string }
  | { type: 'submenu'; label: string; entries: MenuEntry[] }
  | { type: 'separator' }

type Parts = typeof Menu | typeof ContextMenu

function Entries({ entries, parts }: { entries: MenuEntry[]; parts: Parts }) {
  return entries.map((entry, i) => {
    if (entry.type === 'separator')
      return <parts.Separator key={i} {...stylex.props(styles.separator)} />
    if (entry.type === 'submenu') {
      return (
        <parts.SubmenuRoot key={`${i}:${entry.label}`}>
          <parts.SubmenuTrigger {...stylex.props(styles.item)}>
            {entry.label}
            <span {...stylex.props(styles.chevron)}>
              <ChevronRight />
            </span>
          </parts.SubmenuTrigger>
          <parts.Portal>
            <parts.Positioner sideOffset={4} {...stylex.props(popup.positioner)}>
              <parts.Popup {...stylex.props(popup.surface, styles.surface)}>
                <Entries entries={entry.entries} parts={parts} />
              </parts.Popup>
            </parts.Positioner>
          </parts.Portal>
        </parts.SubmenuRoot>
      )
    }
    return (
      <parts.Item
        key={`${i}:${entry.label}`}
        onClick={entry.onSelect}
        {...stylex.props(styles.item, entry.danger && styles.danger)}
      >
        {entry.label}
        {entry.hint ? <span {...stylex.props(styles.hint)}>{entry.hint}</span> : null}
      </parts.Item>
    )
  })
}

export function DropdownMenu({
  trigger,
  entries,
}: {
  trigger: ReactElement
  entries: MenuEntry[]
}) {
  return (
    <Menu.Root>
      <Menu.Trigger render={trigger} />
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={4} {...stylex.props(popup.positioner)}>
          <Menu.Popup {...stylex.props(popup.surface, styles.surface)}>
            <Entries entries={entries} parts={Menu} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

export function ContextMenuArea({
  entries,
  children,
}: {
  entries: MenuEntry[]
  children: ReactNode
}) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger {...stylex.props(styles.area)}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner {...stylex.props(popup.positioner)}>
          <ContextMenu.Popup {...stylex.props(popup.surface, styles.surface)}>
            <Entries entries={entries} parts={ContextMenu} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

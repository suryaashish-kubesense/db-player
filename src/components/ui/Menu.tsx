import * as stylex from '@stylexjs/stylex'
import { ContextMenu } from '@base-ui/react/context-menu'
import { Menu } from '@base-ui/react/menu'
import type { ReactElement, ReactNode } from 'react'
import { color, radius } from '../../tokens.stylex'

const styles = stylex.create({
  positioner: { zIndex: 60 },
  popup: {
    minWidth: 170,
    padding: 4,
    backgroundColor: color.raised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    boxShadow: `0 12px 32px ${color.shadow}`,
  },
  item: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 26,
    paddingInline: 8,
    fontSize: 12,
    borderRadius: radius.sm,
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: 'transparent', '[data-highlighted]': color.active },
  },
  danger: { color: color.danger },
  separator: { height: 1, marginBlock: 4, backgroundColor: color.border },
  area: { display: 'contents' },
})

export type MenuEntry =
  | { type?: 'item'; label: string; onSelect: () => void; danger?: boolean }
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
            <span aria-hidden>›</span>
          </parts.SubmenuTrigger>
          <parts.Portal>
            <parts.Positioner sideOffset={4} {...stylex.props(styles.positioner)}>
              <parts.Popup {...stylex.props(styles.popup)}>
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
        <Menu.Positioner align="start" sideOffset={4} {...stylex.props(styles.positioner)}>
          <Menu.Popup {...stylex.props(styles.popup)}>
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
        <ContextMenu.Positioner {...stylex.props(styles.positioner)}>
          <ContextMenu.Popup {...stylex.props(styles.popup)}>
            <Entries entries={entries} parts={ContextMenu} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

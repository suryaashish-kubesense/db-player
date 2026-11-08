import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useRef, useState, type ReactNode } from 'react'
import { EXPLORER_DEFAULT, WIDTH_MAX, WIDTH_MIN, useLayout } from '~/lib/layout'
import { color, duration, ease, fontSize, media, radius, size, space } from '../tokens.stylex'
import { Button } from './ui/Button'
import { Refresh, Terminal } from './ui/icons'
import { Input } from './ui/Input'
import { Kbd } from './ui/Kbd'
import { ResizeHandle } from './ui/ResizeHandle'
import { Tooltip } from './ui/Tooltip'

export const explorerStyles = stylex.create({
  explorer: {
    position: 'relative',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    backgroundColor: color.bg,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
  },
  width: (w: number) => ({ width: w }),
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    height: size.bar,
    paddingLeft: space.s3,
    paddingRight: space.s2,
    flexShrink: 0,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize.sm,
    fontWeight: 600,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  filter: { paddingInline: space.s2, paddingBottom: space.s2, flexShrink: 0 },
  nav: { paddingInline: space.s2, paddingBottom: space.s1, flexShrink: 0 },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    height: size.row,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: radius.md,
    color: color.text,
    textAlign: 'left',
    textDecoration: 'none',
    fontSize: fontSize.sm,
    fontWeight: 400,
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -1,
  },
  tree: { flex: 1, overflowY: 'auto', paddingInline: space.s2, paddingBottom: space.s3 },
  dbRow: { fontWeight: 500 },
  tableRow: { paddingLeft: 26, color: color.muted },
  tableActive: { backgroundColor: color.active, color: color.text },
  icon: { display: 'flex', color: color.muted },
  chevron: {
    display: 'flex',
    color: color.muted,
    transform: 'rotate(0deg)',
    transitionProperty: 'transform',
    transitionDuration: duration.popup,
    transitionTimingFunction: ease.out,
  },
  chevronOpen: { transform: 'rotate(90deg)' },
  label: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  view: { fontSize: 11, color: color.muted },
  note: { paddingBlock: space.s1, paddingLeft: 26, fontSize: fontSize.xs, color: color.muted },
  error: {
    padding: space.s3,
    fontSize: fontSize.xs,
    color: color.danger,
    lineHeight: 1.45,
    wordBreak: 'break-word',
  },
})

const styles = explorerStyles

/**
 * The explorer's chrome: title, reload, filter, the console button and the resize handle. `children`
 * receives the debounced filter text and draws the tree.
 */
export function ExplorerFrame({
  title,
  reloadLabel,
  onReload,
  filterLabel,
  openLabel,
  onOpen,
  children,
}: {
  title: string
  reloadLabel: string
  onReload: () => void
  filterLabel: string
  openLabel: string
  onOpen: () => void
  children: (filter: string) => ReactNode
}) {
  const { layout, update } = useLayout()
  const [filterText, setFilterText] = useState('')
  const [filter] = useDebouncedValue(filterText, { wait: 250 })
  const filterRef = useRef<HTMLInputElement>(null)

  useHotkey('Mod+K', () => filterRef.current?.focus())

  return (
    <nav
      {...stylex.props(styles.explorer, styles.width(layout.explorerWidth))}
      aria-label="Explorer"
    >
      <div {...stylex.props(styles.header)}>
        <span {...stylex.props(styles.title)}>{title}</span>
        <Tooltip label={reloadLabel}>
          <Button variant="ghost" icon aria-label="Reload" onClick={onReload}>
            <Refresh />
          </Button>
        </Tooltip>
      </div>
      <div {...stylex.props(styles.filter)}>
        <Input
          inputRef={filterRef}
          placeholder="Filter…"
          aria-label={filterLabel}
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
      </div>
      <div {...stylex.props(styles.nav)}>
        <button type="button" onClick={onOpen} {...stylex.props(styles.row)}>
          <span {...stylex.props(styles.icon)}>
            <Terminal />
          </span>
          <span {...stylex.props(styles.label)}>{openLabel}</span>
          <Kbd>⌥T</Kbd>
        </button>
      </div>
      <div {...stylex.props(styles.tree)}>{children(filter)}</div>
      <ResizeHandle
        label="Resize explorer"
        value={layout.explorerWidth}
        min={WIDTH_MIN}
        max={WIDTH_MAX}
        defaultValue={EXPLORER_DEFAULT}
        onChange={(w, commit) => update({ explorerWidth: w }, commit)}
      />
    </nav>
  )
}

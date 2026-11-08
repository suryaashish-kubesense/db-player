import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useDebouncedValue } from '@tanstack/react-pacer'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { useWorkspaceActions } from '~/lib/workspace'
import { errorMessage } from '~/lib/format'
import { EXPLORER_DEFAULT, WIDTH_MAX, WIDTH_MIN, useLayout } from '~/lib/layout'
import { databasesQuery, tablesQuery } from '~/lib/queries'
import type { ConnectionSummary } from '~/lib/types'
import { color, duration, ease, fontSize, media, radius, size, space } from '../tokens.stylex'
import { Button } from './ui/Button'
import { ChevronRight, Database, Refresh, Table, Terminal } from './ui/icons'
import { Input } from './ui/Input'
import { Kbd } from './ui/Kbd'
import { ResizeHandle } from './ui/ResizeHandle'
import { Tooltip } from './ui/Tooltip'

const styles = stylex.create({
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

type ActiveTable = { database: string; table: string }

function Tables({
  connectionId,
  database,
  filter,
  activeTable,
}: {
  connectionId: string
  database: string
  filter: string
  activeTable: ActiveTable | null
}) {
  const actions = useWorkspaceActions()
  const tables = useQuery(tablesQuery(connectionId, database))
  if (tables.isPending) return <div {...stylex.props(styles.note)}>Loading…</div>
  if (tables.isError) return <div {...stylex.props(styles.error)}>{errorMessage(tables.error)}</div>
  const needle = filter.toLowerCase()
  const visible = tables.data.filter((t) => t.name.toLowerCase().includes(needle))
  if (visible.length === 0)
    return <div {...stylex.props(styles.note)}>{needle ? 'No matches' : 'No tables'}</div>
  return visible.map((t) => (
    <button
      key={t.name}
      type="button"
      onClick={() => void actions.openTable(connectionId, database, t.name)}
      {...stylex.props(
        styles.row,
        styles.tableRow,
        activeTable?.database === database && activeTable.table === t.name && styles.tableActive,
      )}
    >
      <Table />
      <span {...stylex.props(styles.label)}>{t.name}</span>
      {t.isView ? <span {...stylex.props(styles.view)}>view</span> : null}
    </button>
  ))
}

export function Explorer({
  connection,
  activeTable,
}: {
  connection: ConnectionSummary
  activeTable: ActiveTable | null
}) {
  const actions = useWorkspaceActions()
  const qc = useQueryClient()
  const { layout, update } = useLayout()
  const databases = useQuery(databasesQuery(connection.id))
  const [filterText, setFilterText] = useState('')
  const [filter] = useDebouncedValue(filterText, { wait: 250 })
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const filterRef = useRef<HTMLInputElement>(null)

  useHotkey('Mod+K', () => filterRef.current?.focus())

  const isOpen = (db: string) =>
    toggled[db] ?? (db === activeTable?.database || db === connection.database)
  const needle = filter.toLowerCase()
  const visibleDbs = (databases.data ?? []).filter(
    (db) => isOpen(db) || db.toLowerCase().includes(needle),
  )

  return (
    <nav
      {...stylex.props(styles.explorer, styles.width(layout.explorerWidth))}
      aria-label="Explorer"
    >
      <div {...stylex.props(styles.header)}>
        <span {...stylex.props(styles.title)}>{connection.name}</span>
        <Tooltip label="Reload databases and tables">
          <Button
            variant="ghost"
            icon
            aria-label="Reload"
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ['databases', connection.id] })
              void qc.invalidateQueries({ queryKey: ['tables', connection.id] })
              void qc.invalidateQueries({ queryKey: ['sqlSchema', connection.id] })
            }}
          >
            <Refresh />
          </Button>
        </Tooltip>
      </div>
      <div {...stylex.props(styles.filter)}>
        <Input
          inputRef={filterRef}
          placeholder="Filter…"
          aria-label="Filter databases and tables"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
      </div>
      <div {...stylex.props(styles.nav)}>
        <button
          type="button"
          onClick={() => void actions.openSql(connection.id)}
          {...stylex.props(styles.row)}
        >
          <span {...stylex.props(styles.icon)}>
            <Terminal />
          </span>
          <span {...stylex.props(styles.label)}>SQL editor</span>
          <Kbd>⌥T</Kbd>
        </button>
      </div>
      <div {...stylex.props(styles.tree)}>
        {databases.isPending ? <div {...stylex.props(styles.note)}>Connecting…</div> : null}
        {databases.isError ? (
          <div {...stylex.props(styles.error)}>{errorMessage(databases.error)}</div>
        ) : null}
        {visibleDbs.map((db) => (
          <div key={db}>
            <button
              type="button"
              aria-expanded={isOpen(db)}
              {...stylex.props(styles.row, styles.dbRow)}
              onClick={() => setToggled({ ...toggled, [db]: !isOpen(db) })}
            >
              <span {...stylex.props(styles.chevron, isOpen(db) && styles.chevronOpen)}>
                <ChevronRight />
              </span>
              <span {...stylex.props(styles.icon)}>
                <Database />
              </span>
              <span {...stylex.props(styles.label)}>{db}</span>
            </button>
            {isOpen(db) ? (
              <Tables
                connectionId={connection.id}
                database={db}
                filter={filter}
                activeTable={activeTable}
              />
            ) : null}
          </div>
        ))}
      </div>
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

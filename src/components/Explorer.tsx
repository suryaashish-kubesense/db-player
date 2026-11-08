import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useDebouncedValue } from '@tanstack/react-pacer'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { errorMessage } from '~/lib/format'
import { databasesQuery, tablesQuery } from '~/lib/queries'
import type { ConnectionSummary } from '~/lib/types'
import { color, font, radius } from '../tokens.stylex'
import { Button } from './ui/Button'
import { ChevronDown, ChevronRight, Database, Refresh, Table, Terminal } from './ui/icons'
import { Input } from './ui/Input'
import { Tooltip } from './ui/Tooltip'
import { useQueryClient } from '@tanstack/react-query'

const styles = stylex.create({
  explorer: {
    width: 240,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    backgroundColor: color.bg,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingInline: 12,
    flexShrink: 0,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontWeight: 600,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  filter: { paddingInline: 10, paddingBottom: 8, flexShrink: 0 },
  sqlLink: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 28,
    marginInline: 6,
    paddingInline: 6,
    borderRadius: radius.sm,
    color: color.text,
    textDecoration: 'none',
    backgroundColor: { default: 'transparent', ':hover': color.hover },
  },
  active: { backgroundColor: color.active },
  tree: { flex: 1, overflowY: 'auto', padding: 6 },
  dbRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    height: 26,
    paddingInline: 6,
    borderWidth: 0,
    color: color.text,
    textAlign: 'left',
    borderRadius: radius.sm,
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': color.hover },
  },
  tableLink: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    height: 24,
    paddingLeft: 26,
    paddingRight: 6,
    borderRadius: radius.sm,
    color: color.muted,
    textDecoration: 'none',
    fontFamily: font.mono,
    fontSize: 12,
    backgroundColor: { default: 'transparent', ':hover': color.hover },
  },
  tableActive: { backgroundColor: color.active, color: color.text },
  label: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  view: { fontSize: 9, color: color.faint },
  note: { paddingBlock: 4, paddingLeft: 26, fontSize: 11, color: color.faint },
  error: {
    padding: 10,
    fontSize: 12,
    color: color.danger,
    lineHeight: 1.45,
    wordBreak: 'break-word',
  },
})

function Tables({
  connectionId,
  database,
  filter,
}: {
  connectionId: string
  database: string
  filter: string
}) {
  const params = useParams({ strict: false })
  const tables = useQuery(tablesQuery(connectionId, database))
  if (tables.isPending) return <div {...stylex.props(styles.note)}>Loading...</div>
  if (tables.isError) return <div {...stylex.props(styles.error)}>{errorMessage(tables.error)}</div>
  const needle = filter.toLowerCase()
  const visible = tables.data.filter((t) => t.name.toLowerCase().includes(needle))
  if (visible.length === 0)
    return <div {...stylex.props(styles.note)}>{needle ? 'No matches' : 'No tables'}</div>
  return visible.map((t) => (
    <Link
      key={t.name}
      to="/c/$connectionId/$database/$table"
      params={{ connectionId, database, table: t.name }}
      {...stylex.props(
        styles.tableLink,
        params.database === database && params.table === t.name && styles.tableActive,
      )}
    >
      <Table />
      <span {...stylex.props(styles.label)}>{t.name}</span>
      {t.isView ? <span {...stylex.props(styles.view)}>view</span> : null}
    </Link>
  ))
}

export function Explorer({ connection }: { connection: ConnectionSummary }) {
  const params = useParams({ strict: false })
  const qc = useQueryClient()
  const databases = useQuery(databasesQuery(connection.id))
  const [filterText, setFilterText] = useState('')
  const [filter] = useDebouncedValue(filterText, { wait: 250 })
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const filterRef = useRef<HTMLInputElement>(null)

  useHotkey('Mod+K', () => filterRef.current?.focus())

  const isOpen = (db: string) =>
    toggled[db] ?? (db === params.database || db === connection.database)
  const needle = filter.toLowerCase()
  const visibleDbs = (databases.data ?? []).filter(
    (db) => isOpen(db) || db.toLowerCase().includes(needle),
  )

  return (
    <nav {...stylex.props(styles.explorer)} aria-label="Explorer">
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
            }}
          >
            <Refresh />
          </Button>
        </Tooltip>
      </div>
      <div {...stylex.props(styles.filter)}>
        <Input
          inputRef={filterRef}
          placeholder="Filter (Cmd+K)"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
      </div>
      <Link
        to="/c/$connectionId/sql"
        params={{ connectionId: connection.id }}
        {...stylex.props(styles.sqlLink)}
        activeProps={stylex.props(styles.sqlLink, styles.active)}
      >
        <Terminal /> SQL editor
      </Link>
      <div {...stylex.props(styles.tree)}>
        {databases.isPending ? <div {...stylex.props(styles.note)}>Connecting...</div> : null}
        {databases.isError ? (
          <div {...stylex.props(styles.error)}>{errorMessage(databases.error)}</div>
        ) : null}
        {visibleDbs.map((db) => (
          <div key={db}>
            <button
              type="button"
              {...stylex.props(styles.dbRow)}
              onClick={() => setToggled({ ...toggled, [db]: !isOpen(db) })}
            >
              {isOpen(db) ? <ChevronDown /> : <ChevronRight />}
              <Database />
              <span {...stylex.props(styles.label)}>{db}</span>
            </button>
            {isOpen(db) ? (
              <Tables connectionId={connection.id} database={db} filter={filter} />
            ) : null}
          </div>
        ))}
      </div>
    </nav>
  )
}

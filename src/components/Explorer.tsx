import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { useWorkspaceActions } from '~/lib/workspace'
import { errorMessage } from '~/lib/format'
import type { RedisDb } from '~/lib/redis'
import { databasesQuery, tablesQuery } from '~/lib/queries'
import { isRedisKind, type ConnectionSummary } from '~/lib/types'
import { ExplorerFrame, explorerStyles } from './ExplorerFrame'
import { RedisExplorer } from './redis/RedisExplorer'
import { ChevronRight, Database, Table } from './ui/icons'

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
  if (tables.isPending) return <div {...stylex.props(explorerStyles.note)}>Loading…</div>
  if (tables.isError)
    return <div {...stylex.props(explorerStyles.error)}>{errorMessage(tables.error)}</div>
  const needle = filter.toLowerCase()
  const visible = tables.data.filter((t) => t.name.toLowerCase().includes(needle))
  if (visible.length === 0)
    return <div {...stylex.props(explorerStyles.note)}>{needle ? 'No matches' : 'No tables'}</div>
  return visible.map((t) => (
    <button
      key={t.name}
      type="button"
      onClick={() => void actions.openTable(connectionId, database, t.name)}
      {...stylex.props(
        explorerStyles.row,
        explorerStyles.tableRow,
        activeTable?.database === database &&
          activeTable.table === t.name &&
          explorerStyles.tableActive,
      )}
    >
      <Table />
      <span {...stylex.props(explorerStyles.label)}>{t.name}</span>
      {t.isView ? <span {...stylex.props(explorerStyles.view)}>view</span> : null}
    </button>
  ))
}

export function Explorer({
  connection,
  activeTable,
  activeRedisDb,
}: {
  connection: ConnectionSummary
  activeTable: ActiveTable | null
  activeRedisDb: RedisDb | null
}) {
  return isRedisKind(connection.kind) ? (
    <RedisExplorer connection={connection} activeDatabase={activeRedisDb} />
  ) : (
    <SqlExplorer connection={connection} activeTable={activeTable} />
  )
}

function SqlExplorer({
  connection,
  activeTable,
}: {
  connection: ConnectionSummary
  activeTable: ActiveTable | null
}) {
  const actions = useWorkspaceActions()
  const qc = useQueryClient()
  const databases = useQuery(databasesQuery(connection.id))
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  const isOpen = (db: string) =>
    toggled[db] ?? (db === activeTable?.database || db === connection.database)

  return (
    <ExplorerFrame
      title={connection.name}
      reloadLabel="Reload databases and tables"
      onReload={() => {
        void qc.invalidateQueries({ queryKey: ['databases', connection.id] })
        void qc.invalidateQueries({ queryKey: ['tables', connection.id] })
        void qc.invalidateQueries({ queryKey: ['sqlSchema', connection.id] })
      }}
      filterLabel="Filter databases and tables"
      openLabel="SQL editor"
      onOpen={() => void actions.openSql(connection.id)}
    >
      {(filter) => {
        const needle = filter.toLowerCase()
        const visibleDbs = (databases.data ?? []).filter(
          (db) => isOpen(db) || db.toLowerCase().includes(needle),
        )
        return (
          <>
            {databases.isPending ? (
              <div {...stylex.props(explorerStyles.note)}>Connecting…</div>
            ) : null}
            {databases.isError ? (
              <div {...stylex.props(explorerStyles.error)}>{errorMessage(databases.error)}</div>
            ) : null}
            {visibleDbs.map((db) => (
              <div key={db}>
                <button
                  type="button"
                  aria-expanded={isOpen(db)}
                  {...stylex.props(explorerStyles.row, explorerStyles.dbRow)}
                  onClick={() => setToggled({ ...toggled, [db]: !isOpen(db) })}
                >
                  <span
                    {...stylex.props(
                      explorerStyles.chevron,
                      isOpen(db) && explorerStyles.chevronOpen,
                    )}
                  >
                    <ChevronRight />
                  </span>
                  <span {...stylex.props(explorerStyles.icon)}>
                    <Database />
                  </span>
                  <span {...stylex.props(explorerStyles.label)}>{db}</span>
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
          </>
        )
      }}
    </ExplorerFrame>
  )
}

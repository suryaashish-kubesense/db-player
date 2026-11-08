import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { errorMessage } from '~/lib/format'
import { redisDatabasesQuery, redisQueryKey } from '~/lib/queries'
import { parseRedisDb, redisDbLabel, type RedisDb } from '~/lib/redis'
import type { ConnectionSummary } from '~/lib/types'
import { useWorkspaceActions } from '~/lib/workspace'
import { color, font, fontSize, space } from '../../tokens.stylex'
import { ExplorerFrame, explorerStyles } from '../ExplorerFrame'
import { Button } from '../ui/Button'
import { Database } from '../ui/icons'
import { Input } from '../ui/Input'

const styles = stylex.create({
  keys: { fontFamily: font.mono, fontSize: 11, color: color.muted },
  open: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    paddingTop: space.s3,
    paddingInline: 6,
  },
  openLabel: { fontSize: fontSize.xs, color: color.muted, whiteSpace: 'nowrap' },
})

export function RedisExplorer({
  connection,
  activeDatabase,
}: {
  connection: ConnectionSummary
  activeDatabase: RedisDb | null
}) {
  const actions = useWorkspaceActions()
  const qc = useQueryClient()
  const databases = useQuery(redisDatabasesQuery(connection.id))
  const [index, setIndex] = useState('')
  const count = databases.data?.count
  const typed = parseRedisDb(index)
  const valid = typed !== null && (count === undefined || typed < count)

  const openTyped = () => {
    if (typed === null || !valid) return
    void actions.openRedisKeys(connection.id, typed)
    setIndex('')
  }

  return (
    <ExplorerFrame
      title={connection.name}
      reloadLabel="Reload databases"
      onReload={() => {
        void qc.invalidateQueries({ queryKey: redisQueryKey.databases(connection.id) })
        void qc.invalidateQueries({ queryKey: redisQueryKey.keys(connection.id) })
      }}
      filterLabel="Filter databases"
      openLabel="Console"
      onOpen={() => void actions.openSql(connection.id)}
    >
      {(filter) => {
        const needle = filter.toLowerCase()
        const visible = (databases.data?.databases ?? []).filter((d) =>
          redisDbLabel(d.index).includes(needle),
        )
        return (
          <>
            {databases.isPending ? (
              <div {...stylex.props(explorerStyles.note)}>Connecting…</div>
            ) : null}
            {databases.isError ? (
              <div {...stylex.props(explorerStyles.error)}>{errorMessage(databases.error)}</div>
            ) : null}
            {visible.map((d) => (
              <button
                key={d.index}
                type="button"
                onClick={() => void actions.openRedisKeys(connection.id, d.index)}
                {...stylex.props(
                  explorerStyles.row,
                  explorerStyles.dbRow,
                  activeDatabase === d.index && explorerStyles.tableActive,
                )}
              >
                <span {...stylex.props(explorerStyles.icon)}>
                  <Database />
                </span>
                <span {...stylex.props(explorerStyles.label)}>{redisDbLabel(d.index)}</span>
                <span {...stylex.props(styles.keys)}>{d.keys.toLocaleString()} keys</span>
              </button>
            ))}
            {databases.data ? (
              <form
                {...stylex.props(styles.open)}
                onSubmit={(e) => {
                  e.preventDefault()
                  openTyped()
                }}
              >
                <span {...stylex.props(styles.openLabel)}>Open db</span>
                <Input
                  mono
                  inputMode="numeric"
                  aria-label="Database index"
                  placeholder={`0-${(databases.data.count - 1).toString()}`}
                  value={index}
                  onChange={(e) => setIndex(e.target.value.replace(/\D/g, ''))}
                />
                <Button type="submit" small disabled={!valid}>
                  Open
                </Button>
              </form>
            ) : null}
          </>
        )
      }}
    </ExplorerFrame>
  )
}

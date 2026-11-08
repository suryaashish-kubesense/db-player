import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useDebouncer } from '@tanstack/react-pacer'
import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '~/lib/format'
import { connectionsQuery, databasesQuery, sqlSchemaQuery } from '~/lib/queries'
import {
  isRedisKind,
  type ConnectionSummary,
  type QueryResult,
  type SqlKind,
  type SqlSchemaResult,
  type TabOf,
} from '~/lib/types'
import { useWorkspaceActions } from '~/lib/workspace'
import { runQuery } from '~/server/fns'
import { color, fontSize, radius, size, space } from '../tokens.stylex'
import { DataGrid } from './DataGrid'
import { SqlCodeEditor, type EditorStatus, type SqlCodeEditorHandle } from './SqlCodeEditor'
import { Button } from './ui/Button'
import { Play, Refresh } from './ui/icons'
import { Select } from './ui/Select'
import { Tooltip } from './ui/Tooltip'
import { Kbd } from './ui/Kbd'
import { Num } from './ui/Num'
import { RedisConsole } from './redis/RedisConsole'

const styles = stylex.create({
  wrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: size.bar,
    paddingInline: space.s4,
    flexShrink: 0,
  },
  picker: { width: 220 },
  run: { display: 'flex', alignItems: 'center', gap: space.s2 },
  editor: { paddingInline: space.s3, paddingBottom: space.s3, flexShrink: 0, height: 188 },
  resultsHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 32,
    paddingInline: space.s4,
    flexShrink: 0,
    fontSize: fontSize.xs,
    color: color.muted,
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: color.border,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  resultsLabel: { fontWeight: 500, color: color.text },
  results: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  error: {
    margin: space.s3,
    padding: space.s3,
    fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
    fontSize: fontSize.xs,
    color: color.danger,
    backgroundColor: color.dangerBg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.danger,
    borderRadius: radius.md,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  note: { padding: space.s4, fontSize: fontSize.xs, color: color.muted },
})

type Outcome = { ok: true; result: QueryResult } | { ok: false; error: string }

function Summary({ result }: { result: QueryResult }) {
  const elapsed = (
    <>
      {' · '}
      <Num>{result.elapsedMs}</Num> ms
    </>
  )
  if (result.columns.length > 0)
    return (
      <>
        <Num>{result.rowCount}</Num> row{result.rowCount === 1 ? '' : 's'}
        {result.truncated ? (
          <>
            {' '}
            (truncated at <Num>1000</Num>)
          </>
        ) : null}
        {elapsed}
      </>
    )
  return (
    <>
      OK
      {result.affectedRows !== undefined ? (
        <>
          {' · '}
          <Num>{result.affectedRows}</Num> rows affected
        </>
      ) : null}
      {elapsed}
    </>
  )
}

const DRAFT_SAVE_MS = 500
const NO_DATABASE = ''

export function SqlEditor({ tab }: { tab: TabOf<'sql'> }) {
  const connection = useQuery(connectionsQuery()).data?.find(
    (c) => c.id === tab.target.connectionId,
  )
  if (!connection) return null
  return isRedisKind(connection.kind) ? (
    <RedisConsole tab={tab} connection={connection} />
  ) : (
    <SqlTab tab={tab} connection={connection} kind={connection.kind} />
  )
}

function SqlTab({
  tab,
  connection,
  kind,
}: {
  tab: TabOf<'sql'>
  connection: ConnectionSummary
  kind: SqlKind
}) {
  const connectionId = connection.id
  const { database } = tab.target
  const qc = useQueryClient()
  const actions = useWorkspaceActions()
  const schema = useQuery(sqlSchemaQuery(connectionId))
  const databases = useQuery(databasesQuery(connectionId))
  const completion: SqlSchemaResult | undefined = schema.data && {
    ...schema.data,
    defaultDatabase: database ?? schema.data.defaultDatabase,
  }
  const current = database ?? connection.database ?? NO_DATABASE
  const databaseOptions = [
    ...new Set([...(current === NO_DATABASE ? [] : [current]), ...(databases.data ?? [])]),
  ].map((d) => ({ value: d, label: d }))
  if (current === NO_DATABASE) databaseOptions.unshift({ value: NO_DATABASE, label: 'No database' })
  const saveDraft = useDebouncer((sql: string) => void actions.saveDraft(tab.id, sql), {
    wait: DRAFT_SAVE_MS,
    onUnmount: (debouncer) => debouncer.flush(),
  })

  useEffect(() => {
    const flush = () => saveDraft.flush()
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', flush)
    }
  }, [saveDraft])

  const [status, setStatus] = useState<EditorStatus>({
    empty: tab.sql.length === 0,
    hasSelection: false,
  })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const editor = useRef<SqlCodeEditorHandle>(null)

  const run = useMutation({
    mutationFn: runQuery,
    onSuccess: async (res) => {
      setOutcome(res)
      if (res.ok && res.result.columns.length === 0) {
        await qc.invalidateQueries({ queryKey: ['tables', connectionId] })
        await qc.invalidateQueries({ queryKey: ['rows', connectionId] })
        await qc.invalidateQueries({ queryKey: ['schema', connectionId] })
        await qc.invalidateQueries({ queryKey: ['sqlSchema', connectionId] })
      }
    },
    onError: (error) => setOutcome({ ok: false, error: errorMessage(error) }),
  })

  const execute = () => {
    const text = editor.current?.runnableText().trim() ?? ''
    if (text && !run.isPending) run.mutate({ data: { connectionId, database, sql: text } })
  }

  useHotkey('Mod+Enter', execute, { ignoreDefaultPrevented: true })

  const result = outcome?.ok ? outcome.result : null

  return (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.header)}>
        <div {...stylex.props(styles.picker)}>
          <Select
            ariaLabel="Database"
            value={current}
            options={databaseOptions}
            onValueChange={(next) => void actions.setDatabase(tab.id, next || null)}
          />
        </div>
        <div {...stylex.props(styles.run)}>
          <Tooltip label="Refresh schema for autocomplete">
            <Button
              variant="ghost"
              icon
              aria-label="Refresh schema"
              disabled={schema.isFetching}
              onClick={() => void schema.refetch()}
            >
              <Refresh />
            </Button>
          </Tooltip>
          <Kbd>⌘↵</Kbd>
          <Button variant="primary" onClick={execute} disabled={run.isPending || status.empty}>
            <Play /> {run.isPending ? 'Running…' : status.hasSelection ? 'Run selection' : 'Run'}
          </Button>
        </div>
      </div>
      <div {...stylex.props(styles.editor)}>
        <SqlCodeEditor
          ref={editor}
          kind={kind}
          schema={completion}
          initialDoc={tab.sql}
          onDocChange={saveDraft.maybeExecute}
          onStatus={setStatus}
          onRun={execute}
        />
      </div>
      <div {...stylex.props(styles.resultsHeader)}>
        <span {...stylex.props(styles.resultsLabel)}>Results</span>
        <span>{result ? <Summary result={result} /> : null}</span>
      </div>
      <div {...stylex.props(styles.results)}>
        {outcome && !outcome.ok ? (
          <div role="alert" {...stylex.props(styles.error)}>
            {outcome.error}
          </div>
        ) : null}
        {result && result.columns.length > 0 ? (
          <DataGrid columns={result.columns} rows={result.rows} />
        ) : null}
        {!outcome ? <div {...stylex.props(styles.note)}>Run a query to see results.</div> : null}
      </div>
    </div>
  )
}

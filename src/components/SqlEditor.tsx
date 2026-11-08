import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { errorMessage } from '~/lib/format'
import type { QueryResult } from '~/lib/types'
import { runQuery } from '~/server/fns'
import { color, fontSize, radius, size, space } from '../tokens.stylex'
import { DataGrid } from './DataGrid'
import { Button } from './ui/Button'
import { Play } from './ui/icons'
import { Textarea } from './ui/Input'
import { Kbd } from './ui/Kbd'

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
  title: { fontSize: fontSize.sm, fontWeight: 600 },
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
  status: { fontVariantNumeric: 'tabular-nums' },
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

function summary(result: QueryResult): string {
  if (result.columns.length > 0)
    return `${result.rowCount} row${result.rowCount === 1 ? '' : 's'}${result.truncated ? ' (truncated at 1000)' : ''} · ${result.elapsedMs} ms`
  return `OK${result.affectedRows !== undefined ? ` · ${result.affectedRows} rows affected` : ''} · ${result.elapsedMs} ms`
}

export function SqlEditor({ connectionId }: { connectionId: string }) {
  const qc = useQueryClient()
  const [sql, setSql] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  const run = useMutation({
    mutationFn: runQuery,
    onSuccess: async (res) => {
      setOutcome(res)
      if (res.ok && res.result.columns.length === 0) {
        await qc.invalidateQueries({ queryKey: ['tables', connectionId] })
        await qc.invalidateQueries({ queryKey: ['rows', connectionId] })
        await qc.invalidateQueries({ queryKey: ['schema', connectionId] })
      }
    },
    onError: (error) => setOutcome({ ok: false, error: errorMessage(error) }),
  })

  const execute = () => {
    const text = ref.current?.value.trim() ?? ''
    if (text && !run.isPending) run.mutate({ data: { connectionId, sql: text } })
  }

  useHotkey('Mod+Enter', execute)

  const result = outcome?.ok ? outcome.result : null

  return (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.header)}>
        <span {...stylex.props(styles.title)}>SQL editor</span>
        <div {...stylex.props(styles.run)}>
          <Kbd>⌘↵</Kbd>
          <Button variant="primary" onClick={execute} disabled={run.isPending || sql.trim() === ''}>
            <Play /> {run.isPending ? 'Running…' : 'Run'}
          </Button>
        </div>
      </div>
      <div {...stylex.props(styles.editor)}>
        <Textarea
          textareaRef={ref}
          aria-label="SQL"
          placeholder="SELECT * FROM …"
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          fill
        />
      </div>
      <div {...stylex.props(styles.resultsHeader)}>
        <span {...stylex.props(styles.resultsLabel)}>Results</span>
        <span {...stylex.props(styles.status)}>{result ? summary(result) : ''}</span>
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

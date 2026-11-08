import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { errorMessage } from '~/lib/format'
import type { QueryResult } from '~/lib/types'
import { runQuery } from '~/server/fns'
import { color, font } from '../tokens.stylex'
import { DataGrid } from './DataGrid'
import { Button } from './ui/Button'
import { Play } from './ui/icons'
import { Textarea } from './ui/Input'

const styles = stylex.create({
  wrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  top: { padding: 10, display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 },
  editor: { height: 170 },
  bar: { display: 'flex', alignItems: 'center', gap: 10 },
  status: { fontSize: 12, color: color.muted },
  results: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: color.border,
  },
  error: {
    margin: 10,
    padding: 12,
    fontFamily: font.mono,
    fontSize: 12,
    color: color.danger,
    backgroundColor: color.dangerBg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.danger,
    borderRadius: 6,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  note: { padding: 16, fontSize: 12, color: color.muted },
})

type Outcome = { ok: true; result: QueryResult } | { ok: false; error: string }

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
      <div {...stylex.props(styles.top)}>
        <div {...stylex.props(styles.editor)}>
          <Textarea
            textareaRef={ref}
            aria-label="SQL"
            placeholder="SELECT * FROM ...   (Cmd/Ctrl+Enter to run)"
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            rows={8}
          />
        </div>
        <div {...stylex.props(styles.bar)}>
          <Button variant="primary" onClick={execute} disabled={run.isPending || sql.trim() === ''}>
            <Play /> {run.isPending ? 'Running...' : 'Run'}
          </Button>
          <span {...stylex.props(styles.status)}>
            {result
              ? result.columns.length > 0
                ? `${result.rowCount} row${result.rowCount === 1 ? '' : 's'}${result.truncated ? ' (truncated at 1000)' : ''} · ${result.elapsedMs} ms`
                : `OK${result.affectedRows !== undefined ? ` · ${result.affectedRows} rows affected` : ''} · ${result.elapsedMs} ms`
              : ''}
          </span>
        </div>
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
        {!outcome ? <div {...stylex.props(styles.note)}>Results appear here.</div> : null}
      </div>
    </div>
  )
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useDebouncer } from '@tanstack/react-pacer'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { errorMessage } from '~/lib/format'
import { redisCommandNamesQuery, redisDatabasesQuery } from '~/lib/queries'
import {
  formatRedisDb,
  redisDbLabel,
  redisDbOf,
  type RedisCommandResult,
  type RedisDb,
} from '~/lib/redis'
import { COMMON_REDIS_COMMANDS, READ_ONLY_HINT, formatReply } from '~/lib/redisCommands'
import type { ConnectionSummary, TabOf } from '~/lib/types'
import { useWorkspaceActions } from '~/lib/workspace'
import { runRedisCommand } from '~/server/fns'
import { color, font, fontSize, radius, size, space } from '../../tokens.stylex'
import { Button } from '../ui/Button'
import { Play } from '../ui/icons'
import { Input } from '../ui/Input'
import { Num } from '../ui/Num'
import { Select } from '../ui/Select'

const DRAFT_SAVE_MS = 500
const HISTORY_LIMIT = 50
const SUGGESTION_LIMIT = 8

const styles = stylex.create({
  wrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: size.bar,
    paddingInline: space.s4,
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  picker: { width: 220 },
  hint: { fontSize: fontSize.xs, color: color.muted },
  scrollback: {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    padding: space.s4,
    display: 'flex',
    flexDirection: 'column',
    gap: space.s4,
  },
  empty: { fontSize: fontSize.xs, color: color.muted },
  entry: { display: 'flex', flexDirection: 'column', gap: space.s1, minWidth: 0 },
  command: {
    display: 'flex',
    gap: space.s2,
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    fontWeight: 600,
    color: color.text,
    overflowWrap: 'anywhere',
  },
  prompt: { color: color.muted, flexShrink: 0 },
  reply: {
    margin: 0,
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    userSelect: 'text',
    color: color.text,
  },
  bad: { color: color.danger },
  elapsed: { fontSize: 11, color: color.faint },
  inputBar: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    padding: space.s3,
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: color.border,
    backgroundColor: color.surface,
  },
  suggestions: {
    position: 'absolute',
    left: space.s3,
    bottom: '100%',
    zIndex: 3,
    minWidth: 220,
    marginBottom: 4,
    padding: 4,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: color.raised,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    borderRadius: radius.md,
  },
  suggestion: {
    height: size.rowSm,
    paddingInline: 8,
    display: 'flex',
    alignItems: 'center',
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    borderRadius: radius.sm,
    color: color.text,
  },
  suggestionActive: { backgroundColor: color.active },
})

type Entry = { id: number; database: RedisDb; command: string; result: RedisCommandResult }

function Reply({ entry }: { entry: Entry }) {
  const { result } = entry
  return (
    <pre {...stylex.props(styles.reply, !result.ok && styles.bad)}>
      {result.ok ? formatReply(result.reply).join('\n') : `(error) ${result.error}`}
    </pre>
  )
}

export function RedisConsole({
  tab,
  connection,
}: {
  tab: TabOf<'sql'>
  connection: ConnectionSummary
}) {
  const qc = useQueryClient()
  const actions = useWorkspaceActions()
  const databases = useQuery(redisDatabasesQuery(connection.id))
  const serverNames = useQuery(redisCommandNamesQuery(connection.id)).data
  const current = redisDbOf(tab.target.database ?? connection.database)
  const options = [...new Set([current, ...(databases.data?.databases ?? []).map((d) => d.index)])]
    .toSorted((a, b) => a - b)
    .map((d) => ({ value: formatRedisDb(d), label: redisDbLabel(d) }))

  const [text, setText] = useState(tab.sql)
  const [entries, setEntries] = useState<Entry[]>([])
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const [recall, setRecall] = useState<number | null>(null)
  const nextId = useRef(1)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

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

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [entries.length])

  const edit = (next: string) => {
    setText(next)
    setHighlight(0)
    setRecall(null)
    saveDraft.maybeExecute(next)
  }

  const run = useMutation({
    mutationFn: runRedisCommand,
    onSuccess: async (result, vars) => {
      setEntries((all) =>
        [
          ...all,
          {
            id: nextId.current++,
            database: vars.data.database,
            command: vars.data.command,
            result,
          },
        ].slice(-HISTORY_LIMIT),
      )
      const first = vars.data.command.trim().split(/\s+/)[0]?.toUpperCase() ?? ''
      if (result.ok && !READ_ONLY_HINT.has(first)) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['redisDatabases', connection.id] }),
          qc.invalidateQueries({ queryKey: ['redisKeys', connection.id] }),
          qc.invalidateQueries({ queryKey: ['redisValue', connection.id] }),
        ])
      }
    },
    onError: (error, vars) =>
      setEntries((all) =>
        [
          ...all,
          {
            id: nextId.current++,
            database: vars.data.database,
            command: vars.data.command,
            result: { ok: false as const, error: errorMessage(error) },
          },
        ].slice(-HISTORY_LIMIT),
      ),
  })

  const submit = () => {
    const command = text.trim()
    if (!command || run.isPending) return
    run.mutate({ data: { connectionId: connection.id, database: current, command } })
    edit('')
    inputRef.current?.focus()
  }

  const names = [
    ...new Set([...(serverNames ?? []).map((n) => n.toUpperCase()), ...COMMON_REDIS_COMMANDS]),
  ]
  const typing = text.length > 0 && !/\s/.test(text)
  const matches = typing
    ? names
        .filter((n) => n.startsWith(text.toUpperCase()) && n !== text.toUpperCase())
        .toSorted()
        .slice(0, SUGGESTION_LIMIT)
    : []
  const open = focused && matches.length > 0
  const active = Math.min(highlight, Math.max(matches.length - 1, 0))

  const history = entries.map((e) => e.command).toReversed()

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      submit()
    } else if (open && e.key === 'Tab') {
      e.preventDefault()
      edit(`${matches[active]!} `)
    } else if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setHighlight((active + step + matches.length) % matches.length)
    } else if (e.key === 'Escape') {
      setFocused(false)
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && history.length > 0) {
      e.preventDefault()
      const at =
        recall === null ? (e.key === 'ArrowUp' ? 0 : null) : recall + (e.key === 'ArrowUp' ? 1 : -1)
      if (at === null || at < 0) {
        setRecall(null)
        setText('')
      } else if (at < history.length) {
        setRecall(at)
        setText(history[at]!)
      }
    }
  }

  return (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.header)}>
        <div {...stylex.props(styles.picker)}>
          <Select
            ariaLabel="Database"
            value={formatRedisDb(current)}
            options={options}
            onValueChange={(next) => void actions.setDatabase(tab.id, next)}
          />
        </div>
        <span {...stylex.props(styles.hint)}>One command at a time. Enter runs it.</span>
      </div>
      <div ref={scrollRef} aria-label="Console output" {...stylex.props(styles.scrollback)}>
        {entries.length === 0 ? (
          <div {...stylex.props(styles.empty)}>
            Run a command, such as <Num>PING</Num> or <Num>HGETALL key</Num>. Replies print the way
            redis-cli prints them.
          </div>
        ) : null}
        {entries.map((entry) => (
          <div key={entry.id} {...stylex.props(styles.entry)}>
            <div {...stylex.props(styles.command)}>
              <span {...stylex.props(styles.prompt)}>{redisDbLabel(entry.database)}&gt;</span>
              <span>{entry.command}</span>
            </div>
            <Reply entry={entry} />
            {entry.result.ok ? (
              <span {...stylex.props(styles.elapsed)}>{entry.result.elapsedMs} ms</span>
            ) : null}
          </div>
        ))}
      </div>
      <div {...stylex.props(styles.inputBar)}>
        {open ? (
          <div
            role="listbox"
            aria-label="Command suggestions"
            {...stylex.props(styles.suggestions)}
          >
            {matches.map((name, i) => (
              <div
                key={name}
                role="option"
                aria-selected={i === active}
                {...stylex.props(styles.suggestion, i === active && styles.suggestionActive)}
              >
                {name}
              </div>
            ))}
          </div>
        ) : null}
        <Input
          mono
          autoFocus
          inputRef={inputRef}
          aria-label="Redis command"
          placeholder={`${redisDbLabel(current)}> command`}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        <Button variant="primary" onClick={submit} disabled={run.isPending || text.trim() === ''}>
          <Play /> {run.isPending ? 'Running…' : 'Run'}
        </Button>
      </div>
    </div>
  )
}

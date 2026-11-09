import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { errorMessage } from '~/lib/format'
import { redisValueQuery } from '~/lib/queries'
import {
  REDIS_VALUE_CAP,
  formatTtl,
  type RedisDb,
  type RedisKey,
  type RedisPaged,
  type RedisText,
  type RedisValue,
} from '~/lib/redis'
import type { Cell } from '~/lib/types'
import { color, font, fontSize, radius, space } from '../../tokens.stylex'
import { DataGrid, type GridColumn } from '../DataGrid'
import { EmptyState } from '../EmptyState'
import { PendingPane } from '../PendingPane'
import { Button } from '../ui/Button'
import { Refresh } from '../ui/icons'
import { Num } from '../ui/Num'
import { Tooltip } from '../ui/Tooltip'
import { TypeBadge } from './TypeBadge'

const styles = stylex.create({
  wrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    minHeight: 40,
    paddingInline: space.s4,
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  keyName: {
    flex: 1,
    minWidth: 0,
    fontFamily: font.mono,
    fontSize: fontSize.sm,
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  meta: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s3,
    flexShrink: 0,
    fontSize: fontSize.xs,
    color: color.muted,
  },
  body: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  pre: {
    flex: 1,
    minHeight: 0,
    margin: 0,
    padding: space.s4,
    overflow: 'auto',
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    userSelect: 'text',
    color: color.text,
  },
  hexPre: { whiteSpace: 'pre', overflowWrap: 'normal' },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    paddingInline: space.s4,
    paddingBlock: space.s2,
    flexShrink: 0,
    fontSize: fontSize.xs,
    color: color.muted,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  grow: { flex: 1 },
  notice: {
    paddingInline: space.s4,
    paddingBlock: space.s2,
    flexShrink: 0,
    fontSize: fontSize.xs,
    color: color.muted,
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  more: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s3,
    height: 40,
    flexShrink: 0,
    fontSize: fontSize.xs,
    color: color.muted,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: color.border,
  },
  binary: {
    paddingInline: 6,
    fontSize: 10.5,
    lineHeight: '16px',
    borderRadius: radius.sm,
    backgroundColor: color.raised,
    color: color.synNumber,
  },
})

const cell = (t: RedisText): Cell => (t.binary ? `0x${t.text}` : t.text)

const TEXT = 'text'
const text = (name: string): GridColumn => ({ name, type: TEXT })

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** `00000000  de ad be ef ...  |....|`, 16 bytes a row. */
function hexDump(hex: string): string {
  const rows: string[] = []
  for (let at = 0; at < hex.length; at += 32) {
    const chunk = hex.slice(at, at + 32)
    const bytes = chunk.match(/../g) ?? []
    const ascii = bytes
      .map((b) => {
        const code = Number.parseInt(b, 16)
        return code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : '.'
      })
      .join('')
    rows.push(
      `${(at / 2).toString(16).padStart(8, '0')}  ${bytes.join(' ').padEnd(47)}  |${ascii}|`,
    )
  }
  return rows.join('\n')
}

function parseJsonDocument(raw: string): string | null {
  const t = raw.trimStart()
  if (t[0] !== '{' && t[0] !== '[') return null
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return null
  }
}

function TruncationNotice({ bytes }: { bytes: number }) {
  return (
    <div {...stylex.props(styles.notice)}>
      Showing the first {formatBytes(REDIS_VALUE_CAP)} of {formatBytes(bytes)}.
    </div>
  )
}

function StringValue({ value }: { value: Extract<RedisValue, { type: 'string' }> }) {
  const [raw, setRaw] = useState(false)
  const { text: body, binary } = value.value
  const pretty = binary || value.truncated ? null : parseJsonDocument(body)
  const shown = binary ? hexDump(body) : pretty !== null && !raw ? pretty : body
  return (
    <div {...stylex.props(styles.body)}>
      {pretty !== null ? (
        <div {...stylex.props(styles.toolbar)}>
          <Button small variant={raw ? 'ghost' : 'secondary'} onClick={() => setRaw(false)}>
            Pretty
          </Button>
          <Button small variant={raw ? 'secondary' : 'ghost'} onClick={() => setRaw(true)}>
            Raw
          </Button>
        </div>
      ) : null}
      {value.truncated ? <TruncationNotice bytes={value.bytes} /> : null}
      <pre aria-label="Value" {...stylex.props(styles.pre, binary && styles.hexPre)}>
        {shown}
      </pre>
    </div>
  )
}

type Merged = Exclude<RedisValue, { type: 'none' | 'unknown' }>

function merge(pages: RedisValue[]): RedisValue {
  const first = pages[0]!
  const last = pages.at(-1)!
  if (!('items' in last)) return last
  const items = pages.flatMap((p): unknown[] => ('items' in p ? p.items : []))
  const start = 'start' in first ? { start: first.start } : {}
  return { ...last, ...start, items } as RedisPaged
}

function collectionGrid(value: Exclude<Merged, { type: 'string' | 'json' }>) {
  switch (value.type) {
    case 'hash':
      return {
        columns: [text('field'), text('value')],
        rows: value.items.map((e): Cell[] => [cell(e.field), cell(e.value)]),
      }
    case 'list':
      return {
        columns: [{ name: 'index', type: 'bigint' }, text('value')],
        rows: value.items.map((v, i): Cell[] => [value.start + i, cell(v)]),
      }
    case 'set':
      return { columns: [text('member')], rows: value.items.map((m): Cell[] => [cell(m)]) }
    case 'zset':
      return {
        columns: [text('member'), { name: 'score', type: 'double' }],
        rows: value.items.map((e): Cell[] => [cell(e.member), Number(e.score)]),
      }
    case 'stream':
      return {
        columns: [text('id'), text('field'), text('value')],
        rows: value.items.flatMap((entry) =>
          entry.fields.length === 0
            ? [[entry.id, null, null] as Cell[]]
            : entry.fields.map((f): Cell[] => [entry.id, cell(f.field), cell(f.value)]),
        ),
      }
  }
}

function Body({
  value,
  more,
}: {
  value: Merged
  more: { available: boolean; loading: boolean; load: () => void }
}) {
  if (value.type === 'string') return <StringValue value={value} />
  if (value.type === 'json') {
    return (
      <div {...stylex.props(styles.body)}>
        {value.truncated ? <TruncationNotice bytes={value.bytes} /> : null}
        <pre aria-label="Value" {...stylex.props(styles.pre)}>
          {value.text}
        </pre>
      </div>
    )
  }
  const grid = collectionGrid(value)
  return (
    <div {...stylex.props(styles.body)}>
      <DataGrid columns={grid.columns} rows={grid.rows} />
      <div {...stylex.props(styles.more)}>
        <span>
          <Num>{value.items.length.toLocaleString()}</Num> of{' '}
          <Num>{value.total.toLocaleString()}</Num>
          {value.type === 'stream' ? ' entries' : ' items'} loaded
        </span>
        {more.available ? (
          <Button small onClick={more.load} disabled={more.loading}>
            {more.loading ? 'Loading…' : 'Load more'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function summary(value: Merged): string {
  switch (value.type) {
    case 'string':
    case 'json':
      return formatBytes(value.bytes)
    case 'stream':
      return `${value.total.toLocaleString()} entries`
    default:
      return `${value.total.toLocaleString()} items`
  }
}

export function RedisValueView({
  connectionId,
  database,
  redisKey,
}: {
  connectionId: string
  database: RedisDb
  redisKey: RedisKey
}) {
  const qc = useQueryClient()
  const options = redisValueQuery(connectionId, database, redisKey.b64)
  const query = useInfiniteQuery(options)
  const refresh = () => void qc.resetQueries({ queryKey: options.queryKey })

  if (query.isPending) return <PendingPane />
  if (query.isError)
    return <EmptyState title="Could not read the key" hint={errorMessage(query.error)} danger />
  const value = merge(query.data.pages)
  if (value.type === 'none')
    return (
      <EmptyState
        title="Key not found"
        hint="It was deleted or expired after the list loaded. Reload the key list to refresh it."
      />
    )
  if (value.type === 'unknown')
    return (
      <EmptyState
        title={`Unsupported type ${value.typeName}`}
        hint="Use the console to inspect this key with its own commands."
      />
    )
  return (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.head)}>
        <span title={redisKey.label} {...stylex.props(styles.keyName)}>
          {redisKey.label}
        </span>
        <div {...stylex.props(styles.meta)}>
          {redisKey.binary ? <span {...stylex.props(styles.binary)}>binary key</span> : null}
          {value.type === 'string' && value.value.binary ? (
            <span {...stylex.props(styles.binary)}>binary</span>
          ) : null}
          <TypeBadge type={value.type} />
          <span>{summary(value)}</span>
          <span>
            TTL <Num>{formatTtl(value.ttlMs)}</Num>
          </span>
          <Tooltip label="Reload this key">
            <Button variant="ghost" small icon aria-label="Reload key" onClick={refresh}>
              <Refresh />
            </Button>
          </Tooltip>
        </div>
      </div>
      <Body
        value={value}
        more={{
          available: query.hasNextPage,
          loading: query.isFetchingNextPage,
          load: () => void query.fetchNextPage(),
        }}
      />
    </div>
  )
}

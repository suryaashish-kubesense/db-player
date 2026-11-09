import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useVirtualizer } from '@tanstack/react-virtual'
import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '~/lib/format'
import { redisDatabasesQuery, redisKeysQuery, redisQueryKey } from '~/lib/queries'
import {
  formatTtl,
  redisDbLabel,
  type RedisDb,
  type RedisKey,
  type RedisKeyEntry,
} from '~/lib/redis'
import { color, duration, ease, font, fontSize, media, size, space } from '../../tokens.stylex'
import { EmptyState } from '../EmptyState'
import { PendingPane } from '../PendingPane'
import { Button } from '../ui/Button'
import { Refresh } from '../ui/icons'
import { Input } from '../ui/Input'
import { Num } from '../ui/Num'
import { Tooltip } from '../ui/Tooltip'
import { RedisValueView } from './RedisValueView'
import { TypeBadge } from './TypeBadge'

const ROW_HEIGHT = 30
const LOAD_AHEAD = 40
const PATTERN_DEBOUNCE_MS = 300

const styles = stylex.create({
  split: { display: 'flex', flex: 1, minHeight: 0, minWidth: 0 },
  list: {
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    width: 380,
    minHeight: 0,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
  },
  filter: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    padding: space.s3,
    flexShrink: 0,
  },
  status: {
    display: 'flex',
    justifyContent: 'space-between',
    paddingInline: space.s3,
    paddingBottom: space.s2,
    flexShrink: 0,
    fontSize: fontSize.xs,
    color: color.muted,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  scroller: { flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative' },
  inner: (height: number) => ({ height, position: 'relative', width: '100%' }),
  row: (top: number) => ({
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: ROW_HEIGHT,
    transform: `translateY(${top}px)`,
  }),
  key: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    width: '100%',
    height: '100%',
    paddingInline: space.s3,
    borderWidth: 0,
    textAlign: 'left',
    color: color.text,
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -1,
    transitionProperty: 'background-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
  },
  selected: { backgroundColor: color.active },
  name: {
    flex: 1,
    minWidth: 0,
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  ttl: {
    flexShrink: 0,
    width: 54,
    textAlign: 'right',
    fontFamily: font.mono,
    fontSize: 11,
    color: color.faint,
    fontVariantNumeric: 'tabular-nums',
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: size.bar,
    fontSize: fontSize.xs,
    color: color.muted,
  },
  value: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 },
  error: { padding: space.s3, fontSize: fontSize.xs, color: color.danger, wordBreak: 'break-word' },
})

function flatten(pages: { keys: RedisKeyEntry[] }[]): RedisKeyEntry[] {
  const seen = new Set<string>()
  return pages.flatMap((p) =>
    p.keys.filter((k) => {
      if (seen.has(k.key.b64)) return false
      seen.add(k.key.b64)
      return true
    }),
  )
}

/** Remounted for every pattern, so a new scan starts at the top with a fresh virtualizer. */
function KeyList({
  connectionId,
  database,
  pattern,
  selected,
  onSelect,
}: {
  connectionId: string
  database: RedisDb
  pattern: string
  selected: RedisKey | null
  onSelect: (key: RedisKey) => void
}) {
  const keys = useInfiniteQuery(redisKeysQuery(connectionId, database, pattern))
  const totals = useQuery(redisDatabasesQuery(connectionId))
  const total = totals.data?.databases.find((d) => d.index === database)?.keys
  const entries = flatten(keys.data?.pages ?? [])

  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: entries.length + 1,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })
  const items = virtualizer.getVirtualItems()
  const lastIndex = items.at(-1)?.index ?? 0

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = keys
  useEffect(() => {
    if (
      lastIndex >= entries.length - LOAD_AHEAD &&
      hasNextPage &&
      !isFetchingNextPage &&
      !isFetchNextPageError
    ) {
      void fetchNextPage()
    }
  }, [
    lastIndex,
    entries.length,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  ])

  return (
    <>
      <div {...stylex.props(styles.status)}>
        <span>
          <Num>{entries.length.toLocaleString()}</Num> loaded
          {keys.isPending || keys.hasNextPage ? '' : ' · end of scan'}
        </span>
        <span>
          {total === undefined ? null : (
            <>
              <Num>{total.toLocaleString()}</Num> keys in {redisDbLabel(database)}
            </>
          )}
        </span>
      </div>
      {keys.isError ? <div {...stylex.props(styles.error)}>{errorMessage(keys.error)}</div> : null}
      {keys.isPending ? (
        <PendingPane />
      ) : (
        <div ref={scroller} role="listbox" aria-label="Keys" {...stylex.props(styles.scroller)}>
          <div {...stylex.props(styles.inner(virtualizer.getTotalSize()))}>
            {items.map((item) => {
              const entry = entries[item.index]
              return (
                <div key={item.key} {...stylex.props(styles.row(item.start))}>
                  {entry ? (
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected?.b64 === entry.key.b64}
                      onClick={() => onSelect(entry.key)}
                      {...stylex.props(
                        styles.key,
                        selected?.b64 === entry.key.b64 && styles.selected,
                      )}
                    >
                      <span title={entry.key.label} {...stylex.props(styles.name)}>
                        {entry.key.label}
                      </span>
                      <TypeBadge
                        type={entry.type}
                        label={entry.type === 'other' ? entry.typeName : undefined}
                      />
                      <span {...stylex.props(styles.ttl)}>
                        {entry.ttlMs === null ? '' : formatTtl(entry.ttlMs)}
                      </span>
                    </button>
                  ) : (
                    <div {...stylex.props(styles.footer)}>
                      {keys.hasNextPage ? (
                        <Button
                          small
                          disabled={keys.isFetchingNextPage}
                          onClick={() => void keys.fetchNextPage()}
                        >
                          {keys.isFetchingNextPage ? 'Scanning…' : 'Load more'}
                        </Button>
                      ) : entries.length === 0 ? (
                        'No keys match'
                      ) : null}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

export function RedisKeysView({
  connectionId,
  database,
}: {
  connectionId: string
  database: RedisDb
}) {
  const qc = useQueryClient()
  const [patternText, setPatternText] = useState('*')
  const [debounced] = useDebouncedValue(patternText, { wait: PATTERN_DEBOUNCE_MS })
  const pattern = debounced.trim() || '*'
  const [selected, setSelected] = useState<RedisKey | null>(null)

  const reload = () => {
    void qc.resetQueries({ queryKey: redisQueryKey.keys(connectionId, database) })
    void qc.invalidateQueries({ queryKey: redisQueryKey.databases(connectionId) })
  }

  return (
    <div {...stylex.props(styles.split)}>
      <div {...stylex.props(styles.list)}>
        <div {...stylex.props(styles.filter)}>
          <Input
            mono
            aria-label="Key pattern"
            placeholder="Pattern, e.g. user:*"
            value={patternText}
            onChange={(e) => setPatternText(e.target.value)}
          />
          <Tooltip label="Rescan keys">
            <Button variant="ghost" icon aria-label="Rescan keys" onClick={reload}>
              <Refresh />
            </Button>
          </Tooltip>
        </div>
        <KeyList
          key={pattern}
          connectionId={connectionId}
          database={database}
          pattern={pattern}
          selected={selected}
          onSelect={setSelected}
        />
      </div>
      <div {...stylex.props(styles.value)}>
        {selected ? (
          <RedisValueView
            key={selected.b64}
            connectionId={connectionId}
            database={database}
            redisKey={selected}
          />
        ) : (
          <EmptyState
            title="Select a key"
            hint="Pick a key on the left to see its value and TTL."
          />
        )}
      </div>
    </div>
  )
}

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useDebouncedValue } from '@tanstack/react-pacer'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { errorMessage } from '~/lib/format'
import { rowsQuery, schemaQuery } from '~/lib/queries'
import {
  NO_PINNED,
  copyIds,
  mergePinned,
  patchPinned,
  pin,
  unpinKeys,
  type Pinned,
} from '~/lib/pinnedCopies'
import type { Cell, CellRecord, OrderBy } from '~/lib/types'
import { deleteRows, duplicateRows, insertRow, updateRow } from '~/server/fns'
import { color, duration, ease, fontSize, size, space } from '../tokens.stylex'
import { ConfirmDialog } from './ConfirmDialog'
import { DataGrid, type GridColumn } from './DataGrid'
import { InsertRowDialog } from './InsertRowDialog'
import { Button } from './ui/Button'
import { ChevronLeft, ChevronRight, Copy, Key, Plus, Refresh, Trash } from './ui/icons'
import { Input } from './ui/Input'
import { Tabs } from './ui/Tabs'
import { Num } from './ui/Num'

const PAGE_SIZE = 200
const NO_SELECTION: ReadonlySet<string> = new Set()
const FLASH_MS = 1600

const styles = stylex.create({
  wrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
  title: {
    display: 'flex',
    gap: 6,
    height: size.bar,
    paddingInline: space.s4,
    flexShrink: 0,
    alignSelf: 'stretch',
    alignItems: 'center',
    fontSize: fontSize.sm,
  },
  crumb: { color: color.muted },
  name: { fontWeight: 600 },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    paddingInline: space.s3,
    paddingBlock: space.s2,
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  where: { flex: '1 1 320px', minWidth: 160, maxWidth: 480 },
  spacer: { flex: 1 },
  pager: { display: 'flex', alignItems: 'center', gap: space.s2, flexShrink: 0 },
  info: {
    fontSize: fontSize.xs,
    color: color.muted,
    whiteSpace: 'nowrap',
    transitionProperty: 'opacity',
    transitionDuration: duration.popup,
    transitionTimingFunction: ease.out,
  },
  infoBusy: { opacity: 0.5 },
  buttons: { display: 'flex', gap: 4 },
  banner: {
    paddingBlock: 6,
    paddingInline: space.s3,
    fontSize: fontSize.xs,
    color: color.muted,
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
    flexShrink: 0,
  },
  error: {
    paddingBlock: space.s2,
    paddingInline: space.s3,
    fontSize: fontSize.xs,
    color: color.danger,
    backgroundColor: color.dangerBg,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.danger,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    flexShrink: 0,
  },
  gridBody: {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    transitionProperty: 'opacity',
    transitionDuration: duration.popup,
  },
  dimmed: { opacity: 0.5, pointerEvents: 'none', transitionDelay: '150ms' },
  structure: { overflow: 'auto', padding: space.s3 },
  table: { borderCollapse: 'collapse', fontSize: fontSize.xs },
  th: {
    textAlign: 'left',
    paddingBlock: 6,
    paddingInline: space.s3,
    color: color.muted,
    fontWeight: 500,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.borderStrong,
  },
  td: {
    paddingBlock: 6,
    paddingInline: space.s3,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  keyCell: { color: color.muted },
})

type Props = { connectionId: string; database: string; table: string }

export function TableView({ connectionId, database, table }: Props) {
  const qc = useQueryClient()
  const { data: schema } = useSuspenseQuery(schemaQuery(connectionId, database, table))
  const [tab, setTab] = useState<'data' | 'structure'>('data')
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<OrderBy | undefined>()
  const [whereText, setWhereText] = useState('')
  const [where] = useDebouncedValue(whereText, { wait: 400 })
  const [selection, setSelection] = useState(NO_SELECTION)
  const [pinned, setPinned] = useState<Pinned>(NO_PINNED)
  const [flash, setFlash] = useState(NO_SELECTION)
  const flashTimer = useRef<number>(undefined)
  const [adding, setAdding] = useState(false)
  const [retry, setRetry] = useState<{ values: Record<string, string>; error: string } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Record<string, Cell>[] | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const whereRef = useRef<HTMLInputElement>(null)

  useHotkey('Mod+Shift+F', () => whereRef.current?.focus())

  const params = { connectionId, database, table }
  const rowsOptions = rowsQuery({
    ...params,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
    orderBy: sort,
    where: where.trim() || undefined,
  })
  const rows = useQuery({ ...rowsOptions, placeholderData: keepPreviousData })

  const refreshRows = () =>
    qc.invalidateQueries({ queryKey: ['rows', connectionId, database, table] })

  const resetView = () => {
    setSelection(NO_SELECTION)
    setPinned(NO_PINNED)
  }

  const update = useMutation({ mutationFn: updateRow, onSuccess: refreshRows })
  const duplicate = useMutation({ mutationFn: duplicateRows, onSuccess: refreshRows })
  const insert = useMutation({ mutationFn: insertRow, onSuccess: refreshRows })
  const remove = useMutation({ mutationFn: deleteRows, onSuccess: refreshRows })

  const columns: GridColumn[] = (
    rows.data?.result.columns ?? schema.columns.map((c) => ({ name: c.name, type: c.type }))
  ).map((c) => {
    const meta = schema.columns.find((s) => s.name === c.name)
    return {
      name: c.name,
      type: meta?.type ?? c.type,
      nullable: meta?.nullable,
      isKey: meta?.isPrimaryKey,
    }
  })
  const editable = schema.editBlockedReason === null

  const keyOf = (row: Cell[]): Record<string, Cell> =>
    Object.fromEntries(
      schema.keyColumns.map((k) => [k, row[columns.findIndex((c) => c.name === k)] ?? null]),
    )
  const rowKey = (row: Cell[]) => JSON.stringify(Object.values(keyOf(row)))

  const display = mergePinned(rows.data?.result.rows ?? [], pinned, rowKey)
  const data = display.map((r) => r.cells)
  const indexesOf = (ids: ReadonlySet<string>) =>
    new Set(display.flatMap((r, i) => (ids.has(r.id) ? [i] : [])))
  const selected = indexesOf(selection)
  const setSelected = (next: ReadonlySet<number>) =>
    setSelection(new Set([...next].flatMap((i) => display[i]?.id ?? [])))
  const total = rows.data?.total ?? 0

  const onCommit = async (rowIndex: number, column: GridColumn, value: string | null) => {
    const row = display[rowIndex]
    if (!row) return
    setActionError(null)
    try {
      await update.mutateAsync({
        data: { ...params, key: keyOf(row.cells), changes: { [column.name]: value } },
      })
    } catch (error) {
      setActionError(errorMessage(error))
      return
    }
    const col = columns.findIndex((c) => c.name === column.name)
    setPinned((p) => (column.isKey ? NO_PINNED : patchPinned(p, rowKey(row.cells), col, value)))
  }

  const rowRecord = (cells: Cell[]): CellRecord =>
    Object.fromEntries(columns.map((c, i) => [c.name, cells[i] ?? null]))

  const onDuplicate = async () => {
    const sources = [...selected].sort((a, b) => a - b).flatMap((i) => display[i] ?? [])
    setActionError(null)
    let result
    try {
      result = await duplicate.mutateAsync({
        data: { ...params, rows: sources.map((r) => rowRecord(r.cells)) },
      })
    } catch (error) {
      setActionError(errorMessage(error))
      return
    }
    if (!result.ok) {
      const failed = sources[result.index]
      const generated = new Set(schema.columns.filter((c) => c.generated).map((c) => c.name))
      setRetry({
        error: result.error,
        values: Object.fromEntries(
          columns.flatMap((c, i) => {
            const v = failed?.cells[i]
            return generated.has(c.name) || v === null || v === undefined
              ? []
              : [[c.name, typeof v === 'object' ? JSON.stringify(v) : String(v)]]
          }),
        ),
      })
      return
    }
    let next = pinned
    const ids: string[] = []
    sources.forEach((source, i) => {
      const cells = columns.map((c) => result.rows[i]?.[c.name] ?? null)
      const added = [{ key: rowKey(cells), cells }]
      const sourceKey = rowKey(source.cells)
      ids.push(...copyIds(next, sourceKey, added))
      next = pin(next, sourceKey, added)
    })
    setPinned(next)
    setSelection(new Set(ids))
    setFlash(new Set(ids))
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(NO_SELECTION), FLASH_MS)
  }

  const toggleSort = (column: string) => {
    setPage(0)
    resetView()
    setSort((s) =>
      s?.column !== column
        ? { column, direction: 'asc' }
        : s.direction === 'asc'
          ? { column, direction: 'desc' }
          : undefined,
    )
  }

  const from = total === 0 ? 0 : page * PAGE_SIZE + 1
  const to = from === 0 ? 0 : from - 1 + data.length

  const grid = (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.toolbar)}>
        <div {...stylex.props(styles.where)}>
          <Input
            inputRef={whereRef}
            mono
            aria-label="Row filter"
            placeholder="WHERE …"
            value={whereText}
            onChange={(e) => {
              setWhereText(e.target.value)
              setPage(0)
              resetView()
            }}
          />
        </div>
        <Button
          icon
          variant="ghost"
          aria-label="Refresh rows"
          onClick={() => {
            setPinned(NO_PINNED)
            void refreshRows()
          }}
        >
          <Refresh />
        </Button>
        <div {...stylex.props(styles.spacer)} />
        {selected.size > 0 ? (
          <Button disabled={duplicate.isPending} onClick={() => void onDuplicate()}>
            <Copy />
            <span>
              Duplicate <Num>{selected.size}</Num> {selected.size === 1 ? 'row' : 'rows'}
            </span>
          </Button>
        ) : null}
        {selected.size > 0 ? (
          <Button
            variant="danger"
            onClick={() => setPendingDelete([...selected].map((i) => keyOf(data[i] ?? [])))}
          >
            <Trash />
            <span>
              Delete <Num>{selected.size}</Num> {selected.size === 1 ? 'row' : 'rows'}
            </span>
          </Button>
        ) : null}
        <Button disabled={!editable} onClick={() => setAdding(true)}>
          <Plus /> Add row
        </Button>
        <div {...stylex.props(styles.pager)}>
          <span {...stylex.props(styles.info, rows.isFetching && styles.infoBusy)}>
            <Num>
              {from}–{to}
            </Num>{' '}
            of <Num>{total}</Num> · <Num>{rows.data?.result.elapsedMs ?? 0}</Num> ms
          </span>
          <div {...stylex.props(styles.buttons)}>
            <Button
              icon
              aria-label="Previous page"
              disabled={page === 0}
              onClick={() => {
                setPage(page - 1)
                resetView()
              }}
            >
              <ChevronLeft />
            </Button>
            <Button
              icon
              aria-label="Next page"
              disabled={to >= total}
              onClick={() => {
                setPage(page + 1)
                resetView()
              }}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
      {schema.editBlockedReason ? (
        <div {...stylex.props(styles.banner)}>Read-only: {schema.editBlockedReason}</div>
      ) : null}
      {actionError ? (
        <div role="alert" {...stylex.props(styles.error)}>
          {actionError}
        </div>
      ) : null}
      {rows.isError ? (
        <div role="alert" {...stylex.props(styles.error)}>
          {errorMessage(rows.error)}
        </div>
      ) : null}
      <div {...stylex.props(styles.gridBody, rows.isFetching && styles.dimmed)}>
        <DataGrid
          columns={columns}
          rows={data}
          loading={rows.isPending}
          sort={sort}
          onSortChange={toggleSort}
          onCommit={editable ? onCommit : undefined}
          selected={editable ? selected : undefined}
          onSelectedChange={editable ? setSelected : undefined}
          highlighted={indexesOf(flash)}
        />
      </div>
    </div>
  )

  const structure = (
    <div {...stylex.props(styles.structure)}>
      <table {...stylex.props(styles.table)}>
        <thead>
          <tr>
            {['Column', 'Type', 'Nullable', 'Key', 'Default'].map((h) => (
              <th key={h} {...stylex.props(styles.th)}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {schema.columns.map((c) => (
            <tr key={c.name}>
              <td {...stylex.props(styles.td)}>{c.name}</td>
              <td {...stylex.props(styles.td)}>{c.type}</td>
              <td {...stylex.props(styles.td)}>{c.nullable ? 'yes' : 'no'}</td>
              <td {...stylex.props(styles.td, styles.keyCell)}>
                {c.isPrimaryKey ? (
                  <span role="img" aria-label="Primary key">
                    <Key />
                  </span>
                ) : null}
              </td>
              <td {...stylex.props(styles.td)}>{c.default ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <div {...stylex.props(styles.wrap)}>
      <div {...stylex.props(styles.title)}>
        <span {...stylex.props(styles.crumb)}>{database} /</span>
        <span {...stylex.props(styles.name)}>{table}</span>
      </div>
      <Tabs
        value={tab}
        onValueChange={setTab}
        items={[
          { value: 'data', label: 'Data', content: grid },
          { value: 'structure', label: 'Structure', content: structure },
        ]}
      />
      {adding ? (
        <InsertRowDialog
          columns={schema.columns}
          onClose={() => setAdding(false)}
          onInsert={async (values) => {
            await insert.mutateAsync({ data: { ...params, values } })
          }}
        />
      ) : null}
      {retry ? (
        <InsertRowDialog
          columns={schema.columns}
          initialValues={retry.values}
          initialError={retry.error}
          onClose={() => setRetry(null)}
          onInsert={async (values) => {
            await insert.mutateAsync({ data: { ...params, values } })
          }}
        />
      ) : null}
      {pendingDelete ? (
        <ConfirmDialog
          title="Delete rows"
          message={
            <>
              Delete <Num>{pendingDelete.length}</Num> selected row
              {pendingDelete.length === 1 ? '' : 's'} from {database}.{table}? This cannot be
              undone.
            </>
          }
          confirmLabel="Delete rows"
          busy={remove.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={async () => {
            setActionError(null)
            try {
              await remove.mutateAsync({ data: { ...params, keys: pendingDelete } })
              const gone = new Set(pendingDelete.map((k) => JSON.stringify(Object.values(k))))
              setPinned((p) => unpinKeys(p, gone))
              setSelection(NO_SELECTION)
            } catch (error) {
              setActionError(errorMessage(error))
            }
            setPendingDelete(null)
          }}
        />
      ) : null}
    </div>
  )
}

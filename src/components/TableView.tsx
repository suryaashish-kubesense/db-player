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
import { foreignKeyTarget } from '~/lib/foreignKeys'
import { rowsQuery, schemaQuery } from '~/lib/queries'
import { useDraftSaver } from '~/lib/useDraftSaver'
import { useWorkspaceActions } from '~/lib/workspace'
import {
  NO_PINNED,
  changeDraft,
  copyIds,
  mergePinned,
  patchPinned,
  pin,
  saveDraft,
  unpinKeys,
  type DraftCopy,
  type DraftStatus,
  type Pinned,
  type SavedCopy,
} from '~/lib/pinnedCopies'
import type { Cell, CellRecord, DuplicateOutcome, OrderBy, TabId } from '~/lib/types'
import { deleteRows, duplicateRows, insertRow, updateRow } from '~/server/fns'
import { color, duration, ease, fontSize, size, space } from '../tokens.stylex'
import { ConfirmDialog } from './ConfirmDialog'
import { DataGrid, type GridColumn, type GridDraft, type GridLink } from './DataGrid'
import { InsertRowDialog } from './InsertRowDialog'
import { Button } from './ui/Button'
import { ChevronLeft, ChevronRight, Copy, Key, Plus, Refresh, Trash } from './ui/icons'
import { Input } from './ui/Input'
import { Tabs } from './ui/Tabs'
import { Num } from './ui/Num'

const PAGE_SIZE = 200
const NO_SELECTION: ReadonlySet<string> = new Set()
const FLASH_MS = 1600
const NO_CONFLICTS: ReadonlySet<number> = new Set()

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

type Props = {
  tabId: TabId
  /** The tab's stored row filter. It changes when something else, such as a foreign key link, sets it. */
  savedWhere: string
  connectionId: string
  database: string
  table: string
}

export function TableView({ tabId, savedWhere, connectionId, database, table }: Props) {
  const qc = useQueryClient()
  const actions = useWorkspaceActions()
  const { data: schema } = useSuspenseQuery(schemaQuery(connectionId, database, table))
  const [tab, setTab] = useState<'data' | 'structure'>('data')
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<OrderBy | undefined>()
  const [whereText, setWhereText] = useState(savedWhere)
  const [seenWhere, setSeenWhere] = useState(savedWhere)
  const saveWhere = useDraftSaver({ id: tabId })
  const [where] = useDebouncedValue(whereText, { wait: 400 })
  const [selection, setSelection] = useState(NO_SELECTION)
  const [pinned, setPinned] = useState<Pinned>(NO_PINNED)
  const [flash, setFlash] = useState(NO_SELECTION)
  const flashTimer = useRef<number>(undefined)
  const [adding, setAdding] = useState(false)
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

  /** The stored filter moved on its own, and a save of the user's typing is not that. */
  if (savedWhere !== seenWhere) {
    setSeenWhere(savedWhere)
    if (savedWhere !== whereText) {
      setWhereText(savedWhere)
      setPage(0)
      resetView()
    }
  }

  const update = useMutation({ mutationFn: updateRow, onSuccess: refreshRows })
  const saveCopy = useMutation({ mutationFn: duplicateRows, onSettled: refreshRows })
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
      generated: meta?.generated,
      linked: schema.foreignKeys.some((fk) => fk.links.some((l) => l.column === c.name)),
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
    setSelection(
      new Set([...next].flatMap((i) => (display[i]?.draft ? [] : (display[i]?.id ?? [])))),
    )
  const conflictIndexes = (names: readonly string[]) =>
    new Set(names.map((n) => columns.findIndex((c) => c.name === n)).filter((i) => i >= 0))
  const gridDrafts = new Map<number, GridDraft>(
    display.flatMap((r, i) =>
      r.draft
        ? [
            [
              i,
              r.draft.status.kind === 'failed'
                ? {
                    error: r.draft.status.error,
                    conflicts: conflictIndexes(r.draft.status.conflicts),
                  }
                : { error: null, conflicts: NO_CONFLICTS },
            ] as const,
          ]
        : [],
    ),
  )
  const failedRows = display.flatMap((r, i) =>
    r.draft?.status.kind === 'failed' ? [{ at: i + 1, error: r.draft.status.error }] : [],
  )
  const total = rows.data?.total ?? 0

  /** Saved rows only. A draft has no settled value to follow, and a NULL part leaves nothing to open. */
  const linkAt = (rowIndex: number, colIndex: number): GridLink | null => {
    const row = display[rowIndex]
    const name = columns[colIndex]?.name
    if (!row || row.draft || name === undefined) return null
    const fk = schema.foreignKeys.find((k) => k.links.some((l) => l.column === name))
    if (!fk) return null
    const target = foreignKeyTarget(
      fk,
      (column) => row.cells[columns.findIndex((c) => c.name === column)],
      (column) => columns.find((c) => c.name === column)?.type ?? '',
    )
    if (!target) return null
    return {
      label: target.label,
      follow: () => {
        setActionError(null)
        actions
          .openTable(connectionId, target.database, target.table, {
            where: target.where,
            after: tabId,
          })
          .catch((error: unknown) => setActionError(errorMessage(error)))
      },
    }
  }

  const onCommit = async (rowIndex: number, column: GridColumn, value: string | null) => {
    const row = display[rowIndex]
    if (!row) return
    const col = columns.findIndex((c) => c.name === column.name)
    if (row.draft) {
      setPinned((p) =>
        changeDraft(p, row.draft?.id ?? '', (d) => ({
          ...d,
          cells: d.cells.map((v, i) => (i === col ? value : v)),
        })),
      )
      return
    }
    setActionError(null)
    try {
      await update.mutateAsync({
        data: { ...params, key: keyOf(row.cells), changes: { [column.name]: value } },
      })
    } catch (error) {
      setActionError(errorMessage(error))
      return
    }
    setPinned((p) => (column.isKey ? NO_PINNED : patchPinned(p, rowKey(row.cells), col, value)))
  }

  const rowRecord = (cells: Cell[]): CellRecord =>
    Object.fromEntries(columns.map((c, i) => [c.name, cells[i] ?? null]))

  const showSaved = (ids: string[]) => {
    setSelection(new Set(ids))
    setFlash(new Set(ids))
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(NO_SELECTION), FLASH_MS)
  }

  const savedCopy = (row: Extract<DuplicateOutcome, { ok: true }>['row']): SavedCopy => {
    const cells = columns.map((c) => row[c.name] ?? null)
    return { kind: 'saved', key: rowKey(cells), cells }
  }

  const draftOf = (cells: Cell[], status: DraftStatus, id: string): DraftCopy => ({
    kind: 'draft',
    id,
    cells,
    status,
  })

  /** Generated columns stay empty until the database fills them. */
  const onDuplicate = () => {
    let next = pinned
    for (const source of [...selected].sort((a, b) => a - b).flatMap((i) => display[i] ?? [])) {
      const cells = source.cells.map((v, i) => (columns[i]?.generated ? null : v))
      next = pin(next, rowKey(source.cells), [draftOf(cells, { kind: 'new' }, crypto.randomUUID())])
    }
    setPinned(next)
  }

  const onSaveDraft = async (
    rowIndex: number,
    edit?: { column: GridColumn; value: string | null },
  ) => {
    const draft = display[rowIndex]?.draft
    if (!draft || saveCopy.isPending) return
    const col = edit ? columns.findIndex((c) => c.name === edit.column.name) : -1
    const cells = draft.cells.map((v, i) => (i === col ? (edit?.value ?? null) : v))
    setActionError(null)
    let outcome: DuplicateOutcome | undefined
    try {
      ;[outcome] = await saveCopy.mutateAsync({ data: { ...params, rows: [rowRecord(cells)] } })
    } catch (error) {
      setActionError(errorMessage(error))
      return
    }
    if (!outcome) return
    if (!outcome.ok) {
      setPinned((p) =>
        changeDraft(p, draft.id, () =>
          draftOf(
            cells,
            { kind: 'failed', error: outcome.error, conflicts: outcome.conflicts },
            draft.id,
          ),
        ),
      )
      return
    }
    const copy = savedCopy(outcome.row)
    setPinned((p) => saveDraft(p, draft.id, copy).pinned)
    showSaved([saveDraft(pinned, draft.id, copy).id])
  }

  const onDiscardDraft = (rowIndex: number) => {
    const draft = display[rowIndex]?.draft
    if (draft) setPinned((p) => changeDraft(p, draft.id, () => null))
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
              saveWhere(e.target.value)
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
            resetView()
            void refreshRows()
          }}
        >
          <Refresh />
        </Button>
        <div {...stylex.props(styles.spacer)} />
        {selected.size > 0 ? (
          <Button onClick={onDuplicate}>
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
      {failedRows.length > 0 ? (
        <div role="status" {...stylex.props(styles.error)}>
          {failedRows.map((r) => (
            <div key={r.at}>
              {failedRows.length > 1 ? `Row ${r.at}: ` : ''}
              {r.error}
            </div>
          ))}
          <div>
            {failedRows.length === 1
              ? 'This copy could not be saved'
              : 'These copies could not be saved'}
            . Edit the highlighted cells and save again.
          </div>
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
          drafts={gridDrafts}
          onSaveDraft={(i, edit) => void onSaveDraft(i, edit)}
          onDiscardDraft={onDiscardDraft}
          linkAt={linkAt}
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

import {
  columnResizingFeature,
  columnSizingFeature,
  createColumnHelper,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { formatCell } from '~/lib/format'
import type { Cell, OrderBy } from '~/lib/types'
import { isNumericType } from '~/lib/numeric'
import { color, duration, ease, font, fontSize, media, radius } from '../tokens.stylex'
import { PendingPane } from './PendingPane'
import { Checkbox } from './ui/Checkbox'
import { ArrowDown, ArrowUp, ArrowUpRight, Check, Close, Key } from './ui/icons'
import { Button } from './ui/Button'
import { Input } from './ui/Input'

const ROW_HEIGHT = 28
const HEAD_HEIGHT = 36
const SELECT_WIDTH = 36
const DRAFT_SELECT_WIDTH = 64
const MIN_WIDTH = 72
const MAX_WIDTH = 360
const SAMPLE_ROWS = 50
const MONO_GLYPH = 7.2
const LINK_ROOM = 28

const fade = stylex.keyframes({ from: { opacity: 1 }, to: { opacity: 0 } })

const styles = stylex.create({
  scroller: {
    flex: 1,
    minHeight: 0,
    overflow: 'auto',
    position: 'relative',
    backgroundColor: color.bg,
  },
  inner: (width: number, height: number) => ({ width, height, position: 'relative' }),
  headRow: (template: string, width: number) => ({
    display: 'grid',
    gridTemplateColumns: template,
    width,
    position: 'sticky',
    top: 0,
    zIndex: 2,
    height: HEAD_HEIGHT,
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.borderStrong,
  }),
  headCell: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    paddingInline: 10,
    minWidth: 0,
    cursor: 'pointer',
    userSelect: 'none',
    outline: 'none',
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
      ':focus-visible': color.hover,
    },
    transitionProperty: 'background-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
  },
  headNumeric: { alignItems: 'flex-end' },
  selectHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headName: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    maxWidth: '100%',
    fontSize: fontSize.xs,
    fontWeight: 600,
  },
  headText: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  headIcon: { display: 'flex', flexShrink: 0, color: color.muted },
  headType: {
    maxWidth: '100%',
    fontSize: 11,
    color: color.muted,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  resizer: {
    position: 'absolute',
    top: 0,
    right: -4,
    bottom: 0,
    width: 9,
    zIndex: 3,
    cursor: 'col-resize',
    touchAction: 'none',
    display: 'flex',
    justifyContent: 'center',
  },
  resizerLine: {
    width: 1,
    height: '100%',
    backgroundColor: {
      default: color.border,
      ':hover': { default: null, [media.hover]: color.muted },
    },
  },
  resizerActive: { backgroundColor: color.muted, width: 2 },
  row: (template: string, width: number, y: number) => ({
    display: 'grid',
    gridTemplateColumns: template,
    width,
    height: ROW_HEIGHT,
    position: 'absolute',
    top: 0,
    left: 0,
    transform: `translateY(${y}px)`,
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
  }),
  rowSelected: { backgroundColor: color.selection },
  rowDraft: {
    backgroundColor: `color-mix(in srgb, ${color.primary} ${color.tintRest}, transparent)`,
    boxShadow: `inset 2px 0 0 ${color.primary}`,
    outline: { default: 'none', ':focus-visible': `1px solid ${color.borderStrong}` },
    outlineOffset: -1,
  },
  rowFlash: {
    '::before': {
      content: '""',
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      backgroundColor: `color-mix(in srgb, ${color.success} ${color.tintActive}, transparent)`,
      animationName: { default: fade, [media.reducedMotion]: 'none' },
      animationDuration: '1.4s',
      animationTimingFunction: ease.out,
    },
  },
  cell: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    paddingInline: 10,
    minWidth: 0,
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    fontVariantNumeric: 'tabular-nums',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  numeric: { justifyContent: 'flex-end' },
  linked: { paddingInlineEnd: LINK_ROOM },
  link: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineEnd: 4,
    marginBlock: 'auto',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 20,
    height: 20,
    padding: 0,
    borderWidth: 0,
    borderRadius: radius.sm,
    cursor: 'pointer',
    color: color.text,
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.active },
      ':focus-visible': color.active,
    },
    opacity: {
      default: 0.6,
      [media.hover]: {
        default: 0.3,
        [stylex.when.ancestor(':hover')]: 0.75,
        ':hover': 1,
      },
      ':focus-visible': 1,
    },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    transitionProperty: 'opacity, background-color, transform',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    transform: { default: 'none', ':active': 'scale(0.9)' },
  },
  selectCell: { justifyContent: 'center', paddingInline: 0 },
  draftActions: { justifyContent: 'center', gap: 2, paddingInline: 0 },
  conflict: {
    color: color.danger,
    backgroundColor: `color-mix(in srgb, ${color.danger} ${color.tintActive}, transparent)`,
    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color.danger} 45%, transparent)`,
  },
  editable: { cursor: 'cell' },
  null: { color: color.muted, fontStyle: 'italic' },
  editing: { padding: 0, overflow: 'visible' },
  empty: { padding: 24, color: color.muted, fontSize: fontSize.xs },
})

export type GridColumn = {
  name: string
  type: string
  nullable?: boolean
  isKey?: boolean
  /** Filled in by the database (auto-increment, computed), so an unsaved row shows it as "auto". */
  generated?: boolean
  /** Part of a foreign key. Its cells leave room for the link arrow, whether or not they have one. */
  linked?: boolean
}

/** A cell's arrow to the row it points at. */
export type GridLink = { label: string; follow: () => void }

/** A row that exists only here, not yet saved. `error` and `conflicts` (column indexes) are set once a save was refused. */
export type GridDraft = { error: string | null; conflicts: ReadonlySet<number> }

type CellEdit = { column: GridColumn; value: string | null }

type Props = {
  columns: GridColumn[]
  rows: Cell[][]
  /** True until the first page arrives; shows a loading state instead of "No rows.". */
  loading?: boolean
  sort?: OrderBy
  onSortChange?: (column: string) => void
  /** Enables inline editing; resolves once the value is persisted, rejects with the failure. */
  onCommit?: (rowIndex: number, column: GridColumn, value: string | null) => Promise<void>
  selected?: ReadonlySet<number>
  onSelectedChange?: (selected: Set<number>) => void
  /** Rows to flash briefly, such as ones that were just inserted. */
  highlighted?: ReadonlySet<number>
  /** Unsaved rows by index. Their edits go to `onCommit` without being persisted. */
  drafts?: ReadonlyMap<number, GridDraft>
  /** Saves an unsaved row, with the cell edit that was just made if any. */
  onSaveDraft?: (rowIndex: number, edit?: CellEdit) => void
  onDiscardDraft?: (rowIndex: number) => void
  /** The link a cell offers, or `null` for none. Called while rendering a cell, so keep it cheap. */
  linkAt?: (rowIndex: number, colIndex: number) => GridLink | null
}

const NO_DRAFTS: ReadonlyMap<number, GridDraft> = new Map()

const focusOnMount = (el: HTMLElement | null) => el?.focus()

const features = tableFeatures({ columnSizingFeature, columnResizingFeature })
const helper = createColumnHelper<typeof features, Cell[]>()

const isNumeric = (c: GridColumn) => isNumericType(c.type)

/** Widths from the header, the type label and the first rows, so nothing is clipped on load. */
function measure(columns: GridColumn[], rows: Cell[][]): number[] {
  const sample = rows.slice(0, SAMPLE_ROWS)
  return columns.map((c, i) => {
    const head = c.name.length * 7.4 + 20 + (c.isKey ? 18 : 0) + 18
    const room = c.linked ? LINK_ROOM - 10 : 0
    const type = c.type.length * 7.2 + 20
    const body =
      sample.reduce((max, row) => Math.max(max, Math.min(formatCell(row[i]).length, 60)), 0) *
        MONO_GLYPH +
      20
    return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, head, type, body + room)))
  })
}

/** Remounts when the column set changes, so measured and user-set widths never leak across results. */
export function DataGrid(props: Props) {
  return <Grid key={props.columns.map((c) => c.name).join('\u0000')} {...props} />
}

function Grid({
  columns,
  rows,
  loading,
  sort,
  onSortChange,
  onCommit,
  selected,
  onSelectedChange,
  highlighted,
  drafts = NO_DRAFTS,
  onSaveDraft,
  onDiscardDraft,
  linkAt,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<{ row: number; col: number; original: string } | null>(
    null,
  )
  const editRef = useRef(editing)
  const [draft, setDraft] = useState('')
  const [measured, setMeasured] = useState<number[] | null>(null)
  if (measured === null && rows.length > 0) setMeasured(measure(columns, rows))
  const sizes = measured ?? measure(columns, [])

  const tableColumns = helper.columns(
    columns.map((c, i) =>
      helper.accessor((row) => row[i], {
        id: String(i),
        header: c.name,
        size: sizes[i],
        minSize: 48,
        maxSize: 1200,
      }),
    ),
  )
  const table = useTable({
    features,
    columns: tableColumns,
    data: rows,
    columnResizeMode: 'onChange',
  })
  const tableRows = table.getRowModel().rows
  const headers = table.getHeaderGroups()[0]?.headers ?? []

  const virtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })

  const focusRow = (index: number) =>
    scrollRef.current?.querySelector<HTMLElement>(`[data-row="${index}"]`)?.focus()

  const endEdit = () => {
    editRef.current = null
    setEditing(null)
  }

  useHotkey(
    'Escape',
    () => {
      const row = editRef.current?.row
      endEdit()
      if (row !== undefined && drafts.has(row)) focusRow(row)
    },
    { enabled: editing !== null },
  )

  const selectable = selected !== undefined && onSelectedChange !== undefined
  const selectWidth = drafts.size > 0 ? DRAFT_SELECT_WIDTH : SELECT_WIDTH
  const columnWidths = headers.map((h) => h.getSize())
  const template = `${selectable ? `${selectWidth}px ` : ''}${columnWidths.map((w) => `${w}px`).join(' ')}`
  const width = (selectable ? selectWidth : 0) + columnWidths.reduce((a, b) => a + b, 0)
  const firstDraft = Math.min(...drafts.keys())

  /** `save` is Enter: on an unsaved row it saves the row, on a saved one the edit is the save. */
  const commit = async (save: boolean) => {
    const current = editRef.current
    if (!current || !onCommit) return
    const column = columns[current.col]
    if (!column) return
    const { row, original } = current
    const unsaved = drafts.has(row)
    endEdit()
    const changed = draft !== original
    const value = draft === '' && column.nullable ? null : draft
    if (unsaved && save) {
      onSaveDraft?.(row, changed ? { column, value } : undefined)
      return
    }
    if (changed) await onCommit(row, column, value)
    if (unsaved) focusRow(row)
  }

  const selectableRows = rows.length - drafts.size
  const pickable = selected ? [...selected].filter((i) => !drafts.has(i)).length : 0
  const allSelected = selectableRows > 0 && pickable === selectableRows

  return (
    <div ref={scrollRef} {...stylex.props(styles.scroller)}>
      <div {...stylex.props(styles.headRow(template, width))} role="row">
        {selectable ? (
          <div {...stylex.props(styles.selectHead)}>
            <Checkbox
              ariaLabel="Select all rows"
              checked={allSelected}
              onCheckedChange={(on) =>
                onSelectedChange(
                  on ? new Set(rows.flatMap((_, i) => (drafts.has(i) ? [] : [i]))) : new Set(),
                )
              }
            />
          </div>
        ) : null}
        {headers.map((header, i) => {
          const c = columns[i]
          if (!c) return null
          const sorted = sort?.column === c.name ? sort.direction : null
          return (
            <div
              key={header.id}
              role="columnheader"
              tabIndex={onSortChange ? 0 : undefined}
              aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
              {...stylex.props(styles.headCell, isNumeric(c) && styles.headNumeric)}
              onClick={() => onSortChange?.(c.name)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                onSortChange?.(c.name)
              }}
            >
              <span {...stylex.props(styles.headName)}>
                {c.isKey ? (
                  <span {...stylex.props(styles.headIcon)} role="img" aria-label="Key column">
                    <Key />
                  </span>
                ) : null}
                <span {...stylex.props(styles.headText)}>{c.name}</span>
                {sorted ? (
                  <span {...stylex.props(styles.headIcon)}>
                    {sorted === 'asc' ? <ArrowUp /> : <ArrowDown />}
                  </span>
                ) : null}
              </span>
              <span {...stylex.props(styles.headType)}>{c.type}</span>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize ${c.name}`}
                {...stylex.props(styles.resizer)}
                onMouseDown={header.getResizeHandler()}
                onTouchStart={header.getResizeHandler()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  header.column.resetSize()
                }}
              >
                <div
                  {...stylex.props(
                    styles.resizerLine,
                    header.column.getIsResizing() && styles.resizerActive,
                  )}
                />
              </div>
            </div>
          )
        })}
      </div>

      {rows.length === 0 ? (
        loading ? (
          <PendingPane />
        ) : (
          <div {...stylex.props(styles.empty)}>No rows.</div>
        )
      ) : null}

      <div {...stylex.props(styles.inner(width, virtualizer.getTotalSize()))}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = tableRows[item.index]
          if (!row) return null
          const isSelected = selected?.has(item.index) ?? false
          const unsaved = drafts.get(item.index)
          return (
            <div
              key={row.id}
              role="row"
              data-row={item.index}
              data-draft={unsaved ? '' : undefined}
              tabIndex={unsaved ? 0 : undefined}
              ref={item.index === firstDraft ? focusOnMount : undefined}
              {...stylex.props(
                styles.row(template, width, item.start),
                isSelected && styles.rowSelected,
                unsaved && styles.rowDraft,
                highlighted?.has(item.index) && styles.rowFlash,
              )}
              onKeyDown={
                unsaved
                  ? (e) => {
                      if (e.target !== e.currentTarget) return
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        onSaveDraft?.(item.index)
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        onDiscardDraft?.(item.index)
                      }
                    }
                  : undefined
              }
            >
              {selectable && unsaved ? (
                <div {...stylex.props(styles.cell, styles.draftActions)}>
                  <Button
                    icon
                    small
                    variant="ghost"
                    aria-label="Save row"
                    title="Save row (Enter)"
                    onClick={() => onSaveDraft?.(item.index)}
                  >
                    <Check />
                  </Button>
                  <Button
                    icon
                    small
                    variant="ghost"
                    aria-label="Discard row"
                    title="Discard row (Escape)"
                    onClick={() => onDiscardDraft?.(item.index)}
                  >
                    <Close />
                  </Button>
                </div>
              ) : selectable ? (
                <div {...stylex.props(styles.cell, styles.selectCell)}>
                  <Checkbox
                    ariaLabel={`Select row ${item.index + 1}`}
                    checked={isSelected}
                    onCheckedChange={(on) => {
                      const next = new Set(selected)
                      if (on) next.add(item.index)
                      else next.delete(item.index)
                      onSelectedChange(next)
                    }}
                  />
                </div>
              ) : null}
              {row.getAllCells().map((cell, colIndex) => {
                const value = cell.getValue()
                const column = columns[colIndex]
                const isEditing = editing?.row === item.index && editing.col === colIndex
                const auto = unsaved && column?.generated
                const conflict = unsaved?.conflicts.has(colIndex)
                const link = isEditing ? null : (linkAt?.(item.index, colIndex) ?? null)
                return (
                  <div
                    key={cell.id}
                    role="gridcell"
                    data-conflict={conflict ? '' : undefined}
                    {...stylex.props(
                      styles.cell,
                      column && isNumeric(column) && styles.numeric,
                      column?.linked && styles.linked,
                      onCommit && styles.editable,
                      (value === null || auto) && styles.null,
                      conflict && styles.conflict,
                      isEditing && styles.editing,
                    )}
                    title={conflict && unsaved?.error ? unsaved.error : formatCell(value)}
                    onDoubleClick={() => {
                      if (!onCommit || auto) return
                      const text = value === null || value === undefined ? '' : formatCell(value)
                      const next = { row: item.index, col: colIndex, original: text }
                      setDraft(text)
                      editRef.current = next
                      setEditing(next)
                    }}
                  >
                    {isEditing ? (
                      <Input
                        autoFocus
                        aria-label={`Edit ${columns[colIndex]?.name ?? 'cell'}`}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={() => {
                          if (unsaved) void commit(false)
                          else endEdit()
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void commit(true)
                          }
                        }}
                      />
                    ) : auto ? (
                      'auto'
                    ) : (
                      formatCell(value)
                    )}
                    {link ? (
                      <button
                        type="button"
                        aria-label={link.label}
                        title={link.label}
                        {...stylex.props(styles.link)}
                        onClick={(e) => {
                          e.stopPropagation()
                          link.follow()
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <ArrowUpRight />
                      </button>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { formatCell } from '~/lib/format'
import type { Cell, OrderBy } from '~/lib/types'
import { color, font } from '../tokens.stylex'
import { Checkbox } from './ui/Checkbox'
import { Input } from './ui/Input'

const ROW_HEIGHT = 26
const COL_WIDTH = 180
const SELECT_WIDTH = 36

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
    height: 34,
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.borderStrong,
  }),
  headCell: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    paddingInline: 8,
    minWidth: 0,
    cursor: 'pointer',
    userSelect: 'none',
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
    backgroundColor: { default: 'transparent', ':hover': color.hover },
  },
  headName: {
    fontSize: 12,
    fontWeight: 600,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  headType: {
    fontFamily: font.mono,
    fontSize: 10,
    color: color.faint,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  keyMark: { color: color.muted },
  row: (template: string, width: number, y: number) => ({
    display: 'grid',
    gridTemplateColumns: template,
    width,
    height: ROW_HEIGHT,
    position: 'absolute',
    top: 0,
    left: 0,
    transform: `translateY(${y}px)`,
  }),
  rowSelected: { backgroundColor: color.selection },
  cell: {
    display: 'flex',
    alignItems: 'center',
    paddingInline: 8,
    minWidth: 0,
    fontFamily: font.mono,
    fontSize: 12,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  selectCell: { justifyContent: 'center', paddingInline: 0 },
  editable: { cursor: 'cell' },
  null: { color: color.faint, fontStyle: 'italic' },
  editing: { padding: 0, overflow: 'visible' },
  empty: { padding: 24, color: color.muted, fontSize: 12 },
})

export type GridColumn = { name: string; type: string; nullable?: boolean; isKey?: boolean }

type Props = {
  columns: GridColumn[]
  rows: Cell[][]
  sort?: OrderBy
  onSortChange?: (column: string) => void
  /** Enables inline editing; resolves once the value is persisted, rejects with the failure. */
  onCommit?: (rowIndex: number, column: GridColumn, value: string | null) => Promise<void>
  selected?: ReadonlySet<number>
  onSelectedChange?: (selected: Set<number>) => void
}

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, Cell[]>()

export function DataGrid({
  columns,
  rows,
  sort,
  onSortChange,
  onCommit,
  selected,
  onSelectedChange,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<{ row: number; col: number; original: string } | null>(
    null,
  )
  const [draft, setDraft] = useState('')

  const tableColumns = helper.columns(
    columns.map((c, i) => helper.accessor((row) => row[i], { id: String(i), header: c.name })),
  )
  const table = useTable({ features, columns: tableColumns, data: rows })
  const tableRows = table.getRowModel().rows

  const virtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })

  useHotkey('Escape', () => setEditing(null), { enabled: editing !== null })

  const selectable = selected !== undefined && onSelectedChange !== undefined
  const template = `${selectable ? `${SELECT_WIDTH}px ` : ''}${columns.map(() => `${COL_WIDTH}px`).join(' ')}`
  const width = (selectable ? SELECT_WIDTH : 0) + columns.length * COL_WIDTH

  const commit = async () => {
    if (!editing || !onCommit) return
    const column = columns[editing.col]
    if (!column) return
    const { row, original } = editing
    setEditing(null)
    if (draft === original) return
    const value = draft === '' && column.nullable ? null : draft
    await onCommit(row, column, value)
  }

  const allSelected = rows.length > 0 && selected?.size === rows.length

  return (
    <div ref={scrollRef} {...stylex.props(styles.scroller)}>
      <div {...stylex.props(styles.headRow(template, width))} role="row">
        {selectable ? (
          <div {...stylex.props(styles.cell, styles.selectCell)}>
            <Checkbox
              ariaLabel="Select all rows"
              checked={allSelected}
              onCheckedChange={(on) =>
                onSelectedChange(on ? new Set(rows.map((_, i) => i)) : new Set())
              }
            />
          </div>
        ) : null}
        {columns.map((c, i) => (
          <div
            key={i}
            role="columnheader"
            tabIndex={onSortChange ? 0 : undefined}
            aria-sort={
              sort?.column !== c.name
                ? 'none'
                : sort.direction === 'asc'
                  ? 'ascending'
                  : 'descending'
            }
            {...stylex.props(styles.headCell)}
            onClick={() => onSortChange?.(c.name)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onSortChange?.(c.name)
            }}
          >
            <span {...stylex.props(styles.headName)}>
              {c.isKey ? <span {...stylex.props(styles.keyMark)}>key </span> : null}
              {c.name}
              {sort?.column === c.name ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}
            </span>
            <span {...stylex.props(styles.headType)}>{c.type}</span>
          </div>
        ))}
      </div>

      {rows.length === 0 ? <div {...stylex.props(styles.empty)}>No rows.</div> : null}

      <div {...stylex.props(styles.inner(width, virtualizer.getTotalSize()))}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = tableRows[item.index]
          if (!row) return null
          const isSelected = selected?.has(item.index) ?? false
          return (
            <div
              key={row.id}
              role="row"
              data-row={item.index}
              {...stylex.props(
                styles.row(template, width, item.start),
                isSelected && styles.rowSelected,
              )}
            >
              {selectable ? (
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
                const isEditing = editing?.row === item.index && editing.col === colIndex
                return (
                  <div
                    key={cell.id}
                    role="gridcell"
                    {...stylex.props(
                      styles.cell,
                      onCommit && styles.editable,
                      value === null && styles.null,
                      isEditing && styles.editing,
                    )}
                    title={formatCell(value)}
                    onDoubleClick={() => {
                      if (!onCommit) return
                      const text = value === null || value === undefined ? '' : formatCell(value)
                      setDraft(text)
                      setEditing({ row: item.index, col: colIndex, original: text })
                    }}
                  >
                    {isEditing ? (
                      <Input
                        autoFocus
                        mono
                        aria-label={`Edit ${columns[colIndex]?.name ?? 'cell'}`}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={() => setEditing(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void commit()
                          }
                        }}
                      />
                    ) : (
                      formatCell(value)
                    )}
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

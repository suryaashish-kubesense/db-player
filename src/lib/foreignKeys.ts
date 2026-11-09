import { formatCell } from './format'
import { isNumericType } from './numeric'
import type { Cell, ForeignKey } from './types'

export type ForeignKeyTarget = {
  database: string
  table: string
  /** Raw SQL for a WHERE box that selects the referenced row. */
  where: string
  /** Names the row for a screen reader, such as `Open dashboards row 9bd27e62…`. */
  label: string
}

const BINARY_TYPE = /binary|blob/i
const HEX_LITERAL = /^0x[0-9a-f]+$/i
const INTEGER_TEXT = /^-?\d+$/
const SHORT_VALUE = 12

export const quoteIdentifier = (name: string) => `\`${name.replaceAll('`', '``')}\``

/** A string literal that reads back as the same text. Quotes double, and backslash and NUL escape. */
export const quoteString = (value: string) =>
  `'${value.replaceAll('\\', '\\\\').replaceAll("'", "''").replaceAll('\0', '\\0')}'`

/**
 * The literal that makes MySQL compare a cell to its column exactly. Integers stay bare, so a
 * BIGINT above 2^53 that arrives as text is not rounded, and binary columns take the hex form
 * the grid shows. Everything else is quoted text, which MySQL converts to the column's type.
 * Returns `null` for a value that cannot be a key: NULL, JSON, or a non-finite number.
 */
function literal(value: Cell, type: string): string | null {
  if (value === null || typeof value === 'object') return null
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null
  if (BINARY_TYPE.test(type) && HEX_LITERAL.test(value)) return value
  if (isNumericType(type) && INTEGER_TEXT.test(value)) return value
  return quoteString(value)
}

const shorten = (value: Cell) => {
  const text = formatCell(value)
  return text.length > SHORT_VALUE ? `${text.slice(0, 8)}…` : text
}

/**
 * Where a row's foreign key points, or `null` when the row holds NULL in any column of it. A
 * composite key is one target, ANDed across its columns.
 */
export function foreignKeyTarget(
  fk: ForeignKey,
  cellOf: (column: string) => Cell | undefined,
  typeOf: (column: string) => string,
): ForeignKeyTarget | null {
  const terms: string[] = []
  const shown: string[] = []
  for (const { column, referencedColumn } of fk.links) {
    const value = cellOf(column)
    const text = value === undefined ? null : literal(value, typeOf(column))
    if (value === undefined || text === null) return null
    terms.push(`${quoteIdentifier(referencedColumn)} = ${text}`)
    shown.push(shorten(value))
  }
  return {
    database: fk.references.database,
    table: fk.references.table,
    where: terms.join(' AND '),
    label: `Open ${fk.references.table} row ${shown.join(', ')}`,
  }
}

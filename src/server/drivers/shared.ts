import type { Cell, ForeignKey, ForeignKeyLink, SqlSchema } from '~/lib/types'

export const DEFAULT_ROW_CAP = 1000

export function normalizeCell(value: unknown): Cell {
  if (value === null || value === undefined) return null
  if (Buffer.isBuffer(value)) return `0x${value.toString('hex')}`
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'object') return JSON.parse(JSON.stringify(value)) as Cell
  return value as Cell
}

export function fingerprint(parts: unknown[]): string {
  return JSON.stringify(parts)
}

export const SQL_SCHEMA_ROW_CAP = 30_000

/** Database and table names are user data, so they key prototype-free objects. */
export function groupColumns(rows: Record<string, unknown>[]): SqlSchema {
  const schema: SqlSchema = Object.create(null)
  for (const r of rows) {
    const tables = (schema[String(r.db)] ??= Object.create(null))
    ;(tables[String(r.tbl)] ??= []).push({ name: String(r.col), type: String(r.type) })
  }
  return schema
}

/** One row of `KEY_COLUMN_USAGE` for a foreign key column, ordered by constraint then position. */
export type ForeignKeyRow = {
  name: string
  column: string
  refDatabase: string
  refTable: string
  refColumn: string
}

/** Rows of the same constraint become one key. The input must already be ordered by constraint and position. */
export function groupForeignKeys(rows: ForeignKeyRow[]): ForeignKey[] {
  const keys: ForeignKey[] = []
  let last: { name: string; key: ForeignKey } | undefined
  for (const r of rows) {
    const link: ForeignKeyLink = { column: r.column, referencedColumn: r.refColumn }
    if (last?.name === r.name) {
      last.key.links.push(link)
      continue
    }
    const key: ForeignKey = {
      name: r.name,
      references: { database: r.refDatabase, table: r.refTable },
      links: [link],
    }
    keys.push(key)
    last = { name: r.name, key }
  }
  return keys
}

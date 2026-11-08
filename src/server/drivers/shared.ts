import type { Cell, SqlSchema } from '~/lib/types'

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

export function groupColumns(rows: Record<string, unknown>[]): SqlSchema {
  const schema: SqlSchema = {}
  for (const r of rows) {
    const tables = (schema[String(r.db)] ??= {})
    ;(tables[String(r.tbl)] ??= []).push({ name: String(r.col), type: String(r.type) })
  }
  return schema
}

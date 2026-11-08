import type { Cell } from '~/lib/types'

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

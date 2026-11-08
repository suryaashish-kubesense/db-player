export const DEFAULT_ROW_CAP = 1000

export function normalizeCell(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return `0x${value.toString('hex')}`
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return value.toISOString()
  return value
}

export function fingerprint(parts: unknown[]): string {
  return JSON.stringify(parts)
}

import { z } from 'zod'

/** Wire shapes shared by the Redis driver, the server functions and the UI. */

export const REDIS_MAX_DB_INDEX = 9999

/** A db index Redis can open. Only `parseRedisDb` and `redisDbSchema` make one. */
export type RedisDb = number & { readonly __brand: 'RedisDb' }

/**
 * The one place a db index comes in from text, the `database` column or an MCP argument.
 * Decimal digits only, 0 to 9999. `formatRedisDb` is its inverse.
 */
export function parseRedisDb(text: string): RedisDb | null {
  if (!/^\d+$/.test(text)) return null
  const index = Number(text)
  return index <= REDIS_MAX_DB_INDEX ? (index as RedisDb) : null
}

export const formatRedisDb = (db: RedisDb): string => String(db)

export const redisDbMessage = `The db index must be a whole number from 0 to ${REDIS_MAX_DB_INDEX}.`

/** The db a connection or tab opens with: its `database` text, db 0 when empty or unusable. */
export const redisDbOf = (database: string | null | undefined): RedisDb =>
  (database ? parseRedisDb(database) : null) ?? (0 as RedisDb)

export const redisDbSchema = z.custom<RedisDb>(
  (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= REDIS_MAX_DB_INDEX,
  redisDbMessage,
)

/** A key or value as the UI shows it. `text` is the UTF-8 decoding, or lowercase hex when `binary`. */
export type RedisText = { text: string; binary: boolean }

/** Keys can be binary, so `b64` carries the exact bytes and `label` is what the UI displays. */
export type RedisKey = { b64: string; label: string; binary: boolean }

export type RedisDatabase = { index: RedisDb; keys: number }

export type RedisDatabases = {
  /** The connection's default db index. */
  defaultIndex: RedisDb
  /** How many dbs the server has, 16 when `CONFIG GET databases` is denied. */
  count: number
  /** Only dbs that hold keys, plus the default one. */
  databases: RedisDatabase[]
}

export const REDIS_KEY_TYPES = ['string', 'hash', 'list', 'set', 'zset', 'stream', 'json'] as const
export type RedisKeyType = (typeof REDIS_KEY_TYPES)[number]

/** `other` is a type the browser cannot read, such as a module's; `typeName` is what Redis called it. */
export type RedisKeyEntry = {
  key: RedisKey
  type: RedisKeyType | 'other'
  typeName: string
  ttlMs: number | null
}

/** Redis's own type name as the browser knows it. Redis Stack's JSON type is `ReJSON-RL`. */
export function redisKeyType(raw: string): RedisKeyType | 'other' {
  const name = raw === 'ReJSON-RL' ? 'json' : raw
  return REDIS_KEY_TYPES.find((t) => t === name) ?? 'other'
}

export type RedisKeyPage = {
  keys: RedisKeyEntry[]
  /** `null` once the keyspace has been scanned to the end. */
  cursor: string | null
}

/** Every page carries the key's type and TTL. `next` is an opaque cursor, `null` on the last page. */
export type RedisValue =
  | { type: 'none' }
  | { type: 'unknown'; typeName: string; ttlMs: number | null }
  | { type: 'string'; ttlMs: number | null; bytes: number; value: RedisText; truncated: boolean }
  | {
      type: 'hash'
      ttlMs: number | null
      total: number
      items: { field: RedisText; value: RedisText }[]
      next: string | null
    }
  | {
      type: 'list'
      ttlMs: number | null
      total: number
      /** Index of the first item in this page. */
      start: number
      items: RedisText[]
      next: string | null
    }
  | {
      type: 'set'
      ttlMs: number | null
      total: number
      items: RedisText[]
      next: string | null
    }
  | {
      type: 'zset'
      ttlMs: number | null
      total: number
      items: { member: RedisText; score: string }[]
      next: string | null
    }
  | {
      type: 'stream'
      ttlMs: number | null
      total: number
      items: { id: string; fields: { field: RedisText; value: RedisText }[] }[]
      next: string | null
    }
  | { type: 'json'; ttlMs: number | null; bytes: number; text: string; truncated: boolean }

export type RedisPaged = Extract<RedisValue, { next: string | null }>

/** A command reply with the wire's strings, integers, nils, arrays and errors kept apart. */
export type RedisReply =
  | { t: 'nil' }
  | { t: 'int'; v: string }
  | { t: 'text'; v: string; binary: boolean }
  | { t: 'array'; v: RedisReply[] }
  | { t: 'error'; v: string }

export type RedisCommandResult =
  | { ok: true; reply: RedisReply; elapsedMs: number }
  | { ok: false; error: string }

export const REDIS_PAGE_SIZE = 200

/** Strings and JSON documents longer than this come back cut, so one key cannot freeze the page. */
export const REDIS_VALUE_CAP = 256 * 1024

export function redisDbLabel(index: RedisDb): string {
  return `db${index}`
}

/** `1d 4h`, `3m 20s` or `450ms`. */
export function formatTtl(ttlMs: number | null): string {
  if (ttlMs === null) return 'no expiry'
  if (ttlMs < 1000) return `${ttlMs}ms`
  const parts: [number, string][] = [
    [Math.floor(ttlMs / 86_400_000), 'd'],
    [Math.floor((ttlMs % 86_400_000) / 3_600_000), 'h'],
    [Math.floor((ttlMs % 3_600_000) / 60_000), 'm'],
    [Math.floor((ttlMs % 60_000) / 1000), 's'],
  ]
  return parts
    .filter(([n]) => n > 0)
    .slice(0, 2)
    .map(([n, u]) => `${n}${u}`)
    .join(' ')
}

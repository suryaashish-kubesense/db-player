import { Redis } from 'ioredis'
import {
  REDIS_PAGE_SIZE,
  REDIS_VALUE_CAP,
  parseRedisDb,
  redisDbOf,
  redisKeyType,
  type RedisDatabases,
  type RedisDb,
  type RedisKey,
  type RedisKeyPage,
  type RedisReply,
  type RedisText,
  type RedisValue,
} from '~/lib/redis'
import type { Connection } from '~/lib/types'
import { planRedisReadOnly, RedisReadOnlyViolation, type Probe } from '../redisReadonly'
import { fingerprint } from './shared'

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const decode = (buf: Buffer): string | null => {
  try {
    return strict.decode(buf)
  } catch {
    return null
  }
}

/** Valid UTF-8 comes back as text, anything else as hex. */
export function redisText(buf: Buffer): RedisText {
  const text = decode(buf)
  return text === null ? { text: buf.toString('hex'), binary: true } : { text, binary: false }
}

const hex = (byte: number) => `\\x${byte.toString(16).padStart(2, '0')}`

/** Valid text stays readable, control characters and invalid bytes turn into `\xHH`. */
function keyLabel(buf: Buffer): { label: string; binary: boolean } {
  let label = ''
  let binary = false
  for (let i = 0; i < buf.length;) {
    const lead = buf[i]!
    const width = lead < 0x80 ? 1 : lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0
    const char = width === 0 ? null : decode(buf.subarray(i, i + width))
    if (char === null || (char.length === 1 && (char < ' ' || char === '\x7f'))) {
      label += hex(lead)
      binary = true
      i += 1
    } else {
      label += char
      i += width
    }
  }
  return { label, binary }
}

export function redisKey(buf: Buffer): RedisKey {
  return { b64: buf.toString('base64'), ...keyLabel(buf) }
}

const keyBytes = (b64: string) => Buffer.from(b64, 'base64')

const NODE_BUDGET = 20_000

/** Turns an ioredis reply (Buffers, numbers, arrays, errors) into the JSON-safe tree the UI renders. */
function normalizeReply(value: unknown, budget = { left: NODE_BUDGET }): RedisReply {
  budget.left--
  if (value === null || value === undefined) return { t: 'nil' }
  if (typeof value === 'number' || typeof value === 'bigint') return { t: 'int', v: String(value) }
  if (typeof value === 'string') return { t: 'text', v: value, binary: false }
  if (Buffer.isBuffer(value)) {
    const { text, binary } = redisText(value)
    return { t: 'text', v: text, binary }
  }
  if (value instanceof Error) return { t: 'error', v: value.message }
  if (Array.isArray(value)) {
    const items: RedisReply[] = []
    for (const item of value) {
      if (budget.left <= 0) {
        items.push({ t: 'text', v: `... ${value.length - items.length} more`, binary: false })
        break
      }
      items.push(normalizeReply(item, budget))
    }
    return { t: 'array', v: items }
  }
  return { t: 'text', v: JSON.stringify(value), binary: false }
}

type Pooled = { key: string; clients: Map<RedisDb, Promise<Redis>> }
const pools = new Map<string, Pooled>()

/** A failed connect rejects with a bare "Connection is closed.", so the error event's reason is kept to replace it. */
const lastErrors = new WeakMap<Redis, Error>()

function createClient(conn: Connection): Redis {
  const client = new Redis({
    host: conn.host,
    port: conn.port,
    username: conn.user || undefined,
    password: conn.password || undefined,
    protocol: 2,
    tls: conn.secure ? {} : undefined,
    lazyConnect: true,
    connectTimeout: 8000,
    commandTimeout: 30_000,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => (times > 3 ? null : times * 200),
  })
  client.on('error', (error) => lastErrors.set(client, error))
  return client
}

/** One client per connection and db. Each client selects its db once (ioredis re-selects it after a reconnect), and `SELECT` is refused everywhere, so no call can change another's db. Concurrent callers share one pending connect, so none can run before the select. */
async function clientFor(conn: Connection, db: RedisDb): Promise<Redis> {
  const key = fingerprint([conn.host, conn.port, conn.user, conn.password, conn.secure])
  let pooled = pools.get(conn.id)
  if (pooled && pooled.key !== key) {
    closeAll(pooled)
    pooled = undefined
  }
  if (!pooled) {
    pooled = { key, clients: new Map() }
    pools.set(conn.id, pooled)
  }
  const existing = pooled.clients.get(db)
  if (existing) {
    const client = await existing
    if (client.status !== 'end') return client
    if (pooled.clients.get(db) === existing) pooled.clients.delete(db)
  }
  return connectClient(pooled, conn, db)
}

function connectClient(pooled: Pooled, conn: Connection, db: RedisDb): Promise<Redis> {
  const client = createClient(conn)
  const ready = (async () => {
    try {
      await client.connect()
      await client.select(db)
      return client
    } catch (error) {
      client.disconnect()
      throw lastErrors.get(client) ?? error
    }
  })()
  pooled.clients.set(db, ready)
  ready.catch(() => {
    if (pooled.clients.get(db) === ready) pooled.clients.delete(db)
  })
  return ready
}

function closeAll(pooled: Pooled): void {
  for (const pending of pooled.clients.values())
    pending.then(
      (c) => c.disconnect(),
      () => {},
    )
}

type Exec = Redis['pipeline'] extends () => infer P ? P : never

async function pipelined(client: Redis, fill: (p: Exec) => void): Promise<unknown[]> {
  const pipeline = client.pipeline()
  fill(pipeline)
  const results = (await pipeline.exec()) ?? []
  return results.map(([error, value]) => {
    if (error) throw error
    return value
  })
}

const call = (client: Redis, ...args: [string, ...(string | Buffer | number)[]]) =>
  client.callBuffer(...args)

type Settled = [Error | null, unknown]

async function settle(client: Redis, argvs: Buffer[][]): Promise<Settled[]> {
  const pipeline = client.pipeline()
  for (const [name, ...args] of argvs) pipeline.callBuffer(name!.toString('latin1'), ...args)
  return ((await pipeline.exec()) ?? []) as Settled[]
}

const COUNT_OF: Record<string, string> = { list: 'LLEN', set: 'SCARD', zset: 'ZCARD' }

/** A numeric reply, an array summed, nil as 0. */
const sizeOf = (reply: unknown): number =>
  Array.isArray(reply)
    ? reply.reduce<number>((sum, item) => sum + sizeOf(item), 0)
    : num(reply) || 0

/**
 * Reads the sizes an allowlist rule asked for, in two pipelined rounds: the probes themselves
 * (a cardinality starts with TYPE), then each cardinality's count and each failed probe's fallback.
 */
async function probeSizes(client: Redis, probes: Probe[]): Promise<number[]> {
  const first = await settle(
    client,
    probes.map((p) => ('cardinality' in p ? [Buffer.from('TYPE'), p.cardinality] : p.argv)),
  )
  const second: Buffer[][] = []
  const steps = probes.map((p, i): { size: number } | { at: number } => {
    const [error, reply] = first[i]!
    if ('cardinality' in p) {
      if (error) throw error
      const count = COUNT_OF[str(reply)]
      if (count === undefined) return { size: 0 }
      return { at: second.push([Buffer.from(count), p.cardinality]) - 1 }
    }
    if (!error) return { size: sizeOf(reply) }
    if (p.fallback === undefined) throw error
    return { at: second.push(p.fallback) - 1 }
  })
  const rest = second.length === 0 ? [] : await settle(client, second)
  return steps.map((step) => {
    if ('size' in step) return step.size
    const [error, reply] = rest[step.at]!
    if (error) throw error
    return sizeOf(reply)
  })
}

const str = (v: unknown): string =>
  Buffer.isBuffer(v)
    ? v.toString()
    : typeof v === 'string' || typeof v === 'number'
      ? String(v)
      : ''
const num = (v: unknown) => Number(str(v))
const ttlOf = (pttl: unknown): number | null => (num(pttl) >= 0 ? num(pttl) : null)

function parseInfo(info: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of info.split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at > 0 && !line.startsWith('#')) out.set(line.slice(0, at), line.slice(at + 1))
  }
  return out
}

const DEFAULT_DB_COUNT = 16

/** Drops a UTF-8 sequence that the cut at the cap split in two. */
function trimPartialTail(buf: Buffer): Buffer {
  for (let drop = 0; drop <= 3 && drop < buf.length; drop++) {
    const head = buf.subarray(0, buf.length - drop)
    if (decode(head) !== null) return head
  }
  return buf
}

/** A hint for how many slots one SCAN round visits. A pattern thins each round out, so it gets a bigger one. */
const scanHint = (pattern: string, count: number) => (pattern === '*' ? count : count * 5)
const SCAN_MAX_ROUNDS = 100
const SCAN_BUDGET_MS = 400

type KeyOptions = { cursor: string | null }

export const redisDriver = {
  async test(conn: Connection): Promise<{ version: string }> {
    const client = await clientFor(conn, redisDbOf(conn.database))
    const info = parseInfo(str(await call(client, 'INFO', 'server')))
    const valkey = info.get('valkey_version')
    const redis = info.get('redis_version') ?? 'unknown'
    return { version: valkey ? `${valkey} (Valkey, Redis ${redis} compatible)` : redis }
  },

  async listDatabases(conn: Connection): Promise<RedisDatabases> {
    const defaultIndex = redisDbOf(conn.database)
    const client = await clientFor(conn, defaultIndex)
    const [config, keyspace] = await Promise.all([
      call(client, 'CONFIG', 'GET', 'databases').catch(() => null),
      call(client, 'INFO', 'keyspace'),
    ])
    const configured = Array.isArray(config) ? num(config[1]) : 0
    const count = configured > 0 ? configured : DEFAULT_DB_COUNT
    const withKeys = new Map<RedisDb, number>()
    for (const [name, value] of parseInfo(str(keyspace))) {
      const index = parseRedisDb(/^db(\d+)$/.exec(name)?.[1] ?? '')
      const keys = /keys=(\d+)/.exec(value)?.[1]
      if (index !== null && keys !== undefined) withKeys.set(index, Number(keys))
    }
    if (!withKeys.has(defaultIndex)) withKeys.set(defaultIndex, 0)
    const databases = [...withKeys]
      .map(([index, keys]) => ({ index, keys }))
      .toSorted((a, b) => a.index - b.index)
    return { defaultIndex, count: Math.max(count, ...databases.map((d) => d.index + 1)), databases }
  },

  async scanKeys(
    conn: Connection,
    db: RedisDb,
    opts: { pattern: string; cursor: string | null; count: number },
  ): Promise<RedisKeyPage> {
    const client = await clientFor(conn, db)
    const started = performance.now()
    const found = new Map<string, Buffer>()
    let cursor = opts.cursor ?? '0'
    const pattern = opts.pattern === '' ? '*' : opts.pattern
    for (let round = 0; round < SCAN_MAX_ROUNDS; round++) {
      const [next, batch] = (await call(
        client,
        'SCAN',
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        scanHint(pattern, opts.count),
      )) as [Buffer, Buffer[]]
      cursor = str(next)
      for (const k of batch) found.set(k.toString('base64'), k)
      if (cursor === '0' || found.size >= opts.count) break
      if (performance.now() - started > SCAN_BUDGET_MS) break
    }
    const keys = [...found.values()]
    const details = await pipelined(client, (p) => {
      for (const k of keys) p.callBuffer('TYPE', k).callBuffer('PTTL', k)
    })
    const entries = keys.flatMap((k, i) => {
      const type = str(details[i * 2])
      return type === 'none'
        ? []
        : [
            {
              key: redisKey(k),
              type: redisKeyType(type),
              typeName: type,
              ttlMs: ttlOf(details[i * 2 + 1]),
            },
          ]
    })
    return { keys: entries, cursor: cursor === '0' ? null : cursor }
  },

  async readKey(
    conn: Connection,
    db: RedisDb,
    keyB64: string,
    { cursor }: KeyOptions,
  ): Promise<RedisValue> {
    const client = await clientFor(conn, db)
    const key = keyBytes(keyB64)
    const [rawType, pttl] = await pipelined(client, (p) => {
      p.callBuffer('TYPE', key).callBuffer('PTTL', key)
    })
    const type = str(rawType)
    const ttlMs = ttlOf(pttl)
    const page = REDIS_PAGE_SIZE
    const offset = cursor === null ? 0 : Number(cursor)
    switch (type) {
      case 'none':
        return { type: 'none' }
      case 'string': {
        const [length, body] = await pipelined(client, (p) => {
          p.callBuffer('STRLEN', key).callBuffer('GETRANGE', key, 0, REDIS_VALUE_CAP - 1)
        })
        const bytes = num(length)
        const truncated = bytes > REDIS_VALUE_CAP
        const raw = Buffer.isBuffer(body) ? body : Buffer.alloc(0)
        return {
          type: 'string',
          ttlMs,
          bytes,
          truncated,
          value: redisText(truncated ? trimPartialTail(raw) : raw),
        }
      }
      case 'hash': {
        const [scan, total] = await pipelined(client, (p) => {
          p.callBuffer('HSCAN', key, cursor ?? '0', 'COUNT', page).callBuffer('HLEN', key)
        })
        const [next, flat] = scan as [Buffer, Buffer[]]
        return {
          type: 'hash',
          ttlMs,
          total: num(total),
          items: pairs(flat),
          next: nextCursor(next),
        }
      }
      case 'list': {
        const [range, total] = await pipelined(client, (p) => {
          p.callBuffer('LRANGE', key, offset, offset + page - 1).callBuffer('LLEN', key)
        })
        const items = (range as Buffer[]).map(redisText)
        const end = offset + items.length
        return {
          type: 'list',
          ttlMs,
          total: num(total),
          start: offset,
          items,
          next: end < num(total) ? String(end) : null,
        }
      }
      case 'set': {
        const [scan, total] = await pipelined(client, (p) => {
          p.callBuffer('SSCAN', key, cursor ?? '0', 'COUNT', page).callBuffer('SCARD', key)
        })
        const [next, members] = scan as [Buffer, Buffer[]]
        return {
          type: 'set',
          ttlMs,
          total: num(total),
          items: members.map(redisText),
          next: nextCursor(next),
        }
      }
      case 'zset': {
        const [range, total] = await pipelined(client, (p) => {
          p.callBuffer('ZRANGE', key, offset, offset + page - 1, 'WITHSCORES').callBuffer(
            'ZCARD',
            key,
          )
        })
        const flat = range as Buffer[]
        const items: { member: RedisText; score: string }[] = []
        for (let i = 0; i + 1 < flat.length; i += 2)
          items.push({ member: redisText(flat[i]!), score: flat[i + 1]!.toString() })
        const end = offset + items.length
        return {
          type: 'zset',
          ttlMs,
          total: num(total),
          items,
          next: end < num(total) ? String(end) : null,
        }
      }
      case 'stream': {
        const from = cursor === null ? '-' : `(${cursor}`
        const [range, total] = await pipelined(client, (p) => {
          p.callBuffer('XRANGE', key, from, '+', 'COUNT', page).callBuffer('XLEN', key)
        })
        const items = (range as [Buffer, Buffer[]][]).map(([id, flat]) => ({
          id: id.toString(),
          fields: pairs(flat),
        }))
        return {
          type: 'stream',
          ttlMs,
          total: num(total),
          items,
          next: items.length === page ? items.at(-1)!.id : null,
        }
      }
      case 'ReJSON-RL': {
        const raw = (await call(client, 'JSON.GET', key)) as Buffer | null
        const buf = raw ?? Buffer.alloc(0)
        const truncated = buf.length > REDIS_VALUE_CAP
        const text = (
          truncated ? trimPartialTail(buf.subarray(0, REDIS_VALUE_CAP)) : buf
        ).toString()
        return {
          type: 'json',
          ttlMs,
          bytes: buf.length,
          truncated,
          text: truncated ? text : pretty(text),
        }
      }
      default:
        return { type: 'unknown', typeName: type, ttlMs }
    }
  },

  /**
   * Runs one command the allowlist accepts, after reading the sizes its rule asks for. The vetting
   * lives here, so no caller can skip it, and the allowlist has no command that changes or parks the
   * shared client. A size can change between the probe and the command, so a limit is not exact.
   */
  async command(conn: Connection, db: RedisDb, argv: Buffer[]): Promise<RedisReply> {
    const plan = planRedisReadOnly(argv)
    const name = argv[0]?.toString('latin1') ?? ''
    if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error('Invalid command name.')
    const client = await clientFor(conn, db)
    try {
      if (plan.kind === 'measure') {
        const reason = plan.verdict(await probeSizes(client, plan.probes))
        if (reason) throw new RedisReadOnlyViolation(reason)
      }
      return normalizeReply(await call(client, name, ...argv.slice(1)))
    } catch (error) {
      if (error instanceof Error && error.name === 'ReplyError') {
        return { t: 'error', v: error.message }
      }
      throw error
    }
  },

  /** Command names for autocomplete, `[]` when the server refuses `COMMAND LIST`. */
  async commandNames(conn: Connection): Promise<string[]> {
    const client = await clientFor(conn, redisDbOf(conn.database))
    try {
      const names = (await call(client, 'COMMAND', 'LIST')) as Buffer[]
      return names.map((n) => n.toString()).filter((n) => !n.includes('|'))
    } catch {
      return []
    }
  },

  async dispose(connectionId: string): Promise<void> {
    const pooled = pools.get(connectionId)
    pools.delete(connectionId)
    if (pooled) closeAll(pooled)
  },
}

export type RedisDriver = typeof redisDriver

function nextCursor(next: Buffer): string | null {
  const cursor = next.toString()
  return cursor === '0' ? null : cursor
}

function pairs(flat: Buffer[]): { field: RedisText; value: RedisText }[] {
  const out: { field: RedisText; value: RedisText }[] = []
  for (let i = 0; i + 1 < flat.length; i += 2)
    out.push({ field: redisText(flat[i]!), value: redisText(flat[i + 1]!) })
  return out
}

function pretty(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2)
  } catch {
    return json
  }
}

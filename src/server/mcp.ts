import { createHash, timingSafeEqual } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { parseRedisDb, redisDbMessage, redisDbOf, type RedisReply } from '~/lib/redis'
import { isRedisKind, type Cell, type Connection, type QueryResult } from '~/lib/types'
import { redisDriver } from './drivers'
import { printRedisText } from '~/lib/redisQuote'
import { parseRedisCommand, quoteRedisArg, RedisCommandError } from './redisCommand'
import { REDIS_LIMITS, RedisReadOnlyViolation } from './redisReadonly'
import { ReadOnlyViolation, runReadOnlyQuery } from './readonly'
import * as store from './store'

const ROW_CAP = 200
const CELL_CAP = 500

const digest = (s: string) => createHash('sha256').update(s).digest()

function authorized(request: Request): boolean {
  const header = request.headers.get('authorization') ?? ''
  const match = /^Bearer (.+)$/i.exec(header)
  return match !== null && timingSafeEqual(digest(match[1]!), digest(store.getMcpToken()))
}

const text = (body: string, isError = false) => ({
  content: [{ type: 'text' as const, text: body }],
  ...(isError ? { isError: true } : {}),
})

function resolveConnection(ref: string): Connection {
  const all = store.listConnections()
  const byId = all.find((c) => c.id === ref)
  if (byId) return byId
  const byName = all.filter((c) => c.name === ref)
  if (byName.length === 1) return byName[0]!
  if (byName.length > 1) {
    throw new Error(
      `Several connections are named "${ref}". Use one of these ids: ${byName.map((c) => c.id).join(', ')}.`,
    )
  }
  throw new Error(`No connection with id or name "${ref}". Call list_connections to see them.`)
}

function cellText(cell: Cell): string {
  const raw =
    cell === null ? 'NULL' : typeof cell === 'object' ? JSON.stringify(cell) : String(cell)
  const flat = raw.replace(/\t/g, '\\t').replace(/\r?\n/g, '\\n')
  return flat.length > CELL_CAP
    ? `${flat.slice(0, CELL_CAP)}...[truncated, ${flat.length} chars]`
    : flat
}

function formatResult(result: QueryResult): string {
  const lines = [
    `columns: ${result.columns.map((c) => `${c.name} (${c.type})`).join(', ') || '(none)'}`,
    `rows: ${result.rows.length}${result.truncated ? ` (truncated: more rows exist beyond the first ${ROW_CAP}; add LIMIT, WHERE or aggregate)` : ''}`,
    '',
    result.columns.map((c) => cellText(c.name)).join('\t'),
    ...result.rows.map((row) => row.map(cellText).join('\t')),
  ]
  return lines.join('\n')
}

/**
 * A string prints as it is when `parseRedisCommand` reads the bare text back as that one argument.
 * Otherwise (not UTF-8, empty, whitespace, a quote, a control character) it prints in redis-cli's
 * quoted form, so a cell that starts with a quote is always a quoted string, and
 * `parseRedisCommand` reads it back as the same bytes.
 */
function replyText(reply: Extract<RedisReply, { t: 'text' }>): string {
  if (reply.binary) return quoteRedisArg(Buffer.from(reply.v, 'hex'))
  return printRedisText(reply.v)
}

function replyCell(reply: RedisReply): Cell {
  switch (reply.t) {
    case 'nil':
      return null
    case 'int':
      return Number.isSafeInteger(Number(reply.v)) ? Number(reply.v) : reply.v
    case 'text':
      return replyText(reply)
    case 'array':
      return reply.v.map(replyCell)
    case 'error':
      return `(error) ${reply.v}`
  }
}

const redisCellText = (cell: Cell) => (cell === null ? '(nil)' : cellText(cell))

/** Scalars print as they are. An array becomes rows, one per element, an element that is itself an array spreading over columns. */
function formatReplyTsv(reply: RedisReply): string {
  const cell = replyCell(reply)
  if (!Array.isArray(cell)) return redisCellText(cell)
  const shown = cell.slice(0, ROW_CAP)
  const rows = shown.map((item) => (Array.isArray(item) ? item : [item]))
  const columns = Math.max(0, ...rows.map((r) => r.length))
  return [
    `items: ${cell.length}${cell.length > ROW_CAP ? ` (truncated: only the first ${ROW_CAP} are shown; use SCAN, a range or COUNT to page)` : ''}`,
    '',
    ['index', ...Array.from({ length: columns }, (_, i) => `v${i}`)].join('\t'),
    ...rows.map((r, i) => [String(i), ...r.map(redisCellText)].join('\t')),
  ].join('\n')
}

async function runRedis(conn: Connection, database: string | undefined, command: string) {
  const index = database === undefined ? redisDbOf(conn.database) : parseRedisDb(database)
  if (index === null)
    throw new Error(`For a Redis connection, database is a db index. ${redisDbMessage}`)
  const reply = await redisDriver.command(conn, index, parseRedisCommand(command))
  return reply.t === 'error' ? text(reply.v, true) : text(formatReplyTsv(reply))
}

const SCHEMA_HINT =
  'Discover schema with SHOW DATABASES / SHOW TABLES / DESCRIBE <table> or by querying information_schema (MySQL) or system.databases, system.tables, system.columns (ClickHouse).'

function createServer(): McpServer {
  const server = new McpServer({ name: 'db-player', version: '1.0.0' })

  server.registerTool(
    'list_connections',
    {
      description:
        'List the saved database connections you can query. Returns id, name, kind (mysql, clickhouse or redis), folder name and default database (the default db index for redis). Pass an id or name to run_query.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => {
      const folders = new Map(store.listFolders().map((f) => [f.id, f.name]))
      const rows = store.listConnections().map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        folder: (c.folderId && folders.get(c.folderId)) || null,
        database: c.database || null,
      }))
      return text(JSON.stringify(rows, null, 2))
    },
  )

  server.registerTool(
    'run_query',
    {
      description: `Run one read-only SQL statement (SELECT, WITH, SHOW, DESCRIBE, DESC or EXPLAIN) on a MySQL or ClickHouse connection, or one read-only Redis command (GET, HGETALL, LRANGE, SCAN, TYPE, TTL, XRANGE, JSON.GET and the like) on a Redis connection. Writes, DDL, multiple statements, and for Redis every command off the read-only list (KEYS, EVAL, SELECT, MULTI, blocking and pub/sub commands) are rejected. At most ${ROW_CAP} rows come back, so aggregate, add LIMIT, or for Redis page with SCAN and ranges. ${SCHEMA_HINT} For Redis, discover keys with SCAN 0 MATCH pattern COUNT 100, then TYPE key and read it with the command for its type. A Redis reply is limited to ${REDIS_LIMITS.maxItems} items, and a whole string or JSON value (GET, HGET, GETRANGE, MGET/HMGET, JSON reads) to ${REDIS_LIMITS.maxBytes} bytes. Elements inside lists, sets, hashes, sorted sets and streams are counted, not measured, so one element can be large. A command that could return more is refused with what to use instead (SCAN-style paging, COUNT, LIMIT, a narrower range, GETRANGE). A Redis value prints as it is, except that one that is empty, has bytes that are not UTF-8, whitespace, a quote or a control character prints in redis-cli quoted form, such as "\\xde\\xad\\xbe\\xef" (escapes: \\xHH, \\\\, \\", \\n, \\r, \\t). A key from SCAN output can be pasted back into TYPE or GET exactly as printed. nil prints as (nil).`,
      inputSchema: {
        connection: z
          .string()
          .min(1)
          .describe('Connection id or exact name from list_connections.'),
        database: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Database to run in. Defaults to the connection's default database. For Redis, the db index: a whole number from 0 to 9999, such as 0.",
          ),
        sql: z
          .string()
          .min(1)
          .describe(
            'A single read-only SQL statement, or for a Redis connection a single read-only Redis command such as GET key or HGETALL key.',
          ),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ connection, database, sql }) => {
      try {
        const conn = resolveConnection(connection)
        if (isRedisKind(conn.kind)) return await runRedis(conn, database, sql)
        const result = await runReadOnlyQuery(conn, sql, {
          database: database ?? null,
          limit: ROW_CAP,
        })
        return text(formatResult(result))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const rejected =
          error instanceof ReadOnlyViolation ||
          error instanceof RedisReadOnlyViolation ||
          error instanceof RedisCommandError
        return text(rejected ? `Rejected: ${message}` : message, true)
      }
    },
  )

  return server
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  if (!authorized(request)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer' },
    })
  }
  const server = createServer()
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  return transport.handleRequest(request)
}

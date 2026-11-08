import { createHash, timingSafeEqual } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import type { Cell, Connection, QueryResult } from '~/lib/types'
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

const SCHEMA_HINT =
  'Discover schema with SHOW DATABASES / SHOW TABLES / DESCRIBE <table> or by querying information_schema (MySQL) or system.databases, system.tables, system.columns (ClickHouse).'

function createServer(): McpServer {
  const server = new McpServer({ name: 'db-player', version: '1.0.0' })

  server.registerTool(
    'list_connections',
    {
      description:
        'List the saved database connections you can query. Returns id, name, kind (mysql or clickhouse), folder name and default database. Pass an id or name to run_query.',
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
      description: `Run one read-only SQL statement (SELECT, WITH, SHOW, DESCRIBE, DESC or EXPLAIN) on a saved connection. Writes, DDL and multiple statements are rejected. At most ${ROW_CAP} rows come back, so aggregate or add LIMIT. ${SCHEMA_HINT}`,
      inputSchema: {
        connection: z
          .string()
          .min(1)
          .describe('Connection id or exact name from list_connections.'),
        database: z
          .string()
          .min(1)
          .optional()
          .describe("Database to run in. Defaults to the connection's default database."),
        sql: z.string().min(1).describe('A single read-only statement.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ connection, database, sql }) => {
      try {
        const conn = resolveConnection(connection)
        const result = await runReadOnlyQuery(conn, sql, {
          database: database ?? null,
          limit: ROW_CAP,
        })
        return text(formatResult(result))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return text(error instanceof ReadOnlyViolation ? `Rejected: ${message}` : message, true)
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

import { createClient, type ClickHouseClient } from '@clickhouse/client'
import type {
  Cell,
  CellRecord,
  Column,
  Connection,
  DuplicateOutcome,
  QueryResult,
  RowValues,
  TableInfo,
  TableSchema,
} from '~/lib/types'
import { SQL_SCHEMA_ROW_CAP, fingerprint, groupColumns } from './shared'
import type { SqlDriver, TableRef } from './types'

/** One client per database, because the HTTP interface picks the database per client. */
const clients = new Map<string, { key: string; byDatabase: Map<string, ClickHouseClient> }>()

function getClient(conn: Connection, database: string | null = conn.database): ClickHouseClient {
  const key = fingerprint([
    conn.host,
    conn.port,
    conn.user,
    conn.password,
    conn.database,
    conn.secure,
  ])
  let entry = clients.get(conn.id)
  if (entry?.key !== key) {
    void closeAll(entry)
    entry = { key, byDatabase: new Map() }
    clients.set(conn.id, entry)
  }
  const slot = database || ''
  const cached = entry.byDatabase.get(slot)
  if (cached) return cached
  const client = createClient({
    url: `${conn.secure ? 'https' : 'http'}://${conn.host}:${conn.port}`,
    username: conn.user,
    password: conn.password,
    database: database || undefined,
    request_timeout: 30_000,
  })
  entry.byDatabase.set(slot, client)
  return client
}

async function closeAll(entry: { byDatabase: Map<string, ClickHouseClient> } | undefined) {
  await Promise.all(
    [...(entry?.byDatabase.values() ?? [])].map((client) => client.close().catch(() => {})),
  )
}

const quote = (name: string) => `\`${name.replaceAll('\\', '\\\\').replaceAll('`', '\\`')}\``
const qualified = (ref: TableRef) => `${quote(ref.database)}.${quote(ref.table)}`

type Param = string | number | boolean
type Meta = { name: string; type: string }
type JsonCompact = { meta: Meta[]; data: Cell[][] }

const RETURNS_ROWS = /^[\s(]*(select|with|show|describe|desc|explain|exists|values)\b/i

async function fetchRows(
  client: ClickHouseClient,
  query: string,
  query_params?: Record<string, Param>,
  settings?: Record<string, string | number>,
): Promise<JsonCompact> {
  const res = await client.query({
    query,
    query_params,
    format: 'JSONCompact',
    clickhouse_settings: settings as never,
  })
  const body = (await res.json()) as JsonCompact
  return body
}

type Scalar = string | number | null

async function objects(client: ClickHouseClient, query: string, params?: Record<string, Param>) {
  const { meta, data } = await fetchRows(client, query, params)
  return data.map(
    (row) =>
      Object.fromEntries(row.map((v, i) => [meta[i]?.name ?? String(i), v])) as Record<
        string,
        Scalar
      >,
  )
}

/** Parameter types cannot carry LowCardinality. */
const paramType = (type: string) => type.replace(/LowCardinality\((.*)\)/, '$1')

class Params {
  private n = 0
  readonly values: Record<string, Param> = {}
  bind(value: unknown, type: string): string {
    const name = `p${this.n++}`
    this.values[name] = typeof value === 'object' ? JSON.stringify(value) : (value as Param)
    return `{${name}:${paramType(type)}}`
  }
}

async function columnTypes(client: ClickHouseClient, ref: TableRef): Promise<Map<string, string>> {
  const rows = await objects(
    client,
    'SELECT name, type FROM system.columns WHERE database = {db:String} AND table = {t:String}',
    { db: ref.database, t: ref.table },
  )
  return new Map(rows.map((r) => [String(r.name), String(r.type)]))
}

function condition(key: RowValues, types: Map<string, string>, params: Params): string {
  return Object.entries(key)
    .map(([col, value]) =>
      value === null
        ? `isNull(${quote(col)})`
        : `${quote(col)} = ${params.bind(value, types.get(col) ?? 'String')}`,
    )
    .join(' AND ')
}

const MUTATION_SETTINGS = { mutations_sync: '2' } as never
/** Level 2 refuses writes and DDL but still lets the client pass its own settings. */
const READ_ONLY_SETTINGS = { readonly: '2' } as never

export const clickhouseDriver: SqlDriver = {
  async test(conn) {
    const rows = await objects(getClient(conn), 'SELECT version() AS v')
    return { version: String(rows[0]?.v) }
  },

  async listDatabases(conn) {
    const rows = await objects(getClient(conn), 'SELECT name FROM system.databases ORDER BY name')
    return rows.map((r) => String(r.name))
  },

  async listTables(conn, database): Promise<TableInfo[]> {
    const rows = await objects(
      getClient(conn),
      'SELECT name, engine FROM system.tables WHERE database = {db:String} ORDER BY name',
      { db: database },
    )
    return rows.map((r) => ({ name: String(r.name), isView: String(r.engine).endsWith('View') }))
  },

  async describeTable(conn, ref): Promise<TableSchema> {
    const client = getClient(conn)
    const [cols, tables] = await Promise.all([
      objects(
        client,
        `SELECT name, type, default_expression, is_in_primary_key, is_in_sorting_key
           FROM system.columns WHERE database = {db:String} AND table = {t:String} ORDER BY position`,
        { db: ref.database, t: ref.table },
      ),
      objects(
        client,
        'SELECT engine FROM system.tables WHERE database = {db:String} AND name = {t:String}',
        {
          db: ref.database,
          t: ref.table,
        },
      ),
    ])
    const columns: Column[] = cols.map((r) => ({
      name: String(r.name),
      type: String(r.type),
      nullable: /Nullable\(/.test(String(r.type)),
      isPrimaryKey: Number(r.is_in_primary_key) === 1 || Number(r.is_in_sorting_key) === 1,
      default: r.default_expression ? String(r.default_expression) : null,
      generated: false,
      autoIncrement: false,
    }))
    const keyColumns = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)
    const engine = String(tables[0]?.engine ?? '')
    return {
      columns,
      keyColumns,
      foreignKeys: [],
      editBlockedReason: !engine.endsWith('MergeTree')
        ? `Engine ${engine || 'unknown'} does not support row mutations. Editing is disabled.`
        : keyColumns.length === 0
          ? 'This table has no sorting key (ORDER BY tuple()), so rows cannot be addressed safely. Editing is disabled.'
          : null,
    }
  },

  async sqlSchema(conn) {
    const defaultDatabase = conn.database || 'default'
    const rows = await objects(
      getClient(conn),
      `SELECT database AS db, table AS tbl, name AS col, type
         FROM system.columns
        WHERE database NOT IN ('system', 'INFORMATION_SCHEMA', 'information_schema')
           OR database = {def:String}
        ORDER BY database = {def:String} DESC, database, table, position
        LIMIT ${SQL_SCHEMA_ROW_CAP}`,
      { def: defaultDatabase },
    )
    return { defaultDatabase, schema: groupColumns(rows) }
  },

  async query(conn, sql, { database, limit, readOnly }): Promise<QueryResult> {
    const client = getClient(conn, database ?? conn.database)
    const text = sql.trim().replace(/;+\s*$/, '')
    const started = performance.now()
    if (!RETURNS_ROWS.test(text)) {
      await client.command({
        query: text,
        clickhouse_settings: readOnly ? READ_ONLY_SETTINGS : MUTATION_SETTINGS,
      })
      return {
        columns: [],
        rows: [],
        rowCount: 0,
        elapsedMs: Math.round(performance.now() - started),
        truncated: false,
      }
    }
    const { meta, data } = await fetchRows(client, text, undefined, {
      ...(readOnly ? READ_ONLY_SETTINGS : {}),
      max_result_rows: String(limit + 1),
      result_overflow_mode: 'break',
    })
    return {
      columns: meta,
      rows: data.slice(0, limit),
      rowCount: Math.min(data.length, limit),
      elapsedMs: Math.round(performance.now() - started),
      truncated: data.length > limit,
    }
  },

  async selectRows(conn, ref, opts) {
    const client = getClient(conn)
    const started = performance.now()
    const where = opts.where?.trim() ? ` WHERE ${opts.where}` : ''
    const order = opts.orderBy
      ? ` ORDER BY ${quote(opts.orderBy.column)} ${opts.orderBy.direction === 'desc' ? 'DESC' : 'ASC'}`
      : ''
    const { meta, data } = await fetchRows(
      client,
      `SELECT * FROM ${qualified(ref)}${where}${order} LIMIT {limit:UInt32} OFFSET {offset:UInt64}`,
      { limit: opts.limit, offset: opts.offset },
    )
    const counted = await objects(client, `SELECT count() AS n FROM ${qualified(ref)}${where}`)
    return {
      result: {
        columns: meta,
        rows: data,
        rowCount: data.length,
        elapsedMs: Math.round(performance.now() - started),
        truncated: false,
      },
      total: Number(counted[0]?.n ?? 0),
    }
  },

  async updateRow(conn, ref, key, changes) {
    const cols = Object.keys(changes)
    if (cols.length === 0) return
    const client = getClient(conn)
    const types = await columnTypes(client, ref)
    const params = new Params()
    const set = cols
      .map((c) => {
        const v = changes[c]
        return `${quote(c)} = ${v === null ? 'NULL' : params.bind(v, types.get(c) ?? 'String')}`
      })
      .join(', ')
    const where = condition(key, types, params)
    await client.command({
      query: `ALTER TABLE ${qualified(ref)} UPDATE ${set} WHERE ${where}`,
      query_params: params.values,
      clickhouse_settings: MUTATION_SETTINGS,
    })
  },

  async insertRow(conn, ref, values) {
    const client = getClient(conn)
    await client.insert({ table: qualified(ref), values: [values], format: 'JSONEachRow' })
  },

  async duplicateRows(conn, ref, rows): Promise<DuplicateOutcome[]> {
    const client = getClient(conn)
    const outcomes: DuplicateOutcome[] = []
    for (const row of rows) {
      try {
        await client.insert({ table: qualified(ref), values: [row], format: 'JSONEachRow' })
        outcomes.push({ ok: true, row: row as CellRecord })
      } catch (error) {
        outcomes.push({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          conflicts: [],
        })
      }
    }
    return outcomes
  },

  async deleteRows(conn, ref, keys) {
    if (keys.length === 0) return
    const client = getClient(conn)
    const types = await columnTypes(client, ref)
    const params = new Params()
    const where = keys.map((k) => `(${condition(k, types, params)})`).join(' OR ')
    await client.command({
      query: `ALTER TABLE ${qualified(ref)} DELETE WHERE ${where}`,
      query_params: params.values,
      clickhouse_settings: MUTATION_SETTINGS,
    })
  },

  async dispose(id) {
    const cached = clients.get(id)
    clients.delete(id)
    await closeAll(cached)
  },
}

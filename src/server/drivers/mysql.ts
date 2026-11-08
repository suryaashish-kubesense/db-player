import mysql, {
  type Pool,
  type PoolConnection,
  type FieldPacket,
  type ResultSetHeader,
} from 'mysql2/promise'
import mysqlCore, { type Connection as CoreConnection } from 'mysql2'
import type {
  Cell,
  Column,
  Connection,
  QueryResult,
  RowValues,
  TableInfo,
  TableSchema,
} from '~/lib/types'
import { SQL_SCHEMA_ROW_CAP, fingerprint, groupColumns, normalizeCell } from './shared'
import type { Driver, TableRef } from './types'

const pools = new Map<string, { key: string; pool: Pool }>()

function getPool(conn: Connection): Pool {
  const key = fingerprint([
    conn.host,
    conn.port,
    conn.user,
    conn.password,
    conn.database,
    conn.secure,
  ])
  const cached = pools.get(conn.id)
  if (cached?.key === key) return cached.pool
  void cached?.pool.end().catch(() => {})
  const pool = mysql.createPool({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database: conn.database || undefined,
    ssl: conn.secure ? {} : undefined,
    connectionLimit: 4,
    connectTimeout: 8000,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  })
  pools.set(conn.id, { key, pool })
  return pool
}

const NO_MATCH = 'No row matched the key. The row may have changed or been deleted.'

const quote = (name: string) => `\`${name.replaceAll('`', '``')}\``
const qualified = (ref: TableRef) => `${quote(ref.database)}.${quote(ref.table)}`

const typeNames = new Map<number, string>(
  Object.entries(mysqlCore.Types as unknown as Record<string, number>).map(([name, id]) => [
    id,
    name,
  ]),
)

function fieldType(field: FieldPacket): string {
  const id = (field as unknown as { columnType?: number }).columnType
  return (id !== undefined && typeNames.get(id)) || 'UNKNOWN'
}

function whereKey(key: RowValues): { sql: string; params: unknown[] } {
  const params: unknown[] = []
  const parts = Object.entries(key).map(([col, value]) => {
    if (value === null) return `${quote(col)} IS NULL`
    params.push(value)
    return `${quote(col)} = ?`
  })
  return { sql: parts.join(' AND '), params }
}

async function inTransaction<T>(pool: Pool, fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection()
  try {
    await c.beginTransaction()
    const out = await fn(c)
    await c.commit()
    return out
  } catch (error) {
    await c.rollback().catch(() => {})
    throw error
  } finally {
    c.release()
  }
}

/** User SQL can change the session (`USE`, `SET`), so its connection is destroyed instead of returning to the pool. */
type Session = { use: string | undefined; discard: boolean; readOnly?: boolean }

/**
 * The session flag, unlike the transaction, also makes MySQL refuse DDL, which would otherwise
 * commit and run. A connection that cannot be put back to read-write must not return to the pool.
 */
async function resetReadOnly(conn: PoolConnection, session: Session | undefined): Promise<boolean> {
  if (!session?.readOnly) return true
  try {
    await conn.query('ROLLBACK')
    await conn.query('SET SESSION TRANSACTION READ WRITE')
    return true
  } catch {
    return false
  }
}

async function run(
  pool: Pool,
  sql: string,
  params: unknown[] | undefined,
  limit: number,
  session?: Session,
): Promise<QueryResult> {
  const started = performance.now()
  const conn = await pool.getConnection()
  let overflowed = false
  try {
    if (session?.use) await conn.query('USE ??', [session.use])
    if (session?.readOnly) {
      await conn.query('SET SESSION TRANSACTION READ ONLY')
      await conn.query('START TRANSACTION READ ONLY')
    }
    const out = await new Promise<Omit<QueryResult, 'elapsedMs'>>((resolve, reject) => {
      const rows: Cell[][] = []
      let fields: FieldPacket[] | undefined
      let affectedRows: number | undefined
      const finish = (truncated: boolean) =>
        resolve({
          columns: fields?.map((f) => ({ name: f.name, type: fieldType(f) })) ?? [],
          rows,
          rowCount: rows.length,
          truncated,
          ...(affectedRows === undefined ? {} : { affectedRows }),
        })
      const query = (conn.connection as unknown as CoreConnection).query({
        sql,
        values: params,
        rowsAsArray: true,
      })
      query.on('fields', (f: FieldPacket[] | undefined) => {
        fields = f
      })
      query.on('result', (row: unknown) => {
        if (!Array.isArray(row)) {
          affectedRows = (row as ResultSetHeader).affectedRows
          return
        }
        if (rows.length >= limit) {
          overflowed = true
          conn.destroy()
          finish(true)
          return
        }
        rows.push((row as unknown[]).map(normalizeCell))
      })
      query.on('error', reject)
      query.on('end', () => finish(false))
    })
    return { ...out, elapsedMs: Math.round(performance.now() - started) }
  } finally {
    if (!overflowed) {
      if (session?.discard || !(await resetReadOnly(conn, session))) conn.destroy()
      else conn.release()
    }
  }
}

async function rowsOf(
  pool: Pool,
  sql: string,
  params: unknown[],
): Promise<Record<string, string | number | null>[]> {
  const [rows] = await pool.query({ sql, values: params })
  return rows as Record<string, string | number | null>[]
}

export const mysqlDriver: Driver = {
  async test(conn) {
    const rows = await rowsOf(getPool(conn), 'SELECT VERSION() AS v', [])
    return { version: String(rows[0]?.v) }
  },

  async listDatabases(conn) {
    const rows = await rowsOf(
      getPool(conn),
      'SELECT schema_name AS name FROM information_schema.schemata ORDER BY schema_name',
      [],
    )
    return rows.map((r) => String(r.name))
  },

  async listTables(conn, database): Promise<TableInfo[]> {
    const rows = await rowsOf(
      getPool(conn),
      'SELECT table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name',
      [database],
    )
    return rows.map((r) => ({ name: String(r.name), isView: r.type === 'VIEW' }))
  },

  async describeTable(conn, ref): Promise<TableSchema> {
    const pool = getPool(conn)
    const rows = await rowsOf(
      pool,
      `SELECT column_name AS name, column_type AS type, is_nullable AS nullable,
              column_key AS col_key, column_default AS dflt
         FROM information_schema.columns
        WHERE table_schema = ? AND table_name = ?
        ORDER BY ordinal_position`,
      [ref.database, ref.table],
    )
    const columns: Column[] = rows.map((r) => ({
      name: String(r.name),
      type: String(r.type),
      nullable: r.nullable === 'YES',
      isPrimaryKey: r.col_key === 'PRI',
      default: r.dflt === null || r.dflt === undefined ? null : String(r.dflt),
    }))
    const tables = await rowsOf(
      pool,
      'SELECT table_type AS type FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
      [ref.database, ref.table],
    )
    const keyColumns = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)
    const isView = tables[0]?.type === 'VIEW'
    return {
      columns,
      keyColumns,
      editBlockedReason: isView
        ? 'Views are read-only.'
        : keyColumns.length === 0
          ? 'This table has no primary key, so rows cannot be addressed safely. Editing is disabled.'
          : null,
    }
  },

  async sqlSchema(conn) {
    const rows = await rowsOf(
      getPool(conn),
      `SELECT table_schema AS db, table_name AS tbl, column_name AS col, column_type AS type
         FROM information_schema.columns
        WHERE table_schema NOT IN ('mysql', 'sys', 'performance_schema', 'information_schema')
           OR table_schema = ?
        ORDER BY table_schema = ? DESC, table_schema, table_name, ordinal_position
        LIMIT ${SQL_SCHEMA_ROW_CAP}`,
      [conn.database ?? '', conn.database ?? ''],
    )
    return { defaultDatabase: conn.database || null, schema: groupColumns(rows) }
  },

  query(conn, sql, { database, limit, readOnly }) {
    const use = database ?? (conn.database || undefined)
    return run(getPool(conn), sql, undefined, limit, { use, discard: true, readOnly })
  },

  async selectRows(conn, ref, opts) {
    const pool = getPool(conn)
    const where = opts.where?.trim() ? ` WHERE ${opts.where}` : ''
    const order = opts.orderBy
      ? ` ORDER BY ${quote(opts.orderBy.column)} ${opts.orderBy.direction === 'desc' ? 'DESC' : 'ASC'}`
      : ''
    const result = await run(
      pool,
      `SELECT * FROM ${qualified(ref)}${where}${order} LIMIT ? OFFSET ?`,
      [opts.limit, opts.offset],
      opts.limit,
    )
    const counted = await rowsOf(pool, `SELECT COUNT(*) AS n FROM ${qualified(ref)}${where}`, [])
    return { result, total: Number(counted[0]?.n ?? 0) }
  },

  async updateRow(conn, ref, key, changes) {
    const cols = Object.keys(changes)
    if (cols.length === 0) return
    const w = whereKey(key)
    const sql = `UPDATE ${qualified(ref)} SET ${cols.map((c) => `${quote(c)} = ?`).join(', ')} WHERE ${w.sql} LIMIT 1`
    const [header] = await getPool(conn).query<ResultSetHeader>(sql, [
      ...cols.map((c) => changes[c]),
      ...w.params,
    ])
    if (header.affectedRows === 0) throw new Error(NO_MATCH)
  },

  async insertRow(conn, ref, values) {
    const cols = Object.keys(values)
    const sql =
      cols.length === 0
        ? `INSERT INTO ${qualified(ref)} () VALUES ()`
        : `INSERT INTO ${qualified(ref)} (${cols.map(quote).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
    await getPool(conn).query(
      sql,
      cols.map((c) => values[c]),
    )
  },

  async deleteRows(conn, ref, keys) {
    await inTransaction(getPool(conn), async (c) => {
      for (const key of keys) {
        const w = whereKey(key)
        const [header] = await c.query<ResultSetHeader>(
          `DELETE FROM ${qualified(ref)} WHERE ${w.sql} LIMIT 1`,
          w.params,
        )
        if (header.affectedRows === 0) throw new Error(NO_MATCH)
      }
    })
  },

  async dispose(id) {
    const cached = pools.get(id)
    pools.delete(id)
    await cached?.pool.end().catch(() => {})
  },
}

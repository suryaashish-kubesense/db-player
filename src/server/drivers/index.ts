import { isRedisKind, isSqlKind, type Connection, type SqlKind } from '~/lib/types'
import { clickhouseDriver } from './clickhouse'
import { mysqlDriver } from './mysql'
import { redisDriver } from './redis'
import type { SqlDriver } from './types'

export const drivers: Record<SqlKind, SqlDriver> = {
  mysql: mysqlDriver,
  clickhouse: clickhouseDriver,
}

export { redisDriver }

/** The SQL driver for a connection, or an error when it points at Redis. */
export function sqlDriverFor(conn: Connection): { conn: Connection; driver: SqlDriver } {
  if (!isSqlKind(conn.kind)) throw new Error(`${conn.name} is a Redis connection, not a SQL one.`)
  return { conn, driver: drivers[conn.kind] }
}

/** The Redis driver for a connection, or an error when it points at a SQL database. */
export function redisDriverFor(conn: Connection): { conn: Connection; driver: typeof redisDriver } {
  if (!isRedisKind(conn.kind)) throw new Error(`${conn.name} is not a Redis connection.`)
  return { conn, driver: redisDriver }
}

export async function disposeConnection(connectionId: string): Promise<void> {
  await Promise.all([
    ...Object.values(drivers).map((d) => d.dispose(connectionId)),
    redisDriver.dispose(connectionId),
  ])
}

/** `test` works for every kind. */
export function testConnection(conn: Connection): Promise<{ version: string }> {
  return isRedisKind(conn.kind) ? redisDriver.test(conn) : drivers[conn.kind].test(conn)
}

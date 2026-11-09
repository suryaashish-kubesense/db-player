import {
  infiniteQueryOptions,
  queryOptions,
  replaceEqualDeep,
  type QueryClient,
} from '@tanstack/react-query'
import {
  getConnections,
  getDatabases,
  getFolders,
  getMcpToken,
  getRedisCommandNames,
  getRedisDatabases,
  getRedisKeys,
  getRedisValue,
  getRows,
  getSqlSchema,
  getTableSchema,
  getTables,
  getUpdateStatus,
  getWorkspace,
} from '~/server/fns'
import type { RedisDb } from './redis'
import { isRedisKind, type OrderBy, type Workspace } from './types'

export const foldersQuery = () =>
  queryOptions({ queryKey: ['folders'], queryFn: () => getFolders(), staleTime: Infinity })

export const connectionsQuery = () =>
  queryOptions({ queryKey: ['connections'], queryFn: () => getConnections(), staleTime: Infinity })

/** Tabs stay alive while hidden, so their data is only refetched when it is invalidated. */
const TAB_DATA = { staleTime: Infinity, gcTime: 60 * 60_000 } as const

/**
 * Fetches and `setQueryData` both pass through here. A response that left the server before a newer
 * write committed arrives with a lower revision and is dropped. An equal revision is accepted: an
 * optimistic edit keeps the revision it started from, so the server's snapshot at that revision is
 * what rolls a failed write back.
 */
function newerWorkspace(prev: unknown, next: unknown): Workspace {
  const older = prev as Workspace | undefined
  const incoming = next as Workspace
  return older && incoming.revision < older.revision ? older : replaceEqualDeep(older, incoming)
}

export const workspaceQuery = () =>
  queryOptions({
    queryKey: ['workspace'],
    queryFn: () => getWorkspace(),
    staleTime: Infinity,
    structuralSharing: newerWorkspace,
  })

export const databasesQuery = (connectionId: string) =>
  queryOptions({
    queryKey: ['databases', connectionId],
    queryFn: () => getDatabases({ data: { connectionId } }),
    retry: false,
    ...TAB_DATA,
  })

export const tablesQuery = (connectionId: string, database: string) =>
  queryOptions({
    queryKey: ['tables', connectionId, database],
    queryFn: () => getTables({ data: { connectionId, database } }),
    retry: false,
    ...TAB_DATA,
  })

export const schemaQuery = (connectionId: string, database: string, table: string) =>
  queryOptions({
    queryKey: ['schema', connectionId, database, table],
    queryFn: () => getTableSchema({ data: { connectionId, database, table } }),
    retry: false,
    ...TAB_DATA,
  })

export type RowsParams = {
  connectionId: string
  database: string
  table: string
  limit: number
  offset: number
  orderBy?: OrderBy
  where?: string
}

export const rowsQuery = (params: RowsParams) =>
  queryOptions({
    queryKey: ['rows', params.connectionId, params.database, params.table, params],
    queryFn: () => getRows({ data: params }),
    retry: false,
    ...TAB_DATA,
  })

export const sqlSchemaQuery = (connectionId: string) =>
  queryOptions({
    queryKey: ['sqlSchema', connectionId],
    queryFn: () => getSqlSchema({ data: { connectionId } }),
    staleTime: 10 * 60_000,
    retry: false,
  })

export const mcpTokenQuery = () =>
  queryOptions({
    queryKey: ['mcp-token'],
    queryFn: () => getMcpToken(),
    staleTime: Infinity,
    retry: false,
  })

/**
 * Every Redis query of a connection starts with `all(connectionId)`, so one prefix invalidates or
 * removes them. `keys` and `value` also take a db, and a pattern or key, to narrow the prefix.
 */
export const redisQueryKey = {
  all: (connectionId: string) => ['redis', connectionId] as const,
  databases: (connectionId: string) => ['redis', connectionId, 'databases'] as const,
  commandNames: (connectionId: string) => ['redis', connectionId, 'commandNames'] as const,
  keys: (connectionId: string, ...narrow: [] | [RedisDb] | [RedisDb, string]) =>
    ['redis', connectionId, 'keys', ...narrow] as const,
  value: (connectionId: string, ...narrow: [] | [RedisDb] | [RedisDb, string]) =>
    ['redis', connectionId, 'value', ...narrow] as const,
}

export const redisDatabasesQuery = (connectionId: string) =>
  queryOptions({
    queryKey: redisQueryKey.databases(connectionId),
    queryFn: () => getRedisDatabases({ data: { connectionId } }),
    retry: false,
    ...TAB_DATA,
  })

/** Warms the db list a connection's Explorer shows, whichever kind of connection it is. */
export async function prefetchCatalog(qc: QueryClient, connectionId: string): Promise<void> {
  const connection = (await qc.ensureQueryData(connectionsQuery())).find(
    (c) => c.id === connectionId,
  )
  if (!connection) return
  await (isRedisKind(connection.kind)
    ? qc.prefetchQuery(redisDatabasesQuery(connectionId))
    : qc.prefetchQuery(databasesQuery(connectionId)))
}

export const redisKeysQuery = (connectionId: string, database: RedisDb, pattern: string) =>
  infiniteQueryOptions({
    queryKey: redisQueryKey.keys(connectionId, database, pattern),
    queryFn: ({ pageParam }) =>
      getRedisKeys({ data: { connectionId, database, pattern, cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.cursor,
    retry: false,
    ...TAB_DATA,
  })

export const redisValueQuery = (connectionId: string, database: RedisDb, key: string) =>
  infiniteQueryOptions({
    queryKey: redisQueryKey.value(connectionId, database, key),
    queryFn: ({ pageParam }) =>
      getRedisValue({ data: { connectionId, database, key, cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => ('next' in last ? last.next : null),
    retry: false,
    ...TAB_DATA,
  })

export const redisCommandNamesQuery = (connectionId: string) =>
  queryOptions({
    queryKey: redisQueryKey.commandNames(connectionId),
    queryFn: () => getRedisCommandNames({ data: { connectionId } }),
    staleTime: Infinity,
    retry: false,
  })

/** The server caches the registry lookup for hours, so a long staleTime costs nothing. */
export const updateStatusQuery = () =>
  queryOptions({
    queryKey: ['update-status'],
    queryFn: () => getUpdateStatus(),
    staleTime: 30 * 60_000,
    retry: false,
  })

import { queryOptions, replaceEqualDeep } from '@tanstack/react-query'
import {
  getConnections,
  getDatabases,
  getFolders,
  getMcpToken,
  getRows,
  getSqlSchema,
  getTableSchema,
  getTables,
  getWorkspace,
} from '~/server/fns'
import type { OrderBy, Workspace } from './types'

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

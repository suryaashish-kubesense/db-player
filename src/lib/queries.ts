import { queryOptions } from '@tanstack/react-query'
import {
  getConnections,
  getDatabases,
  getFolders,
  getRows,
  getSqlSchema,
  getTableSchema,
  getTables,
} from '~/server/fns'
import type { OrderBy } from './types'

export const foldersQuery = () =>
  queryOptions({ queryKey: ['folders'], queryFn: () => getFolders() })

export const connectionsQuery = () =>
  queryOptions({ queryKey: ['connections'], queryFn: () => getConnections() })

export const databasesQuery = (connectionId: string) =>
  queryOptions({
    queryKey: ['databases', connectionId],
    queryFn: () => getDatabases({ data: { connectionId } }),
    retry: false,
  })

export const tablesQuery = (connectionId: string, database: string) =>
  queryOptions({
    queryKey: ['tables', connectionId, database],
    queryFn: () => getTables({ data: { connectionId, database } }),
    retry: false,
  })

export const schemaQuery = (connectionId: string, database: string, table: string) =>
  queryOptions({
    queryKey: ['schema', connectionId, database, table],
    queryFn: () => getTableSchema({ data: { connectionId, database, table } }),
    retry: false,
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
  })

export const sqlSchemaQuery = (connectionId: string) =>
  queryOptions({
    queryKey: ['sqlSchema', connectionId],
    queryFn: () => getSqlSchema({ data: { connectionId } }),
    staleTime: 10 * 60_000,
    retry: false,
  })

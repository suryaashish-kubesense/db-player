import type {
  Connection,
  QueryResult,
  RowPage,
  RowValues,
  SelectOptions,
  TableInfo,
  TableSchema,
} from '~/lib/types'

export type TableRef = { database: string; table: string }

export interface Driver {
  test(conn: Connection): Promise<{ version: string }>
  listDatabases(conn: Connection): Promise<string[]>
  listTables(conn: Connection, database: string): Promise<TableInfo[]>
  describeTable(conn: Connection, ref: TableRef): Promise<TableSchema>
  query(conn: Connection, sql: string, opts: { limit: number }): Promise<QueryResult>
  selectRows(conn: Connection, ref: TableRef, opts: SelectOptions): Promise<RowPage>
  /** `key` holds the key-column values identifying the row; `changes` the new values. */
  updateRow(conn: Connection, ref: TableRef, key: RowValues, changes: RowValues): Promise<void>
  insertRow(conn: Connection, ref: TableRef, values: RowValues): Promise<void>
  deleteRows(conn: Connection, ref: TableRef, keys: RowValues[]): Promise<void>
  dispose(connectionId: string): Promise<void>
}

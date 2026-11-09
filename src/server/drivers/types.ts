import type {
  CellRecord,
  Connection,
  QueryResult,
  RowPage,
  RowValues,
  SelectOptions,
  SqlSchemaResult,
  TableInfo,
  TableSchema,
} from '~/lib/types'

export type TableRef = { database: string; table: string }

export interface SqlDriver {
  test(conn: Connection): Promise<{ version: string }>
  listDatabases(conn: Connection): Promise<string[]>
  listTables(conn: Connection, database: string): Promise<TableInfo[]>
  describeTable(conn: Connection, ref: TableRef): Promise<TableSchema>
  /** Every table's columns in one round trip, minus system databases unless one is the default. */
  sqlSchema(conn: Connection): Promise<SqlSchemaResult>
  /**
   * `database: null` runs in the connection's default database. `readOnly` makes the database
   * itself refuse writes, whatever the SQL says. It does not vet the SQL, see `runReadOnlyQuery`.
   */
  query(
    conn: Connection,
    sql: string,
    opts: { database: string | null; limit: number; readOnly?: boolean },
  ): Promise<QueryResult>
  selectRows(conn: Connection, ref: TableRef, opts: SelectOptions): Promise<RowPage>
  /** `key` holds the key-column values identifying the row; `changes` the new values. */
  updateRow(conn: Connection, ref: TableRef, key: RowValues, changes: RowValues): Promise<void>
  insertRow(conn: Connection, ref: TableRef, values: RowValues): Promise<void>
  /**
   * Inserts a copy of each source row (all columns, by name), letting the database assign
   * generated values. Returns the inserted rows as the database holds them, in source order.
   * Throws `RowInsertError` when the database refuses a copy.
   */
  duplicateRows(conn: Connection, ref: TableRef, rows: RowValues[]): Promise<CellRecord[]>
  deleteRows(conn: Connection, ref: TableRef, keys: RowValues[]): Promise<void>
  dispose(connectionId: string): Promise<void>
}

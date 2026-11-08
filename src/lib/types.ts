import { z } from 'zod'

export const DB_KINDS = ['mysql', 'clickhouse'] as const
export type DbKind = (typeof DB_KINDS)[number]

export const DB_KIND_INFO: Record<DbKind, { label: string; defaultPort: number }> = {
  mysql: { label: 'MySQL', defaultPort: 3306 },
  clickhouse: { label: 'ClickHouse', defaultPort: 8123 },
}

export const FOLDER_COLORS = {
  gray: '#8a8a8a',
  red: '#ef4444',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#22c55e',
  teal: '#14b8a6',
  blue: '#3b82f6',
  purple: '#a855f7',
} as const
export type FolderColor = keyof typeof FOLDER_COLORS
export const FOLDER_COLOR_NAMES = Object.keys(FOLDER_COLORS) as FolderColor[]

export type Folder = { id: string; name: string; color: FolderColor; position: number }

export type Connection = {
  id: string
  folderId: string | null
  name: string
  kind: DbKind
  host: string
  port: number
  user: string
  password: string
  database: string | null
  secure: boolean
}
export type ConnectionSummary = Omit<Connection, 'password'> & { hasPassword: boolean }

export const folderInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  color: z.enum(FOLDER_COLOR_NAMES as [FolderColor, ...FolderColor[]]),
})
export type FolderInput = z.infer<typeof folderInputSchema>

export const connectionInputSchema = z.object({
  folderId: z.string().nullable(),
  name: z.string().trim().min(1, 'Name is required').max(80),
  kind: z.enum(DB_KINDS),
  host: z.string().trim().min(1, 'Host is required'),
  port: z.number().int().min(1).max(65535),
  user: z.string().trim().min(1, 'User is required'),
  password: z.string(),
  database: z.string().trim().nullable(),
  secure: z.boolean(),
})
export type ConnectionInput = z.infer<typeof connectionInputSchema>

export type Column = {
  name: string
  type: string
  nullable: boolean
  isPrimaryKey: boolean
  default: string | null
}

export type SchemaColumn = { name: string; type: string }

/** `{ [database]: { [table]: columns } }` for every table the SQL editor can complete. */
export type SqlSchema = Record<string, Record<string, SchemaColumn[]>>

export type SqlSchemaResult = { defaultDatabase: string | null; schema: SqlSchema }

export type TableInfo = { name: string; isView: boolean }

export type TableSchema = {
  columns: Column[]
  keyColumns: string[]
  editBlockedReason: string | null
}

export type Cell = string | number | boolean | null | Cell[] | { [key: string]: Cell }

export type QueryResult = {
  columns: { name: string; type: string }[]
  rows: Cell[][]
  rowCount: number
  elapsedMs: number
  truncated: boolean
  affectedRows?: number
}

export type OrderBy = { column: string; direction: 'asc' | 'desc' }

export type SelectOptions = {
  limit: number
  offset: number
  orderBy?: OrderBy
  where?: string
}

export type RowPage = { result: QueryResult; total: number }

export type RowValues = Record<string, unknown>

export type TabId = string & { readonly __brand: 'TabId' }

export type SqlTarget = {
  kind: 'sql'
  connectionId: string
  /** `null` runs against the connection's default database. */
  database: string | null
  /** Per-connection number behind the "SQL n" title; stays put when other tabs close. */
  serial: number
}
export type TableTarget = { kind: 'table'; connectionId: string; database: string; table: string }
export type TabTarget = SqlTarget | TableTarget
/** What a caller asks to open; the server assigns the SQL serial. */
export type NewTabTarget = Omit<SqlTarget, 'serial'> | TableTarget

export type Tab = {
  id: TabId
  target: TabTarget
  /** Saved editor draft, `''` for table tabs. */
  sql: string
  position: number
}
export type TabOf<K extends TabTarget['kind']> = Tab & { target: Extract<TabTarget, { kind: K }> }

/** `revision` only ever grows on the server, so the newer of two snapshots is the one with the higher number. */
export type Workspace = { tabs: Tab[]; activeTabId: TabId | null; revision: number }

export const tabIdSchema = z.custom<TabId>((v) => typeof v === 'string' && v.length > 0)

export const newTabTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sql'),
    connectionId: z.string().min(1),
    database: z.string().min(1).nullable(),
  }),
  z.object({
    kind: z.literal('table'),
    connectionId: z.string().min(1),
    database: z.string().min(1),
    table: z.string().min(1),
  }),
])

import { z } from 'zod'
import {
  parseRedisDb,
  redisDbLabel,
  redisDbMessage,
  redisDbOf,
  redisDbSchema,
  type RedisDb,
} from './redis'

export const DB_KINDS = ['mysql', 'clickhouse', 'redis'] as const
export type DbKind = (typeof DB_KINDS)[number]

export type KindFamily = 'sql' | 'redis'

export const DB_KIND_INFO = {
  mysql: { label: 'MySQL', defaultPort: 3306, family: 'sql' },
  clickhouse: { label: 'ClickHouse', defaultPort: 8123, family: 'sql' },
  redis: { label: 'Redis', defaultPort: 6379, family: 'redis' },
} as const satisfies Record<DbKind, { label: string; defaultPort: number; family: KindFamily }>

type FamilyInfo = {
  /** The title prefix of a tab that runs statements or commands: "SQL 1", "Console 1". */
  queryTab: string
  userLabel: string
  databaseLabel: string
  databasePlaceholder: string
  /** How a tab names the database it runs in, given its `database` text. */
  databaseName: (database: string | null) => string
  /** What the page of a connection with no tab says. */
  home: { title: string; hint: string }
}

/** Everything the UI words differently for a family, so a component does not branch on the kind. */
export const FAMILY_INFO = {
  sql: {
    queryTab: 'SQL',
    userLabel: 'User',
    databaseLabel: 'Default database (optional)',
    databasePlaceholder: '',
    databaseName: (database) => database ?? 'default database',
    home: {
      title: 'Select a table',
      hint: 'Pick a table in the explorer to open it in a tab, or start a SQL tab.',
    },
  },
  redis: {
    queryTab: 'Console',
    userLabel: 'Username (optional)',
    databaseLabel: 'Database index',
    databasePlaceholder: '0',
    databaseName: (database) => redisDbLabel(redisDbOf(database)),
    home: {
      title: 'Select a database',
      hint: 'Pick a database in the explorer to browse its keys, or open a console.',
    },
  },
} as const satisfies Record<KindFamily, FamilyInfo>

export type SqlKind = {
  [K in DbKind]: (typeof DB_KIND_INFO)[K]['family'] extends 'sql' ? K : never
}[DbKind]
export type RedisKind = Exclude<DbKind, SqlKind>

export const isRedisKind = (kind: DbKind): kind is RedisKind =>
  DB_KIND_INFO[kind].family === 'redis'
export const isSqlKind = (kind: DbKind): kind is SqlKind => DB_KIND_INFO[kind].family === 'sql'
export const familyInfo = (kind: DbKind) => FAMILY_INFO[DB_KIND_INFO[kind].family]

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

/** Redis reuses `user` as the optional ACL user and `database` as the default db index ("0"). */
export const connectionInputSchema = z
  .object({
    folderId: z.string().nullable(),
    name: z.string().trim().min(1, 'Name is required').max(80),
    kind: z.enum(DB_KINDS),
    host: z.string().trim().min(1, 'Host is required'),
    port: z.number().int().min(1).max(65535),
    user: z.string().trim(),
    password: z.string(),
    database: z.string().trim().nullable(),
    secure: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!isRedisKind(v.kind)) {
      if (!v.user) ctx.addIssue({ code: 'custom', path: ['user'], message: 'User is required' })
      return
    }
    if (v.database && parseRedisDb(v.database) === null)
      ctx.addIssue({ code: 'custom', path: ['database'], message: redisDbMessage })
  })
export type ConnectionInput = z.infer<typeof connectionInputSchema>

export type Column = {
  name: string
  type: string
  nullable: boolean
  isPrimaryKey: boolean
  default: string | null
  /** The database assigns the value (auto-increment or a generated column), so a copy must omit it. */
  generated: boolean
  /** The generated column is AUTO_INCREMENT, so `LAST_INSERT_ID` names the new row's value. */
  autoIncrement: boolean
}

export type SchemaColumn = { name: string; type: string }

/** `{ [database]: { [table]: columns } }` for every table the SQL editor can complete. */
export type SqlSchema = Record<string, Record<string, SchemaColumn[]>>

export type SqlSchemaResult = { defaultDatabase: string | null; schema: SqlSchema }

export type TableInfo = { name: string; isView: boolean }

/** One column of a foreign key and the column it points at, so no column is left unpaired. */
export type ForeignKeyLink = { column: string; referencedColumn: string }

/**
 * A foreign key the database declares. A composite key is one link across all its columns, in
 * the order the constraint lists them.
 */
export type ForeignKey = {
  name: string
  /** The database of the referenced table, which can differ from the one the key lives in. */
  references: { database: string; table: string }
  links: [ForeignKeyLink, ...ForeignKeyLink[]]
}

export type TableSchema = {
  columns: Column[]
  keyColumns: string[]
  /** Declared keys only. Engines without foreign keys report none. */
  foreignKeys: ForeignKey[]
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

/** A row as the database holds it, by column name. */
export type CellRecord = Record<string, Cell>

/**
 * What happened to one row of a duplicate request. A refused copy carries the database's message
 * and the columns of the unique key it hit (empty when the database did not say).
 */
export type DuplicateOutcome =
  | { ok: true; row: CellRecord }
  | { ok: false; error: string; conflicts: string[] }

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
/** One tab per Redis database: its key browser. The console is an `SqlTarget` on a Redis connection. */
export type RedisKeysTarget = { kind: 'redis-keys'; connectionId: string; database: RedisDb }
export type TabTarget = SqlTarget | TableTarget | RedisKeysTarget
/** What a caller asks to open; the server assigns the SQL serial. */
export type NewTabTarget = Omit<SqlTarget, 'serial'> | TableTarget | RedisKeysTarget

export type Tab = {
  id: TabId
  target: TabTarget
  /** The saved editor draft of a SQL tab, or the row filter (WHERE text) of a table tab. */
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
  z.object({
    kind: z.literal('redis-keys'),
    connectionId: z.string().min(1),
    database: redisDbSchema,
  }),
])

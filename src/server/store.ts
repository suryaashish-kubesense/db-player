import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { formatRedisDb, redisDbOf } from '~/lib/redis'
import type {
  Connection,
  ConnectionInput,
  ConnectionSummary,
  DbKind,
  Folder,
  FolderColor,
  FolderInput,
  NewTabTarget,
  Tab,
  TabId,
  TabTarget,
  Workspace,
} from '~/lib/types'

let db: DatabaseSync | undefined

function open(): DatabaseSync {
  if (db) return db
  const file = resolve(process.env.DB_PLAYER_DATA ?? 'data/db-player.sqlite')
  const dir = dirname(file)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  closeSync(openSync(file, 'a', 0o600))
  chmodSync(file, 0o600)
  db = new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      position INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS connections (
      id TEXT PRIMARY KEY,
      folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      user TEXT NOT NULL,
      password TEXT NOT NULL,
      database TEXT,
      secure INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tabs (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      database TEXT,
      table_name TEXT,
      serial INTEGER,
      sql TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      active_tab_id TEXT
    );
    INSERT OR IGNORE INTO workspace (id, active_tab_id) VALUES (1, NULL);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  migrateWorkspaceRevision(db)
  return db
}

/**
 * `workspace.revision` counts every change to the tabs or the active tab, so a client can tell which
 * of two snapshots is newer. Triggers bump it, so no writer can forget and a new one is covered.
 */
function migrateWorkspaceRevision(d: DatabaseSync): void {
  const columns = d.prepare('PRAGMA table_info(workspace)').all() as { name: string }[]
  if (!columns.some((c) => c.name === 'revision'))
    d.exec('ALTER TABLE workspace ADD COLUMN revision INTEGER NOT NULL DEFAULT 0')
  const bump = 'UPDATE workspace SET revision = revision + 1 WHERE id = 1;'
  d.exec(`
    CREATE TRIGGER IF NOT EXISTS tabs_revision_insert AFTER INSERT ON tabs BEGIN ${bump} END;
    CREATE TRIGGER IF NOT EXISTS tabs_revision_update AFTER UPDATE ON tabs BEGIN ${bump} END;
    CREATE TRIGGER IF NOT EXISTS tabs_revision_delete AFTER DELETE ON tabs BEGIN ${bump} END;
    CREATE TRIGGER IF NOT EXISTS workspace_revision_active
      AFTER UPDATE OF active_tab_id ON workspace
      BEGIN ${bump} END;
  `)
}

type FolderRow = { id: string; name: string; color: string; position: number }
type ConnectionRow = {
  id: string
  folder_id: string | null
  name: string
  kind: string
  host: string
  port: number
  user: string
  password: string
  database: string | null
  secure: number
}

const toFolder = (r: FolderRow): Folder => ({
  id: r.id,
  name: r.name,
  color: r.color as FolderColor,
  position: r.position,
})

const toConnection = (r: ConnectionRow): Connection => ({
  id: r.id,
  folderId: r.folder_id,
  name: r.name,
  kind: r.kind as DbKind,
  host: r.host,
  port: r.port,
  user: r.user,
  password: r.password,
  database: r.database,
  secure: r.secure === 1,
})

export function toSummary({ password, ...rest }: Connection): ConnectionSummary {
  return { ...rest, hasPassword: password.length > 0 }
}

export function listFolders(): Folder[] {
  return (open().prepare('SELECT * FROM folders ORDER BY position, name').all() as FolderRow[]).map(
    toFolder,
  )
}

export function createFolder(input: FolderInput): Folder {
  const d = open()
  const next = d.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM folders').get() as {
    p: number
  }
  const id = crypto.randomUUID()
  d.prepare('INSERT INTO folders (id, name, color, position) VALUES (?, ?, ?, ?)').run(
    id,
    input.name,
    input.color,
    next.p,
  )
  return { id, name: input.name, color: input.color, position: next.p }
}

export function updateFolder(id: string, input: FolderInput): void {
  open()
    .prepare('UPDATE folders SET name = ?, color = ? WHERE id = ?')
    .run(input.name, input.color, id)
}

export function deleteFolder(id: string): void {
  open().prepare('DELETE FROM folders WHERE id = ?').run(id)
}

export function listConnections(): Connection[] {
  return (open().prepare('SELECT * FROM connections ORDER BY name').all() as ConnectionRow[]).map(
    toConnection,
  )
}

export function getConnection(id: string): Connection {
  const row = open().prepare('SELECT * FROM connections WHERE id = ?').get(id) as
    | ConnectionRow
    | undefined
  if (!row) throw new Error('Connection not found')
  return toConnection(row)
}

export function createConnection(input: ConnectionInput): Connection {
  const id = crypto.randomUUID()
  open()
    .prepare(
      `INSERT INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.folderId,
      input.name,
      input.kind,
      input.host,
      input.port,
      input.user,
      input.password,
      input.database || null,
      input.secure ? 1 : 0,
    )
  return getConnection(id)
}

export function updateConnection(id: string, input: ConnectionInput): Connection {
  const current = getConnection(id)
  const password = input.password === '' ? current.password : input.password
  open()
    .prepare(
      `UPDATE connections SET folder_id = ?, name = ?, kind = ?, host = ?, port = ?, user = ?,
       password = ?, database = ?, secure = ? WHERE id = ?`,
    )
    .run(
      input.folderId,
      input.name,
      input.kind,
      input.host,
      input.port,
      input.user,
      password,
      input.database || null,
      input.secure ? 1 : 0,
      id,
    )
  return getConnection(id)
}

export function moveConnection(id: string, folderId: string | null): void {
  open().prepare('UPDATE connections SET folder_id = ? WHERE id = ?').run(folderId, id)
}

export function deleteConnection(id: string): Workspace {
  return inTransaction(() => {
    const doomed = listTabs()
      .filter((t) => t.target.connectionId === id)
      .map((t) => t.id)
    if (doomed.length > 0) removeTabs(doomed)
    open().prepare('DELETE FROM connections WHERE id = ?').run(id)
    return getWorkspace()
  })
}

function inTransaction<T>(fn: () => T): T {
  const d = open()
  d.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    d.exec('COMMIT')
    return out
  } catch (error) {
    d.exec('ROLLBACK')
    throw error
  }
}

type TabRow = {
  id: string
  kind: string
  connection_id: string
  database: string | null
  table_name: string | null
  serial: number | null
  sql: string
  position: number
}

function toTarget(r: TabRow): TabTarget {
  switch (r.kind) {
    case 'table':
      return {
        kind: 'table',
        connectionId: r.connection_id,
        database: r.database ?? '',
        table: r.table_name ?? '',
      }
    case 'redis-keys':
      return { kind: 'redis-keys', connectionId: r.connection_id, database: redisDbOf(r.database) }
    default:
      return {
        kind: 'sql',
        connectionId: r.connection_id,
        database: r.database,
        serial: r.serial ?? 1,
      }
  }
}

const toTab = (r: TabRow): Tab => ({
  id: r.id as TabId,
  target: toTarget(r),
  sql: r.sql,
  position: r.position,
})

function listTabs(): Tab[] {
  return (open().prepare('SELECT * FROM tabs ORDER BY position').all() as TabRow[]).map(toTab)
}

function readActive(): TabId | null {
  const row = open().prepare('SELECT active_tab_id AS id FROM workspace WHERE id = 1').get() as {
    id: string | null
  }
  return row.id as TabId | null
}

function readRevision(): number {
  const row = open().prepare('SELECT revision FROM workspace WHERE id = 1').get() as {
    revision: number
  }
  return row.revision
}

function writeActive(id: TabId | null): void {
  open().prepare('UPDATE workspace SET active_tab_id = ? WHERE id = 1').run(id)
}

function writeOrder(ids: TabId[]): void {
  const stmt = open().prepare('UPDATE tabs SET position = ? WHERE id = ?')
  ids.forEach((id, i) => stmt.run(i, id))
}

export function getWorkspace(): Workspace {
  const tabs = listTabs()
  const active = readActive()
  const activeTabId = tabs.some((t) => t.id === active) ? active : (tabs[0]?.id ?? null)
  return { tabs, activeTabId, revision: readRevision() }
}

function sameTab(a: TabTarget, b: NewTabTarget): boolean {
  if (a.kind === 'table')
    return (
      b.kind === 'table' &&
      a.connectionId === b.connectionId &&
      a.database === b.database &&
      a.table === b.table
    )
  if (a.kind === 'redis-keys')
    return b.kind === 'redis-keys' && a.connectionId === b.connectionId && a.database === b.database
  return false
}

/**
 * Table and Redis key-browser tabs are identified by what they show, so opening one twice focuses
 * it. SQL tabs, which are also the Redis console, are always new.
 *
 * `sql` is a SQL tab's draft or a table tab's row filter. A table tab that is already open keeps
 * its filter unless `sql` is given, and then takes it. `null` leaves a tab's text alone.
 */
export function openTab(
  target: NewTabTarget,
  opts: { sql: string | null; after: TabId | null },
): { workspace: Workspace; tabId: TabId } {
  return inTransaction(() => {
    const tabs = listTabs()
    const existing = tabs.find((t) => sameTab(t.target, target))
    if (existing) {
      if (opts.sql !== null && existing.target.kind === 'table')
        open().prepare('UPDATE tabs SET sql = ? WHERE id = ?').run(opts.sql, existing.id)
      writeActive(existing.id)
      return { workspace: getWorkspace(), tabId: existing.id }
    }
    const id = crypto.randomUUID() as TabId
    let serial: number | null = null
    if (target.kind === 'sql') {
      const taken = new Set(
        tabs.flatMap((t) =>
          t.target.kind === 'sql' && t.target.connectionId === target.connectionId
            ? [t.target.serial]
            : [],
        ),
      )
      serial = 1
      while (taken.has(serial)) serial++
    }
    const ids = tabs.map((t) => t.id)
    const anchor = opts.after ?? readActive()
    const anchorAt = anchor ? ids.indexOf(anchor) : -1
    ids.splice(anchorAt === -1 ? ids.length : anchorAt + 1, 0, id)
    open()
      .prepare(
        `INSERT INTO tabs (id, kind, connection_id, database, table_name, serial, sql, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        target.kind,
        target.connectionId,
        target.kind === 'redis-keys' ? formatRedisDb(target.database) : target.database,
        target.kind === 'table' ? target.table : null,
        serial,
        target.kind === 'redis-keys' ? '' : (opts.sql ?? ''),
        ids.indexOf(id),
      )
    writeOrder(ids)
    writeActive(id)
    return { workspace: getWorkspace(), tabId: id }
  })
}

/**
 * Removes the tabs. When the active one goes, `prefer` takes over if it survives, else the right
 * neighbour of the active tab, else the left.
 */
function removeTabs(doomed: TabId[], prefer?: TabId): void {
  const ordered = listTabs().map((t) => t.id)
  const gone = new Set(doomed)
  const active = getWorkspace().activeTabId
  const stmt = open().prepare('DELETE FROM tabs WHERE id = ?')
  for (const id of gone) stmt.run(id)
  const survivors = ordered.filter((id) => !gone.has(id))
  writeOrder(survivors)
  if (active && !gone.has(active)) return
  if (prefer && survivors.includes(prefer)) return writeActive(prefer)
  const at = active ? ordered.indexOf(active) : -1
  const right = ordered.slice(at + 1).find((id) => !gone.has(id))
  const left = ordered
    .slice(0, Math.max(at, 0))
    .reverse()
    .find((id) => !gone.has(id))
  writeActive(right ?? left ?? null)
}

export function closeTabs(ids: TabId[], prefer?: TabId): Workspace {
  return inTransaction(() => {
    removeTabs(ids, prefer)
    return getWorkspace()
  })
}

export function reorderTabs(ids: TabId[]): Workspace {
  return inTransaction(() => {
    const current = listTabs().map((t) => t.id)
    if (ids.length !== current.length || !current.every((id) => ids.includes(id)))
      throw new Error('Tab order does not match the open tabs.')
    writeOrder(ids)
    return getWorkspace()
  })
}

export function setActiveTab(id: TabId): void {
  if (!listTabs().some((t) => t.id === id)) return
  writeActive(id)
}

export function updateTabDraft(id: TabId, sql: string): void {
  open().prepare("UPDATE tabs SET sql = ? WHERE id = ? AND kind IN ('sql', 'table')").run(sql, id)
}

export function setTabDatabase(id: TabId, database: string | null): void {
  open().prepare("UPDATE tabs SET database = ? WHERE id = ? AND kind = 'sql'").run(database, id)
}

const MCP_TOKEN_KEY = 'mcp_token'

const newToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')

/** Generated on first use. `INSERT OR IGNORE` keeps concurrent first callers on one token. */
export function getMcpToken(): string {
  const d = open()
  d.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(
    MCP_TOKEN_KEY,
    newToken(),
  )
  return (
    d.prepare('SELECT value FROM settings WHERE key = ?').get(MCP_TOKEN_KEY) as {
      value: string
    }
  ).value
}

export function regenerateMcpToken(): string {
  const token = newToken()
  open()
    .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    .run(MCP_TOKEN_KEY, token)
  return token
}

import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  Connection,
  ConnectionInput,
  ConnectionSummary,
  DbKind,
  Folder,
  FolderColor,
  FolderInput,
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
  `)
  return db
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

export function deleteConnection(id: string): void {
  open().prepare('DELETE FROM connections WHERE id = ?').run(id)
}

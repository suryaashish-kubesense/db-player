import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  connectionInputSchema,
  folderInputSchema,
  newTabTargetSchema,
  tabIdSchema,
  type Connection,
} from '~/lib/types'
import { drivers } from './drivers'
import * as store from './store'

const id = z.object({ id: z.string().min(1) })
const tableRef = z.object({
  connectionId: z.string().min(1),
  database: z.string().min(1),
  table: z.string().min(1),
})
const rowValues = z.record(z.string(), z.unknown())

function driverFor(connectionId: string) {
  const conn = store.getConnection(connectionId)
  return { conn, driver: drivers[conn.kind] }
}

async function disposeEverywhere(connectionId: string) {
  await Promise.all(Object.values(drivers).map((d) => d.dispose(connectionId)))
}

export const getFolders = createServerFn({ method: 'GET' }).handler(() => store.listFolders())

export const createFolder = createServerFn({ method: 'POST' })
  .validator(folderInputSchema)
  .handler(({ data }) => store.createFolder(data))

export const updateFolder = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.string(), input: folderInputSchema }))
  .handler(({ data }) => store.updateFolder(data.id, data.input))

export const deleteFolder = createServerFn({ method: 'POST' })
  .validator(id)
  .handler(({ data }) => store.deleteFolder(data.id))

export const getConnections = createServerFn({ method: 'GET' }).handler(() =>
  store.listConnections().map(store.toSummary),
)

export const createConnection = createServerFn({ method: 'POST' })
  .validator(connectionInputSchema)
  .handler(({ data }) => store.toSummary(store.createConnection(data)))

export const updateConnection = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.string(), input: connectionInputSchema }))
  .handler(async ({ data }) => {
    const summary = store.toSummary(store.updateConnection(data.id, data.input))
    await disposeEverywhere(data.id)
    return summary
  })

export const moveConnection = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.string(), folderId: z.string().nullable() }))
  .handler(({ data }) => store.moveConnection(data.id, data.folderId))

export const deleteConnection = createServerFn({ method: 'POST' })
  .validator(id)
  .handler(async ({ data }) => {
    const workspace = store.deleteConnection(data.id)
    await disposeEverywhere(data.id)
    return workspace
  })

export const testConnection = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.string().nullable(), input: connectionInputSchema }))
  .handler(async ({ data }) => {
    const stored = data.id ? store.getConnection(data.id) : null
    const conn: Connection = {
      ...data.input,
      id: `test-${crypto.randomUUID()}`,
      password: data.input.password === '' && stored ? stored.password : data.input.password,
    }
    try {
      return await drivers[conn.kind].test(conn)
    } finally {
      await drivers[conn.kind].dispose(conn.id)
    }
  })

export const getDatabases = createServerFn({ method: 'GET' })
  .validator(z.object({ connectionId: z.string() }))
  .handler(({ data }) => {
    const { conn, driver } = driverFor(data.connectionId)
    return driver.listDatabases(conn)
  })

export const getSqlSchema = createServerFn({ method: 'GET' })
  .validator(z.object({ connectionId: z.string() }))
  .handler(({ data }) => {
    const { conn, driver } = driverFor(data.connectionId)
    return driver.sqlSchema(conn)
  })

export const getTables = createServerFn({ method: 'GET' })
  .validator(z.object({ connectionId: z.string(), database: z.string() }))
  .handler(({ data }) => {
    const { conn, driver } = driverFor(data.connectionId)
    return driver.listTables(conn, data.database)
  })

export const getTableSchema = createServerFn({ method: 'GET' })
  .validator(tableRef)
  .handler(({ data }) => {
    const { conn, driver } = driverFor(data.connectionId)
    return driver.describeTable(conn, data)
  })

export const getRows = createServerFn({ method: 'GET' })
  .validator(
    tableRef.extend({
      limit: z.number().int().min(1).max(1000),
      offset: z.number().int().min(0),
      orderBy: z.object({ column: z.string(), direction: z.enum(['asc', 'desc']) }).optional(),
      where: z.string().optional(),
    }),
  )
  .handler(({ data }) => {
    const { conn, driver } = driverFor(data.connectionId)
    const { limit, offset, orderBy, where } = data
    return driver.selectRows(conn, data, { limit, offset, orderBy, where })
  })

async function writableTable(connectionId: string, database: string, table: string) {
  const { conn, driver } = driverFor(connectionId)
  const schema = await driver.describeTable(conn, { database, table })
  if (schema.editBlockedReason) throw new Error(schema.editBlockedReason)
  return { conn, driver, schema }
}

function assertCompleteKey(keyColumns: string[], key: Record<string, unknown>) {
  if (!keyColumns.every((k) => k in key)) throw new Error('Row key is incomplete.')
}

export const updateRow = createServerFn({ method: 'POST' })
  .validator(tableRef.extend({ key: rowValues, changes: rowValues }))
  .handler(async ({ data }) => {
    const { conn, driver, schema } = await writableTable(
      data.connectionId,
      data.database,
      data.table,
    )
    assertCompleteKey(schema.keyColumns, data.key)
    await driver.updateRow(conn, data, data.key, data.changes)
  })

export const insertRow = createServerFn({ method: 'POST' })
  .validator(tableRef.extend({ values: rowValues }))
  .handler(async ({ data }) => {
    const { conn, driver } = await writableTable(data.connectionId, data.database, data.table)
    await driver.insertRow(conn, data, data.values)
  })

export const deleteRows = createServerFn({ method: 'POST' })
  .validator(tableRef.extend({ keys: z.array(rowValues).min(1) }))
  .handler(async ({ data }) => {
    const { conn, driver, schema } = await writableTable(
      data.connectionId,
      data.database,
      data.table,
    )
    for (const key of data.keys) assertCompleteKey(schema.keyColumns, key)
    await driver.deleteRows(conn, data, data.keys)
  })

export const runQuery = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      connectionId: z.string(),
      database: z.string().min(1).nullable(),
      sql: z.string().min(1),
    }),
  )
  .handler(async ({ data }) => {
    const { conn, driver } = driverFor(data.connectionId)
    try {
      return {
        ok: true as const,
        result: await driver.query(conn, data.sql, { database: data.database, limit: 1000 }),
      }
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) }
    }
  })

export const getWorkspace = createServerFn({ method: 'GET' }).handler(() => store.getWorkspace())

export const openTab = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      target: newTabTargetSchema,
      sql: z.string().optional(),
      after: tabIdSchema.optional(),
    }),
  )
  .handler(({ data }) =>
    store.openTab(data.target, { sql: data.sql ?? '', after: data.after ?? null }),
  )

export const closeTabs = createServerFn({ method: 'POST' })
  .validator(z.object({ ids: z.array(tabIdSchema).min(1), prefer: tabIdSchema.optional() }))
  .handler(({ data }) => store.closeTabs(data.ids, data.prefer))

export const reorderTabs = createServerFn({ method: 'POST' })
  .validator(z.object({ ids: z.array(tabIdSchema) }))
  .handler(({ data }) => store.reorderTabs(data.ids))

export const setActiveTab = createServerFn({ method: 'POST' })
  .validator(z.object({ id: tabIdSchema }))
  .handler(({ data }) => store.setActiveTab(data.id))

export const updateTabDraft = createServerFn({ method: 'POST' })
  .validator(z.object({ id: tabIdSchema, sql: z.string() }))
  .handler(({ data }) => store.updateTabDraft(data.id, data.sql))

export const setTabDatabase = createServerFn({ method: 'POST' })
  .validator(z.object({ id: tabIdSchema, database: z.string().min(1).nullable() }))
  .handler(({ data }) => store.setTabDatabase(data.id, data.database))

export const getMcpToken = createServerFn({ method: 'GET' }).handler(() => store.getMcpToken())

export const regenerateMcpToken = createServerFn({ method: 'POST' }).handler(() =>
  store.regenerateMcpToken(),
)

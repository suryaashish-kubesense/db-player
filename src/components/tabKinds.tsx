import type { ReactNode } from 'react'
import { redisDbLabel } from '~/lib/redis'
import {
  FAMILY_INFO,
  familyInfo,
  type ConnectionSummary,
  type Tab,
  type TabOf,
  type TabTarget,
} from '~/lib/types'
import { RedisKeysView } from './redis/RedisKeysView'
import { SqlEditor } from './SqlEditor'
import { TableView } from './TableView'
import { Database, Table, Terminal, type IconProps } from './ui/icons'

export type TabContext = { connection: ConnectionSummary | undefined }

type TabKind<K extends TabTarget['kind']> = {
  icon: (props: IconProps) => ReactNode
  title: (tab: TabOf<K>, ctx: TabContext) => string
  /** The line under the title in the tab's tooltip. */
  detail: (tab: TabOf<K>, ctx: TabContext) => string
  duplicable: boolean
  render: (tab: TabOf<K>) => ReactNode
}

/** A deleted connection has no kind, so its tabs read as SQL ones. */
const infoOf = (connection: ConnectionSummary | undefined) =>
  connection ? familyInfo(connection.kind) : FAMILY_INFO.sql

export const tabKinds: { [K in TabTarget['kind']]: TabKind<K> } = {
  table: {
    icon: Table,
    title: (tab) => tab.target.table,
    detail: (tab, { connection }) =>
      `${connection?.name ?? 'Deleted connection'} / ${tab.target.database}.${tab.target.table}`,
    duplicable: false,
    render: (tab) => (
      <TableView
        tabId={tab.id}
        savedWhere={tab.sql}
        connectionId={tab.target.connectionId}
        database={tab.target.database}
        table={tab.target.table}
      />
    ),
  },
  'redis-keys': {
    icon: Database,
    title: (tab) => redisDbLabel(tab.target.database),
    detail: (tab, { connection }) =>
      `${connection?.name ?? 'Deleted connection'} / ${redisDbLabel(tab.target.database)} keys`,
    duplicable: false,
    render: (tab) => (
      <RedisKeysView connectionId={tab.target.connectionId} database={tab.target.database} />
    ),
  },
  sql: {
    icon: Terminal,
    title: (tab, { connection }) => `${infoOf(connection).queryTab} ${tab.target.serial}`,
    detail: (tab, { connection }) =>
      `${connection?.name ?? 'Deleted connection'} / ${infoOf(connection).databaseName(
        tab.target.database ?? connection?.database ?? null,
      )}`,
    duplicable: true,
    render: (tab) => <SqlEditor tab={tab} />,
  },
}

/** A tab's kind is only known at runtime, so the registry lookup narrows here and nowhere else. */
type AnyKind = {
  icon: (props: IconProps) => ReactNode
  title: (tab: Tab, ctx: TabContext) => string
  detail: (tab: Tab, ctx: TabContext) => string
  duplicable: boolean
  render: (tab: Tab) => ReactNode
}

export const kindOf = (tab: Tab): AnyKind => tabKinds[tab.target.kind] as unknown as AnyKind

import type { ReactNode } from 'react'
import type { ConnectionSummary, Tab, TabOf, TabTarget } from '~/lib/types'
import { SqlEditor } from './SqlEditor'
import { TableView } from './TableView'
import { Table, Terminal, type IconProps } from './ui/icons'

export type TabContext = { connection: ConnectionSummary | undefined }

type TabKind<K extends TabTarget['kind']> = {
  icon: (props: IconProps) => ReactNode
  title: (tab: TabOf<K>, ctx: TabContext) => string
  /** The line under the title in the tab's tooltip. */
  detail: (tab: TabOf<K>, ctx: TabContext) => string
  duplicable: boolean
  render: (tab: TabOf<K>) => ReactNode
}

export const tabKinds: { [K in TabTarget['kind']]: TabKind<K> } = {
  table: {
    icon: Table,
    title: (tab) => tab.target.table,
    detail: (tab, { connection }) =>
      `${connection?.name ?? 'Deleted connection'} / ${tab.target.database}.${tab.target.table}`,
    duplicable: false,
    render: (tab) => (
      <TableView
        connectionId={tab.target.connectionId}
        database={tab.target.database}
        table={tab.target.table}
      />
    ),
  },
  sql: {
    icon: Terminal,
    title: (tab) => `SQL ${tab.target.serial}`,
    detail: (tab, { connection }) =>
      `${connection?.name ?? 'Deleted connection'} / ${tab.target.database ?? connection?.database ?? 'default database'}`,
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

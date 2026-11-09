import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from '@tanstack/react-router'
import {
  closeTabs,
  openTab,
  reorderTabs,
  setActiveTab,
  setTabDatabase,
  updateTabDraft,
} from '~/server/fns'
import { workspaceQuery } from './queries'
import type { RedisDb } from './redis'
import type { NewTabTarget, Tab, TabId, TabOf, Workspace } from './types'

const EMPTY: Workspace = { tabs: [], activeTabId: null, revision: 0 }

export function useWorkspace(): Workspace {
  return useQuery(workspaceQuery()).data ?? EMPTY
}

/** The tab the URL points at. It is `null` on `/`, on a connection-only view, or for a stale id. */
export function useActiveTab(): Tab | null {
  const { tabId } = useParams({ strict: false })
  return useWorkspace().tabs.find((t) => t.id === tabId) ?? null
}

/** The Explorer follows the active tab and falls back to the connection in the URL. */
export function useExplorerConnectionId(): string | null {
  const { connectionId } = useParams({ strict: false })
  return useActiveTab()?.target.connectionId ?? connectionId ?? null
}

export function useWorkspaceActions() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { tabId: urlTabId } = useParams({ strict: false })

  const publish = (workspace: Workspace) => qc.setQueryData(workspaceQuery().queryKey, workspace)
  const edit = (change: (w: Workspace) => Workspace) =>
    qc.setQueryData(workspaceQuery().queryKey, (w) => (w ? change(w) : w))

  /** An optimistic write that fails refetches the workspace, so the cache returns to the server's state. */
  const settle = async (write: () => Promise<unknown>) => {
    try {
      await write()
    } catch {
      await qc.invalidateQueries({ queryKey: workspaceQuery().queryKey })
    }
  }

  const open = async (target: NewTabTarget, extra: { sql?: string; after?: TabId } = {}) => {
    const { workspace, tabId } = await openTab({ data: { target, ...extra } })
    publish(workspace)
    await navigate({ to: '/t/$tabId', params: { tabId } })
  }

  return {
    activate: (tabId: TabId) => navigate({ to: '/t/$tabId', params: { tabId } }),
    /** `where` replaces the row filter of the table's tab, whether the tab is new or already open. */
    openTable: (
      connectionId: string,
      database: string,
      table: string,
      extra: { where?: string; after?: TabId } = {},
    ) =>
      open(
        { kind: 'table', connectionId, database, table },
        { sql: extra.where, after: extra.after },
      ),
    openRedisKeys: (connectionId: string, database: RedisDb) =>
      open({ kind: 'redis-keys', connectionId, database }),
    openSql: (connectionId: string) => open({ kind: 'sql', connectionId, database: null }),
    duplicate: (tab: TabOf<'sql'>) =>
      open(
        { kind: 'sql', connectionId: tab.target.connectionId, database: tab.target.database },
        { sql: tab.sql, after: tab.id },
      ),
    close: async (ids: TabId[], prefer?: TabId) => {
      const workspace = await closeTabs({ data: { ids, prefer } })
      publish(workspace)
      const goesAway = urlTabId !== undefined && !workspace.tabs.some((t) => t.id === urlTabId)
      if (goesAway)
        await navigate(
          workspace.activeTabId
            ? { to: '/t/$tabId', params: { tabId: workspace.activeTabId } }
            : { to: '/' },
        )
    },
    reorder: async (ids: TabId[]) => {
      const order = new Map(ids.map((id, i) => [id, i]))
      edit((w) => ({
        ...w,
        tabs: w.tabs
          .map((t) => ({ ...t, position: order.get(t.id) ?? t.position }))
          .toSorted((a, b) => a.position - b.position),
      }))
      await settle(async () => publish(await reorderTabs({ data: { ids } })))
    },
    setDatabase: async (id: TabId, database: string | null) => {
      edit((w) => ({
        ...w,
        tabs: w.tabs.map((t) =>
          t.id === id && t.target.kind === 'sql' ? { ...t, target: { ...t.target, database } } : t,
        ),
      }))
      await settle(() => setTabDatabase({ data: { id, database } }))
    },
    saveDraft: async (id: TabId, sql: string) => {
      edit((w) => ({ ...w, tabs: w.tabs.map((t) => (t.id === id ? { ...t, sql } : t)) }))
      await settle(() => updateTabDraft({ data: { id, sql } }))
    },
    markActive: async (id: TabId) => {
      edit((w) => ({ ...w, activeTabId: id }))
      await settle(() => setActiveTab({ data: { id } }))
    },
  }
}

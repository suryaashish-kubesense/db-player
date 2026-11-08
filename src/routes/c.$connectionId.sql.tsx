import { createFileRoute, redirect } from '@tanstack/react-router'
import { workspaceQuery } from '~/lib/queries'
import { openTab } from '~/server/fns'

/** The old SQL editor URL focuses the connection's first SQL tab, or opens one. */
export const Route = createFileRoute('/c/$connectionId/sql')({
  beforeLoad: async ({ context, params, preload }) => {
    if (preload) return
    const workspace = await context.queryClient.ensureQueryData(workspaceQuery())
    const existing = workspace.tabs.find(
      (t) => t.target.kind === 'sql' && t.target.connectionId === params.connectionId,
    )
    if (existing) throw redirect({ to: '/t/$tabId', params: { tabId: existing.id }, replace: true })
    const opened = await openTab({
      data: { target: { kind: 'sql', connectionId: params.connectionId, database: null } },
    })
    context.queryClient.setQueryData(workspaceQuery().queryKey, opened.workspace)
    throw redirect({ to: '/t/$tabId', params: { tabId: opened.tabId }, replace: true })
  },
})

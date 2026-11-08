import { createFileRoute, redirect } from '@tanstack/react-router'
import { databasesQuery, schemaQuery, workspaceQuery } from '~/lib/queries'

/** The tab itself renders in the workbench, so every open tab can stay mounted. */
export const Route = createFileRoute('/t/$tabId')({
  pendingMs: Number.POSITIVE_INFINITY,
  beforeLoad: async ({ context, params }) => {
    const workspace = await context.queryClient.ensureQueryData(workspaceQuery())
    if (!workspace.tabs.some((t) => t.id === params.tabId)) throw redirect({ to: '/' })
  },
  loader: async ({ context, params }) => {
    const tab = context.queryClient
      .getQueryData(workspaceQuery().queryKey)
      ?.tabs.find((t) => t.id === params.tabId)
    if (!tab) return
    const { target } = tab
    await Promise.all([
      context.queryClient.prefetchQuery(databasesQuery(target.connectionId)),
      target.kind === 'table'
        ? context.queryClient.prefetchQuery(
            schemaQuery(target.connectionId, target.database, target.table),
          )
        : undefined,
    ])
  },
  component: () => null,
})

import { createFileRoute, redirect } from '@tanstack/react-router'
import { workspaceQuery } from '~/lib/queries'
import { openTab } from '~/server/fns'

/** Old table URLs open or focus the table's tab. */
export const Route = createFileRoute('/c/$connectionId/$database/$table')({
  beforeLoad: async ({ context, params, preload }) => {
    if (preload) return
    const { workspace, tabId } = await openTab({
      data: { target: { kind: 'table', ...params } },
    })
    context.queryClient.setQueryData(workspaceQuery().queryKey, workspace)
    throw redirect({ to: '/t/$tabId', params: { tabId }, replace: true })
  },
})

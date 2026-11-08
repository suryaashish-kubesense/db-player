import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { ConnectionDialog } from '~/components/ConnectionDialog'
import { EmptyState } from '~/components/EmptyState'
import { Button } from '~/components/ui/Button'
import { Database, Plus } from '~/components/ui/icons'
import { foldersQuery, workspaceQuery } from '~/lib/queries'

export const Route = createFileRoute('/')({
  beforeLoad: async ({ context }) => {
    const { activeTabId } = await context.queryClient.ensureQueryData(workspaceQuery())
    if (activeTabId) throw redirect({ to: '/t/$tabId', params: { tabId: activeTabId } })
  },
  component: Home,
})

function Home() {
  const folders = useQuery(foldersQuery())
  const [creating, setCreating] = useState(false)
  return (
    <>
      <EmptyState
        icon={<Database size={16} />}
        title="Pick a connection"
        hint="Choose one in the sidebar, or create a new one to start browsing."
        action={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus /> New connection
          </Button>
        }
      />
      {creating ? (
        <ConnectionDialog folders={folders.data ?? []} onClose={() => setCreating(false)} />
      ) : null}
    </>
  )
}

import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { ConnectionDialog } from '~/components/ConnectionDialog'
import { EmptyState } from '~/components/EmptyState'
import { Button } from '~/components/ui/Button'
import { Database, Plus } from '~/components/ui/icons'
import { foldersQuery } from '~/lib/queries'

export const Route = createFileRoute('/')({ component: Home })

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

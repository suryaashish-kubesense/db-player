import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { EmptyState } from '~/components/EmptyState'
import { isRedisKind } from '~/lib/types'
import { Table } from '~/components/ui/icons'
import { connectionsQuery, prefetchCatalog } from '~/lib/queries'

/** A connection with no tab: the workbench shows its Explorer and this prompt. */
export const Route = createFileRoute('/c/$connectionId')({
  loader: ({ context, params }) => prefetchCatalog(context.queryClient, params.connectionId),
  component: ConnectionHome,
})

function ConnectionHome() {
  const { connectionId } = Route.useParams()
  const connection = useQuery(connectionsQuery()).data?.find((c) => c.id === connectionId)
  if (!connection)
    return <EmptyState title="Connection not found" hint="It may have been deleted." />
  const redis = isRedisKind(connection.kind)
  return (
    <EmptyState
      icon={<Table size={16} />}
      title={redis ? 'Select a database' : 'Select a table'}
      hint={
        redis
          ? 'Pick a database in the explorer to browse its keys, or open a console.'
          : 'Pick a table in the explorer to open it in a tab, or start a SQL tab.'
      }
    />
  )
}

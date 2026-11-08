import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute } from '@tanstack/react-router'
import { EmptyState } from '~/components/EmptyState'
import { Explorer } from '~/components/Explorer'
import { connectionsQuery, databasesQuery } from '~/lib/queries'

export const Route = createFileRoute('/c/$connectionId')({
  loader: async ({ context, params }) => {
    void context.queryClient.prefetchQuery(databasesQuery(params.connectionId))
  },
  component: ConnectionLayout,
})

const styles = stylex.create({
  content: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%' },
})

function ConnectionLayout() {
  const { connectionId } = Route.useParams()
  const connections = useQuery(connectionsQuery())
  const connection = connections.data?.find((c) => c.id === connectionId)
  if (!connection)
    return <EmptyState title="Connection not found" hint="It may have been deleted." />
  return (
    <>
      <Explorer key={connection.id} connection={connection} />
      <div {...stylex.props(styles.content)}>
        <Outlet />
      </div>
    </>
  )
}

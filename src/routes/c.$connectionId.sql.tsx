import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { SqlEditor } from '~/components/SqlEditor'
import { connectionsQuery } from '~/lib/queries'

export const Route = createFileRoute('/c/$connectionId/sql')({
  component: () => {
    const { connectionId } = Route.useParams()
    const connections = useQuery(connectionsQuery())
    const connection = connections.data?.find((c) => c.id === connectionId)
    return connection ? <SqlEditor key={connection.id} connection={connection} /> : null
  },
})

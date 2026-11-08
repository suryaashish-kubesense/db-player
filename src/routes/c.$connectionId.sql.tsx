import { createFileRoute } from '@tanstack/react-router'
import { SqlEditor } from '~/components/SqlEditor'

export const Route = createFileRoute('/c/$connectionId/sql')({
  component: () => {
    const { connectionId } = Route.useParams()
    return <SqlEditor key={connectionId} connectionId={connectionId} />
  },
})

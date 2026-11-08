import { createFileRoute } from '@tanstack/react-router'
import { EmptyState } from '~/components/EmptyState'
import { TableView } from '~/components/TableView'
import { errorMessage } from '~/lib/format'
import { schemaQuery } from '~/lib/queries'

export const Route = createFileRoute('/c/$connectionId/$database/$table')({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(
      schemaQuery(params.connectionId, params.database, params.table),
    ),
  errorComponent: ({ error }) => (
    <EmptyState title="Could not open table" hint={errorMessage(error)} danger />
  ),
  component: () => {
    const p = Route.useParams()
    return <TableView key={`${p.connectionId}/${p.database}/${p.table}`} {...p} />
  },
})

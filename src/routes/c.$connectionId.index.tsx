import { createFileRoute } from '@tanstack/react-router'
import { EmptyState } from '~/components/EmptyState'

export const Route = createFileRoute('/c/$connectionId/')({
  component: () => (
    <EmptyState
      title="Select a table"
      hint="Pick a table in the explorer, or open the SQL editor."
    />
  ),
})

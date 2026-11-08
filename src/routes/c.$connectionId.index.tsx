import { createFileRoute } from '@tanstack/react-router'
import { EmptyState } from '~/components/EmptyState'
import { Table } from '~/components/ui/icons'

export const Route = createFileRoute('/c/$connectionId/')({
  component: () => (
    <EmptyState
      icon={<Table size={16} />}
      title="Select a table"
      hint="Pick a table in the explorer, or open the SQL editor."
    />
  ),
})

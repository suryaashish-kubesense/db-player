import { createFileRoute } from '@tanstack/react-router'
import { EmptyState } from '~/components/EmptyState'

export const Route = createFileRoute('/')({
  component: () => (
    <EmptyState
      title="Pick a connection"
      hint="Choose a connection in the sidebar, or create one with New connection."
    />
  ),
})

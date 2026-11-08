import * as stylex from '@stylexjs/stylex'
import { CatchBoundary } from '@tanstack/react-router'
import { Activity, Suspense } from 'react'
import { errorMessage } from '~/lib/format'
import type { Tab } from '~/lib/types'
import { useActiveTab, useWorkspace } from '~/lib/workspace'
import { EmptyState } from './EmptyState'
import { PendingPane } from './PendingPane'
import { kindOf } from './tabKinds'

const styles = stylex.create({
  pane: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 },
})

function TabPane({ tab }: { tab: Tab }) {
  return (
    <div role="tabpanel" {...stylex.props(styles.pane)}>
      <CatchBoundary
        getResetKey={() => tab.id}
        errorComponent={({ error }) => (
          <EmptyState title="Could not open tab" hint={errorMessage(error)} danger />
        )}
      >
        <Suspense fallback={<PendingPane />}>{kindOf(tab).render(tab)}</Suspense>
      </CatchBoundary>
    </div>
  )
}

/**
 * Every open tab stays mounted. Hidden ones keep their state, scroll and DOM, and React
 * suspends their effects, so a hidden tab runs nothing and fetches nothing.
 */
export function TabContents() {
  const { tabs } = useWorkspace()
  const active = useActiveTab()
  return tabs.map((tab) => (
    <Activity key={tab.id} mode={tab.id === active?.id ? 'visible' : 'hidden'}>
      <TabPane tab={tab} />
    </Activity>
  ))
}

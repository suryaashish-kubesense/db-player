import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { Outlet } from '@tanstack/react-router'
import { useHotkeys } from '@tanstack/react-hotkeys'
import { useEffect } from 'react'
import { connectionsQuery } from '~/lib/queries'
import {
  useActiveTab,
  useExplorerConnectionId,
  useWorkspace,
  useWorkspaceActions,
} from '~/lib/workspace'
import { Explorer } from './Explorer'
import { TabBar } from './TabBar'
import { TabContents } from './TabContents'

const styles = stylex.create({
  main: { flex: 1, minWidth: 0, display: 'flex', height: '100%' },
  column: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%' },
  content: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' },
})

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

export function Workbench() {
  const workspace = useWorkspace()
  const active = useActiveTab()
  const explorerId = useExplorerConnectionId()
  const connections = useQuery(connectionsQuery())
  const actions = useWorkspaceActions()
  const connection = connections.data?.find((c) => c.id === explorerId)

  useEffect(() => {
    if (active && workspace.activeTabId !== active.id) void actions.markActive(active.id)
  })

  const { tabs } = workspace
  const goTo = (offset: number) => {
    const at = Math.max(
      tabs.findIndex((t) => t.id === active?.id),
      0,
    )
    const next = tabs.at((at + offset) % tabs.length)
    if (next) void actions.activate(next.id)
  }

  // Alt chords use physical keys, because macOS Option turns the letter into a symbol.
  useHotkeys(
    [
      {
        hotkey: 'Alt+[KeyT]',
        callback: () => {
          if (connection) void actions.openSql(connection.id)
        },
      },
      {
        hotkey: 'Alt+[KeyW]',
        callback: () => {
          if (active) void actions.close([active.id])
        },
      },
      { hotkey: 'Alt+[BracketRight]', callback: () => goTo(1) },
      { hotkey: 'Alt+[BracketLeft]', callback: () => goTo(-1) },
      ...DIGITS.map((n) => ({
        hotkey: `Alt+[Digit${n}]` as const,
        callback: () => {
          const tab = tabs[n - 1]
          if (tab) void actions.activate(tab.id)
        },
      })),
    ],
    { ignoreInputs: false },
  )

  return (
    <main {...stylex.props(styles.main)}>
      {connection ? (
        <Explorer
          key={connection.id}
          connection={connection}
          activeTable={active?.target.kind === 'table' ? active.target : null}
          activeRedisDb={active?.target.kind === 'redis-keys' ? active.target.database : null}
        />
      ) : null}
      <div {...stylex.props(styles.column)}>
        {tabs.length > 0 ? <TabBar /> : null}
        <div {...stylex.props(styles.content)}>
          <TabContents />
          <Outlet />
        </div>
      </div>
    </main>
  )
}

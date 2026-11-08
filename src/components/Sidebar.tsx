import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { connectionsQuery, foldersQuery } from '~/lib/queries'
import { useSidebarMutations } from '~/lib/mutations'
import { DB_KIND_INFO, FOLDER_COLORS, type ConnectionSummary, type Folder } from '~/lib/types'
import { color, radius } from '../tokens.stylex'
import { ConfirmDialog } from './ConfirmDialog'
import { ConnectionDialog } from './ConnectionDialog'
import { FolderDialog } from './FolderDialog'
import { ThemeToggle } from './ThemeToggle'
import { Button } from './ui/Button'
import { ChevronDown, ChevronRight, Dots, Plus } from './ui/icons'
import { ContextMenuArea, DropdownMenu, type MenuEntry } from './ui/Menu'

const styles = stylex.create({
  sidebar: {
    width: 290,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    backgroundColor: color.surface,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 40,
    paddingInline: 12,
    flexShrink: 0,
  },
  brand: { fontWeight: 600, fontSize: 13, letterSpacing: 0.2 },
  actions: { display: 'flex', gap: 6, paddingInline: 10, paddingBottom: 10, flexShrink: 0 },
  list: { flex: 1, overflowY: 'auto', paddingInline: 6, paddingBottom: 12 },
  folderRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingInline: 6,
    borderRadius: radius.sm,
    paddingRight: 2,
    userSelect: 'none',
    backgroundColor: { default: 'transparent', ':hover': color.hover },
  },
  folderToggle: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
    height: '100%',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: color.muted,
    fontSize: 11,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  dot: (c: string) => ({
    width: 8,
    height: 8,
    borderRadius: '50%',
    backgroundColor: c,
    flexShrink: 0,
  }),
  grow: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  count: { color: color.faint, fontWeight: 400 },
  connRow: {
    display: 'flex',
    alignItems: 'center',
    height: 28,
    paddingRight: 4,
    borderRadius: radius.sm,
    backgroundColor: { default: 'transparent', ':hover': color.hover },
    borderLeftWidth: 2,
    borderLeftStyle: 'solid',
    borderLeftColor: 'transparent',
  },
  connLink: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingLeft: 20,
    color: color.text,
    textDecoration: 'none',
    fontSize: 12,
  },
  accent: (c: string) => ({ borderLeftColor: c }),
  connActive: { backgroundColor: color.active },
  kind: { fontSize: 10, color: color.faint, flexShrink: 0 },
  empty: { padding: 16, fontSize: 12, color: color.muted, lineHeight: 1.5 },
  error: { padding: 12, fontSize: 12, color: color.danger },
})

type Dialogs =
  | { type: 'folder'; folder?: Folder }
  | { type: 'connection'; connection?: ConnectionSummary; folderId?: string | null }
  | { type: 'delete-folder'; folder: Folder }
  | { type: 'delete-connection'; connection: ConnectionSummary }
  | null

export function Sidebar() {
  const folders = useQuery(foldersQuery())
  const connections = useQuery(connectionsQuery())
  const m = useSidebarMutations()
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const [dialog, setDialog] = useState<Dialogs>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const folderList = folders.data ?? []
  const connList = connections.data ?? []
  const ungrouped = connList.filter(
    (c) => c.folderId === null || !folderList.some((f) => f.id === c.folderId),
  )

  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCollapsed(next)
  }

  const connectionEntries = (c: ConnectionSummary): MenuEntry[] => [
    { label: 'Edit...', onSelect: () => setDialog({ type: 'connection', connection: c }) },
    {
      type: 'submenu',
      label: 'Move to folder',
      entries: [
        {
          label: 'Ungrouped',
          onSelect: () => m.moveConnection.mutate({ data: { id: c.id, folderId: null } }),
        },
        ...folderList.map((f) => ({
          label: f.name,
          onSelect: () => m.moveConnection.mutate({ data: { id: c.id, folderId: f.id } }),
        })),
      ],
    },
    { type: 'separator' },
    {
      label: 'Delete',
      danger: true,
      onSelect: () => setDialog({ type: 'delete-connection', connection: c }),
    },
  ]

  const folderEntries = (f: Folder): MenuEntry[] => [
    {
      label: 'New connection here...',
      onSelect: () => setDialog({ type: 'connection', folderId: f.id }),
    },
    { label: 'Rename / recolor...', onSelect: () => setDialog({ type: 'folder', folder: f }) },
    { type: 'separator' },
    {
      label: 'Delete folder',
      danger: true,
      onSelect: () => setDialog({ type: 'delete-folder', folder: f }),
    },
  ]

  const renderConnection = (c: ConnectionSummary, accent: string) => (
    <ContextMenuArea key={c.id} entries={connectionEntries(c)}>
      <div
        {...stylex.props(
          styles.connRow,
          styles.accent(accent),
          params.connectionId === c.id && styles.connActive,
        )}
      >
        <Link
          to="/c/$connectionId"
          params={{ connectionId: c.id }}
          {...stylex.props(styles.connLink)}
        >
          <span {...stylex.props(styles.grow)}>{c.name}</span>
          <span {...stylex.props(styles.kind)}>{DB_KIND_INFO[c.kind].label}</span>
        </Link>
        <DropdownMenu
          trigger={
            <Button variant="ghost" icon small aria-label={`Actions for ${c.name}`}>
              <Dots />
            </Button>
          }
          entries={connectionEntries(c)}
        />
      </div>
    </ContextMenuArea>
  )

  return (
    <aside {...stylex.props(styles.sidebar)}>
      <div {...stylex.props(styles.header)}>
        <span {...stylex.props(styles.brand)}>db-player</span>
        <ThemeToggle />
      </div>
      <div {...stylex.props(styles.actions)}>
        <Button variant="primary" onClick={() => setDialog({ type: 'connection' })}>
          <Plus /> New connection
        </Button>
        <Button onClick={() => setDialog({ type: 'folder' })}>
          <Plus /> New folder
        </Button>
      </div>

      <div {...stylex.props(styles.list)}>
        {connections.isError ? (
          <div {...stylex.props(styles.error)}>Could not load connections.</div>
        ) : null}
        {connList.length === 0 && folderList.length === 0 ? (
          <div {...stylex.props(styles.empty)}>
            No connections yet. Create one to start browsing a database.
          </div>
        ) : null}

        {folderList.map((f) => {
          const inFolder = connList.filter((c) => c.folderId === f.id)
          const isCollapsed = collapsed.has(f.id)
          return (
            <div key={f.id}>
              <ContextMenuArea entries={folderEntries(f)}>
                <div {...stylex.props(styles.folderRow)}>
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    {...stylex.props(styles.folderToggle)}
                    onClick={() => toggle(f.id)}
                  >
                    {isCollapsed ? <ChevronRight /> : <ChevronDown />}
                    <span {...stylex.props(styles.dot(FOLDER_COLORS[f.color]))} />
                    <span {...stylex.props(styles.grow)}>{f.name}</span>
                    <span {...stylex.props(styles.count)}>{inFolder.length}</span>
                  </button>
                  <DropdownMenu
                    trigger={
                      <Button
                        variant="ghost"
                        icon
                        small
                        aria-label={`Actions for folder ${f.name}`}
                      >
                        <Dots />
                      </Button>
                    }
                    entries={folderEntries(f)}
                  />
                </div>
              </ContextMenuArea>
              {isCollapsed
                ? null
                : inFolder.map((c) => renderConnection(c, FOLDER_COLORS[f.color]))}
            </div>
          )
        })}

        {ungrouped.length > 0 ? (
          <div>
            <div {...stylex.props(styles.folderRow)}>
              <button
                type="button"
                aria-expanded={!collapsed.has('__ungrouped__')}
                {...stylex.props(styles.folderToggle)}
                onClick={() => toggle('__ungrouped__')}
              >
                {collapsed.has('__ungrouped__') ? <ChevronRight /> : <ChevronDown />}
                <span {...stylex.props(styles.grow)}>Ungrouped</span>
                <span {...stylex.props(styles.count)}>{ungrouped.length}</span>
              </button>
            </div>
            {collapsed.has('__ungrouped__')
              ? null
              : ungrouped.map((c) => renderConnection(c, 'transparent'))}
          </div>
        ) : null}
      </div>

      {dialog?.type === 'folder' ? (
        <FolderDialog folder={dialog.folder} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.type === 'connection' ? (
        <ConnectionDialog
          connection={dialog.connection}
          folderId={dialog.folderId}
          folders={folderList}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'delete-folder' ? (
        <ConfirmDialog
          title="Delete folder"
          message={`Delete "${dialog.folder.name}"? Its connections move to Ungrouped.`}
          confirmLabel="Delete folder"
          busy={m.deleteFolder.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            await m.deleteFolder.mutateAsync({ data: { id: dialog.folder.id } })
            setDialog(null)
          }}
        />
      ) : null}
      {dialog?.type === 'delete-connection' ? (
        <ConfirmDialog
          title="Delete connection"
          message={`Delete connection "${dialog.connection.name}"? The database itself is not touched.`}
          confirmLabel="Delete connection"
          busy={m.deleteConnection.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            const id = dialog.connection.id
            await m.deleteConnection.mutateAsync({ data: { id } })
            setDialog(null)
            if (params.connectionId === id) await navigate({ to: '/' })
          }}
        />
      ) : null}
    </aside>
  )
}

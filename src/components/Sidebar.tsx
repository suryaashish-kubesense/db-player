import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useExplorerConnectionId } from '~/lib/workspace'
import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useState, type ReactNode } from 'react'
import { DEFAULT_LAYOUT, WIDTH_MAX, WIDTH_MIN, useLayout } from '~/lib/layout'
import { connectionsQuery, foldersQuery } from '~/lib/queries'
import { useSidebarMutations } from '~/lib/mutations'
import { DB_KIND_INFO, FOLDER_COLORS, type ConnectionSummary, type Folder } from '~/lib/types'
import {
  color,
  duration,
  ease,
  folder,
  fontSize,
  media,
  radius,
  size,
  space,
} from '../tokens.stylex'
import { ConfirmDialog } from './ConfirmDialog'
import { ConnectionDialog } from './ConnectionDialog'
import { FolderDialog } from './FolderDialog'
import { SettingsDialog } from './SettingsDialog'
import { Button } from './ui/Button'
import { ChevronRight, Database, Dots, FolderPlus, Plus, Settings } from './ui/icons'
import { Kbd } from './ui/Kbd'
import { ContextMenuArea, DropdownMenu, type MenuEntry } from './ui/Menu'
import { ResizeHandle } from './ui/ResizeHandle'
import { Tooltip } from './ui/Tooltip'
import { Num } from './ui/Num'

const styles = stylex.create({
  sidebar: {
    position: 'relative',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    backgroundColor: color.surface,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
  },
  width: (w: number) => ({ width: w }),
  actions: {
    display: 'flex',
    gap: space.s2,
    padding: space.s2,
    flexShrink: 0,
  },
  grow: { flex: 1 },
  list: { flex: 1, overflowY: 'auto', paddingInline: space.s1, paddingBottom: space.s3 },
  group: (hue: string) => ({
    [folder.hue]: hue,
    marginBottom: space.s1,
    padding: space.s1,
    borderRadius: radius.lg,
    backgroundColor: `color-mix(in oklab, ${folder.hue} ${color.tintRest}, ${color.surface})`,
  }),
  plain: { padding: space.s1 },
  row: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    height: size.row,
    borderRadius: radius.md,
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
    transitionProperty: 'background-color',
    transitionDuration: duration.popup,
    transitionTimingFunction: ease.out,
  },
  rowActive: { backgroundColor: color.active },
  rowTint: {
    backgroundColor: {
      default: 'transparent',
      ':hover': {
        default: null,
        [media.hover]: `color-mix(in oklab, ${folder.hue} ${color.tintHover}, ${color.surface})`,
      },
    },
  },
  rowTintActive: {
    backgroundColor: `color-mix(in oklab, ${folder.hue} ${color.tintActive}, ${color.surface})`,
  },
  folderToggle: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: radius.md,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: color.text,
    fontSize: fontSize.sm,
    fontWeight: 500,
    userSelect: 'none',
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -1,
  },
  chevron: {
    display: 'flex',
    color: color.muted,
    transform: 'rotate(0deg)',
    transitionProperty: 'transform',
    transitionDuration: duration.popup,
    transitionTimingFunction: ease.out,
  },
  chevronOpen: { transform: 'rotate(90deg)' },
  dot: (c: string) => ({
    width: 8,
    height: 8,
    borderRadius: '50%',
    backgroundColor: c,
    flexShrink: 0,
  }),
  name: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  meta: {
    color: color.muted,
    fontSize: fontSize.xs,
    fontWeight: 400,
    opacity: {
      default: 1,
      [media.hover]: {
        default: 1,
        [stylex.when.ancestor(':hover')]: 0,
        [stylex.when.ancestor(':focus-within')]: 0,
      },
    },
  },
  reveal: {
    position: 'absolute',
    right: 2,
    top: 2,
    opacity: {
      default: 1,
      [media.hover]: {
        default: 0,
        [stylex.when.ancestor(':hover')]: 1,
        [stylex.when.ancestor(':focus-within')]: 1,
        ':focus-within': 1,
      },
    },
  },
  connLink: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingLeft: 26,
    paddingRight: 8,
    borderRadius: radius.md,
    color: color.text,
    textDecoration: 'none',
    fontSize: fontSize.sm,
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -1,
  },
  connIcon: { display: 'flex', color: color.muted },
  badge: {
    flexShrink: 0,
    fontSize: 11,
    color: color.muted,
    opacity: {
      default: 1,
      [media.hover]: {
        default: 1,
        [stylex.when.ancestor(':hover')]: 0,
        [stylex.when.ancestor(':focus-within')]: 0,
      },
    },
  },
  empty: { padding: space.s4, fontSize: fontSize.xs, color: color.muted, lineHeight: 1.5 },
  error: { padding: space.s3, fontSize: fontSize.xs, color: color.danger },
  footer: {
    flexShrink: 0,
    padding: space.s2,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: color.border,
  },
  settings: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    width: '100%',
    height: size.row,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: radius.md,
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
    color: color.muted,
    fontSize: fontSize.sm,
    cursor: 'pointer',
    textAlign: 'left',
    transitionProperty: 'background-color, color, transform',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    transform: { default: 'none', ':active': 'scale(0.98)' },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -1,
  },
})

type Dialogs =
  | { type: 'folder'; folder?: Folder }
  | { type: 'connection'; connection?: ConnectionSummary; folderId?: string | null }
  | { type: 'delete-folder'; folder: Folder }
  | { type: 'delete-connection'; connection: ConnectionSummary }
  | { type: 'settings' }
  | null

export function Sidebar() {
  const folders = useQuery(foldersQuery())
  const connections = useQuery(connectionsQuery())
  const m = useSidebarMutations()
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const explorerId = useExplorerConnectionId()
  const { layout, update } = useLayout()
  const [dialog, setDialog] = useState<Dialogs>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  useHotkey('Mod+,', () => setDialog({ type: 'settings' }))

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

  const renderConnection = (tinted: boolean) => (c: ConnectionSummary) => (
    <ContextMenuArea key={c.id} entries={connectionEntries(c)}>
      <div
        {...stylex.props(
          styles.row,
          explorerId === c.id && styles.rowActive,
          tinted && styles.rowTint,
          tinted && explorerId === c.id && styles.rowTintActive,
          stylex.defaultMarker(),
        )}
      >
        <Link
          to="/c/$connectionId"
          params={{ connectionId: c.id }}
          {...stylex.props(styles.connLink)}
        >
          <span {...stylex.props(styles.connIcon)}>
            <Database />
          </span>
          <span {...stylex.props(styles.name)}>{c.name}</span>
          <span {...stylex.props(styles.badge)}>{DB_KIND_INFO[c.kind].label}</span>
        </Link>
        <div {...stylex.props(styles.reveal)}>
          <DropdownMenu
            trigger={
              <Button variant="ghost" icon small aria-label={`Actions for ${c.name}`}>
                <Dots />
              </Button>
            }
            entries={connectionEntries(c)}
          />
        </div>
      </div>
    </ContextMenuArea>
  )

  const folderHeader = (
    id: string,
    label: string,
    count: number,
    dot: string | null,
    menu: ReactNode,
    tinted = false,
  ) => (
    <div {...stylex.props(styles.row, tinted && styles.rowTint, stylex.defaultMarker())}>
      <button
        type="button"
        aria-expanded={!collapsed.has(id)}
        {...stylex.props(styles.folderToggle)}
        onClick={() => toggle(id)}
      >
        <span {...stylex.props(styles.chevron, !collapsed.has(id) && styles.chevronOpen)}>
          <ChevronRight />
        </span>
        {dot ? <span {...stylex.props(styles.dot(dot))} /> : null}
        <span {...stylex.props(styles.name)}>{label}</span>
        <span {...stylex.props(styles.meta)}>
          <Num>{count}</Num>
        </span>
      </button>
      {menu}
    </div>
  )

  return (
    <>
      {layout.sidebarOpen ? (
        <aside {...stylex.props(styles.sidebar, styles.width(layout.sidebarWidth))}>
          <div {...stylex.props(styles.actions)}>
            <div {...stylex.props(styles.grow)}>
              <Button variant="primary" fill onClick={() => setDialog({ type: 'connection' })}>
                <Plus /> New connection
              </Button>
            </div>
            <Tooltip label="New folder">
              <Button icon aria-label="New folder" onClick={() => setDialog({ type: 'folder' })}>
                <FolderPlus />
              </Button>
            </Tooltip>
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
              return (
                <div key={f.id} {...stylex.props(styles.group(FOLDER_COLORS[f.color]))}>
                  <ContextMenuArea entries={folderEntries(f)}>
                    {folderHeader(
                      f.id,
                      f.name,
                      inFolder.length,
                      FOLDER_COLORS[f.color],
                      <div {...stylex.props(styles.reveal)}>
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
                      </div>,
                      true,
                    )}
                  </ContextMenuArea>
                  {collapsed.has(f.id) ? null : inFolder.map(renderConnection(true))}
                </div>
              )
            })}

            {ungrouped.length > 0 ? (
              <div {...stylex.props(styles.plain)}>
                {folderHeader('__ungrouped__', 'Ungrouped', ungrouped.length, null, null)}
                {collapsed.has('__ungrouped__') ? null : ungrouped.map(renderConnection(false))}
              </div>
            ) : null}
          </div>

          <div {...stylex.props(styles.footer)}>
            <button
              type="button"
              {...stylex.props(styles.settings)}
              onClick={() => setDialog({ type: 'settings' })}
            >
              <Settings />
              <span {...stylex.props(styles.name)}>Settings</span>
              <Kbd>⌘,</Kbd>
            </button>
          </div>

          <ResizeHandle
            label="Resize sidebar"
            value={layout.sidebarWidth}
            min={WIDTH_MIN}
            max={WIDTH_MAX}
            defaultValue={DEFAULT_LAYOUT.sidebarWidth}
            onChange={(w, commit) => update({ sidebarWidth: w }, commit)}
          />
        </aside>
      ) : null}

      {dialog?.type === 'settings' ? <SettingsDialog onClose={() => setDialog(null)} /> : null}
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
            const workspace = await m.deleteConnection.mutateAsync({ data: { id } })
            setDialog(null)
            const tabGone = params.tabId && !workspace.tabs.some((t) => t.id === params.tabId)
            if (params.connectionId === id || tabGone) await navigate({ to: '/' })
          }}
        />
      ) : null}
    </>
  )
}

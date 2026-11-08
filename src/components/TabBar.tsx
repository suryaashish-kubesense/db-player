import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { connectionsQuery, foldersQuery } from '~/lib/queries'
import { FOLDER_COLORS, type Tab, type TabId } from '~/lib/types'
import {
  useActiveTab,
  useExplorerConnectionId,
  useWorkspace,
  useWorkspaceActions,
} from '~/lib/workspace'
import { color, duration, ease, folder, fontSize, media, radius, space } from '../tokens.stylex'
import { kindOf } from './tabKinds'
import { Button } from './ui/Button'
import { Close, Plus } from './ui/icons'
import { Kbd } from './ui/Kbd'
import { ContextMenuArea, type MenuEntry } from './ui/Menu'
import { Tooltip } from './ui/Tooltip'

const BAR_HEIGHT = 36
const DRAG_THRESHOLD = 4
const TAB_GAP = 2

const styles = stylex.create({
  bar: {
    display: 'flex',
    alignItems: 'stretch',
    height: BAR_HEIGHT,
    flexShrink: 0,
    paddingLeft: space.s2,
    backgroundColor: color.surface,
    boxShadow: `inset 0 -1px 0 ${color.border}`,
  },
  scroller: {
    flex: '0 1 auto',
    minWidth: 0,
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollbarWidth: 'none',
  },
  track: {
    position: 'relative',
    display: 'flex',
    gap: TAB_GAP,
    alignItems: 'flex-end',
    height: '100%',
  },
  add: { display: 'flex', alignItems: 'center', paddingInline: space.s2, flexShrink: 0 },
  tab: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    height: BAR_HEIGHT - 4,
    flex: '0 1 200px',
    minWidth: 172,
    paddingLeft: 10,
    paddingRight: 6,
    fontSize: fontSize.sm,
    color: color.muted,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderBottomWidth: 0,
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
    transitionProperty: 'background-color',
    transitionDuration: duration.popup,
    transitionTimingFunction: ease.out,
    cursor: 'default',
    userSelect: 'none',
    touchAction: 'pan-x',
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: -1,
  },
  tabActive: {
    color: color.text,
    backgroundColor: color.bg,
    borderColor: color.border,
    transitionProperty: 'none',
  },
  hue: (hue: string) => ({ [folder.hue]: hue }),
  tabTint: {
    backgroundColor: {
      default: `color-mix(in oklab, ${folder.hue} ${color.tintRest}, ${color.surface})`,
      ':hover': {
        default: null,
        [media.hover]: `color-mix(in oklab, ${folder.hue} ${color.tintHover}, ${color.surface})`,
      },
    },
  },
  tabTintActive: {
    backgroundColor: `color-mix(in oklab, ${folder.hue} ${color.tintActive}, ${color.bg})`,
  },
  tabDragging: {
    zIndex: 2,
    backgroundColor: color.raised,
    boxShadow: `0 6px 16px -6px ${color.shadow}`,
    cursor: 'grabbing',
    transitionProperty: 'none',
  },
  icon: { display: 'flex', color: color.muted, flexShrink: 0 },
  title: {
    minWidth: 0,
    maxWidth: 140,
    flexShrink: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  where: {
    minWidth: 0,
    flexShrink: 4,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: fontSize.xs,
    color: color.muted,
  },
  close: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 18,
    height: 18,
    marginLeft: 'auto',
    padding: 0,
    flexShrink: 0,
    borderWidth: 0,
    borderRadius: radius.sm,
    color: color.muted,
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.active },
    },
    opacity: {
      default: 1,
      [media.hover]: {
        default: 0,
        [stylex.when.ancestor(':hover')]: 1,
        [stylex.when.ancestor(':focus-within')]: 1,
        ':focus-visible': 1,
      },
    },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
  },
  closeActive: { opacity: 1 },
})

type Drag = {
  id: TabId
  index: number
  pointerId: number
  startX: number
  startScroll: number
  slots: { id: TabId; left: number; width: number }[]
  moved: boolean
  target: number
}

export function TabBar() {
  const { tabs } = useWorkspace()
  const active = useActiveTab()
  const explorerId = useExplorerConnectionId()
  const actions = useWorkspaceActions()
  const connections = useQuery(connectionsQuery()).data ?? []
  const folders = useQuery(foldersQuery()).data ?? []
  const [draggingId, setDraggingId] = useState<TabId | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const els = useRef(new Map<TabId, HTMLElement>())
  const drag = useRef<Drag | null>(null)

  useEffect(() => {
    if (active) els.current.get(active.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active?.id, tabs.length])

  const shiftSlots = (d: Drag, dx: number) => {
    const me = d.slots[d.index]
    if (!me) return
    d.slots.forEach((slot, k) => {
      const el = els.current.get(slot.id)
      if (!el) return
      let shift = 0
      if (k === d.index) shift = dx
      else if (k < d.index && k >= d.target) shift = me.width + TAB_GAP
      else if (k > d.index && k <= d.target) shift = -(me.width + TAB_GAP)
      el.style.transform = shift === 0 ? '' : `translateX(${shift}px)`
    })
  }

  const startDrag = (e: PointerEvent<HTMLElement>, tab: Tab, index: number) => {
    if (e.button !== 0) return
    if (active?.id !== tab.id) void actions.activate(tab.id)
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: tab.id,
      index,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScroll: scroller.current?.scrollLeft ?? 0,
      slots: tabs.map((t) => {
        const el = els.current.get(t.id)
        return { id: t.id, left: el?.offsetLeft ?? 0, width: el?.offsetWidth ?? 0 }
      }),
      moved: false,
      target: index,
    }
  }

  const moveDrag = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    const me = d?.slots[d.index]
    const first = d?.slots[0]
    const last = d?.slots.at(-1)
    if (!d || !me || !first || !last || e.pointerId !== d.pointerId) return
    const raw = e.clientX - d.startX + ((scroller.current?.scrollLeft ?? 0) - d.startScroll)
    if (!d.moved) {
      if (Math.abs(raw) < DRAG_THRESHOLD) return
      d.moved = true
      setDraggingId(d.id)
    }
    const dx = Math.min(
      Math.max(raw, first.left - me.left),
      last.left + last.width - (me.left + me.width),
    )
    const center = me.left + me.width / 2 + dx
    d.target = d.slots.filter((s) => s.id !== d.id && s.left + s.width / 2 < center).length
    shiftSlots(d, dx)
  }

  const endDrag = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    drag.current = null
    setDraggingId(null)
    if (!d.moved) return
    for (const el of els.current.values()) el.style.transform = ''
    if (d.target === d.index) return
    const ids = tabs.map((t) => t.id)
    ids.splice(d.index, 1)
    ids.splice(d.target, 0, d.id)
    void actions.reorder(ids)
  }

  const menuFor = (tab: Tab, index: number): MenuEntry[] => {
    const others = tabs.filter((t) => t.id !== tab.id).map((t) => t.id)
    const right = tabs.slice(index + 1).map((t) => t.id)
    const sql = tab.target.kind === 'sql' ? { ...tab, target: tab.target } : null
    return [
      { label: 'Close', hint: '⌥W', onSelect: () => void actions.close([tab.id]) },
      ...(others.length > 0
        ? [{ label: 'Close others', onSelect: () => void actions.close(others, tab.id) }]
        : []),
      ...(right.length > 0
        ? [{ label: 'Close to the right', onSelect: () => void actions.close(right, tab.id) }]
        : []),
      { label: 'Close all', onSelect: () => void actions.close(tabs.map((t) => t.id)) },
      ...(sql && kindOf(tab).duplicable
        ? [
            { type: 'separator' as const },
            { label: 'Duplicate', onSelect: () => void actions.duplicate(sql) },
          ]
        : []),
    ]
  }

  const openNewSql = () => {
    if (explorerId) void actions.openSql(explorerId)
  }

  return (
    <div {...stylex.props(styles.bar)}>
      <div
        ref={scroller}
        {...stylex.props(styles.scroller)}
        onWheel={(e) => {
          if (e.deltaX === 0 && scroller.current) scroller.current.scrollLeft += e.deltaY
        }}
      >
        <div role="tablist" aria-label="Open tabs" {...stylex.props(styles.track)}>
          {tabs.map((tab, index) => {
            const connection = connections.find((c) => c.id === tab.target.connectionId)
            const tabFolder = folders.find((f) => f.id === connection?.folderId)
            const kind = kindOf(tab)
            const Icon = kind.icon
            const title = kind.title(tab, { connection })
            const isActive = tab.id === active?.id
            return (
              <ContextMenuArea key={tab.id} entries={menuFor(tab, index)}>
                <Tooltip
                  label={`${title}  ·  ${kind.detail(tab, { connection })}`}
                  hint={index < 9 ? <Kbd>{`⌥${index + 1}`}</Kbd> : undefined}
                >
                  <div
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    ref={(el) => {
                      if (el) els.current.set(tab.id, el)
                      return () => {
                        els.current.delete(tab.id)
                      }
                    }}
                    {...stylex.props(
                      styles.tab,
                      tabFolder && styles.hue(FOLDER_COLORS[tabFolder.color]),
                      tabFolder && styles.tabTint,
                      isActive && styles.tabActive,
                      tabFolder && isActive && styles.tabTintActive,
                      draggingId === tab.id && styles.tabDragging,
                      stylex.defaultMarker(),
                    )}
                    onPointerDown={(e) => startDrag(e, tab, index)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onMouseDown={(e) => {
                      if (e.button === 1) e.preventDefault()
                    }}
                    onAuxClick={(e) => {
                      if (e.button === 1) void actions.close([tab.id])
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        void actions.activate(tab.id)
                      }
                    }}
                  >
                    <span {...stylex.props(styles.icon)}>
                      <Icon />
                    </span>
                    <span {...stylex.props(styles.title)}>{title}</span>
                    <span {...stylex.props(styles.where)}>{connection?.name ?? '?'}</span>
                    <button
                      type="button"
                      aria-label={`Close ${title}`}
                      tabIndex={-1}
                      {...stylex.props(styles.close, isActive && styles.closeActive)}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        void actions.close([tab.id])
                      }}
                    >
                      <Close />
                    </button>
                  </div>
                </Tooltip>
              </ContextMenuArea>
            )
          })}
        </div>
      </div>
      <div {...stylex.props(styles.add)}>
        <Tooltip label="New SQL tab" hint={<Kbd>⌥T</Kbd>}>
          <Button
            variant="ghost"
            icon
            small
            aria-label="New SQL tab"
            disabled={!explorerId}
            onClick={openNewSql}
          >
            <Plus />
          </Button>
        </Tooltip>
      </div>
    </div>
  )
}

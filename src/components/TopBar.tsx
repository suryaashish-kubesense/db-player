import { useHotkey } from '@tanstack/react-hotkeys'
import * as stylex from '@stylexjs/stylex'
import { useLayout } from '~/lib/layout'
import { color, fontSize, size, space } from '../tokens.stylex'
import { Button } from './ui/Button'
import { Kbd } from './ui/Kbd'
import { Logo } from './ui/Logo'
import { PanelLeft } from './ui/icons'
import { Tooltip } from './ui/Tooltip'
import { UpdateButton } from './UpdateButton'

const styles = stylex.create({
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    height: size.bar,
    paddingInline: space.s2,
    flexShrink: 0,
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: color.border,
  },
  brand: { fontSize: fontSize.sm, fontWeight: 600, letterSpacing: 0.1, whiteSpace: 'nowrap' },
})

export function TopBar() {
  const { layout, update } = useLayout()
  const toggle = () => update({ sidebarOpen: !layout.sidebarOpen })
  useHotkey('Mod+B', toggle)

  return (
    <header {...stylex.props(styles.bar)}>
      <Tooltip label={layout.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} hint={<Kbd>⌘B</Kbd>}>
        <Button
          variant="ghost"
          icon
          aria-label="Toggle sidebar"
          aria-pressed={layout.sidebarOpen}
          onClick={toggle}
        >
          <PanelLeft size={16} />
        </Button>
      </Tooltip>
      <Logo />
      <span {...stylex.props(styles.brand)}>db-player</span>
      <UpdateButton />
    </header>
  )
}
